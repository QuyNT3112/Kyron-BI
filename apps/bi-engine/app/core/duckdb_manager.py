from abc import ABC, abstractmethod
from dataclasses import dataclass
import hashlib
import json
from pathlib import Path
import time
from typing import Any, Dict, List, Literal, Optional, Tuple

import duckdb
import polars as pl
import pyarrow as pa
from pydantic import BaseModel, Field

from app.config import settings
from app.security import apply_rls_and_cls, validate_readonly_sql

ALLOWED_AGGREGATIONS = {"SUM", "AVG", "COUNT", "MIN", "MAX"}
ALLOWED_FILTER_OPERATORS = {"=", "!=", ">", ">=", "<", "<=", "IN", "NOT IN", "CONTAINS", "IS NULL", "IS NOT NULL"}


class ChartFilter(BaseModel):
    column: str
    operator: Literal["=", "!=", ">", ">=", "<", "<=", "IN", "NOT IN", "CONTAINS", "IS NULL", "IS NOT NULL"] = "="
    value: Any = None


class SafeAggregationRequest(BaseModel):
    dataset_id: str
    dimension: Optional[str] = None
    metric: str
    aggregation: Literal["SUM", "AVG", "COUNT", "MIN", "MAX"] = "SUM"
    filters: List[ChartFilter] = Field(default_factory=list)
    limit: int = Field(default=50, ge=1, le=5000)
    sort_desc: bool = True


class QueryCache:
    """Redis-backed query cache with automatic in-memory TTL fallback."""

    def __init__(self) -> None:
        self._mem_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
        self._redis_client: Any = None
        if settings.REDIS_ENABLED:
            try:
                import redis

                client = redis.from_url(settings.REDIS_URL, decode_responses=True, socket_timeout=1.5)
                client.ping()
                self._redis_client = client
            except Exception:
                self._redis_client = None

    @staticmethod
    def make_key(dataset_id: str, payload: Dict[str, Any]) -> str:
        raw = json.dumps(payload, sort_keys=True, default=str)
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:24]
        return f"kyron:qcache:{dataset_id}:{digest}"

    def get(self, key: str) -> Optional[Dict[str, Any]]:
        if self._redis_client is not None:
            try:
                raw = self._redis_client.get(key)
                if raw:
                    return json.loads(raw)
            except Exception:
                pass
        entry = self._mem_cache.get(key)
        if entry is None:
            return None
        expires_at, val = entry
        if time.time() > expires_at:
            self._mem_cache.pop(key, None)
            return None
        return val

    def set(self, key: str, value: Dict[str, Any], ttl_seconds: Optional[int] = None) -> None:
        ttl = ttl_seconds or settings.QUERY_CACHE_TTL_SECONDS
        if self._redis_client is not None:
            try:
                self._redis_client.setex(key, ttl, json.dumps(value, default=str))
                return
            except Exception:
                pass
        # Cap memory cache size to prevent unbounded growth
        if len(self._mem_cache) >= 512:
            oldest_key = next(iter(self._mem_cache))
            self._mem_cache.pop(oldest_key, None)
        self._mem_cache[key] = (time.time() + ttl, value)

    def invalidate_dataset(self, dataset_id: str) -> None:
        prefix = f"kyron:qcache:{dataset_id}:"
        for k in [k for k in self._mem_cache if k.startswith(prefix)]:
            self._mem_cache.pop(k, None)
        if self._redis_client is not None:
            try:
                keys = list(self._redis_client.scan_iter(match=f"{prefix}*"))
                if keys:
                    self._redis_client.delete(*keys)
            except Exception:
                pass


class AnalyticalEngine(ABC):
    """Abstract interface for analytical query engines (DuckDB now, ClickHouse extensible)."""

    @abstractmethod
    def execute_query(
        self,
        sql: str,
        tables: Dict[str, Path],
        max_rows: int = 50000,
        rls_filters: Optional[List[Dict[str, Any]]] = None,
        restricted_columns: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        pass


def _quote_ident(ident: str) -> str:
    return '"' + ident.replace('"', '""') + '"'


class DuckDBQueryEngine(AnalyticalEngine):
    """
    DuckDB analytical query engine operating directly over Gold Parquet files.
    Features:
    - Parquet projection & filter pushdown via DuckDB read_parquet
    - Strict whitelist + parameterized query builder (SQL-injection proof)
    - Redis / in-memory TTL query result caching
    """

    def __init__(self) -> None:
        self.cache = QueryCache()

    def _register_parquet_views(self, con: duckdb.DuckDBPyConnection, tables: Dict[str, Path]) -> List[str]:
        available_cols: List[str] = []
        for table_name, parquet_path in tables.items():
            if not parquet_path.exists():
                raise FileNotFoundError(f"Dataset storage not found for table '{table_name}'")
            safe_name = "".join(c if c.isalnum() or c == "_" else "_" for c in table_name)
            con.execute(
                f"CREATE TEMP TABLE {_quote_ident(safe_name)} AS SELECT * FROM read_parquet(?)",
                [str(parquet_path)],
            )
            if not available_cols:
                available_cols = [
                    r[0] for r in con.execute(f"DESCRIBE {_quote_ident(safe_name)}").fetchall()
                ]
        return available_cols

    def execute_query(
        self,
        sql: str,
        tables: Dict[str, Path],
        max_rows: int = 50000,
        rls_filters: Optional[List[Dict[str, Any]]] = None,
        restricted_columns: Optional[List[str]] = None,
    ) -> Dict[str, Any]:
        start_time = time.perf_counter()
        safe_sql = validate_readonly_sql(sql, max_rows=min(max_rows, settings.QUERY_MAX_ROWS))

        con = duckdb.connect(database=":memory:")
        try:
            con.execute("SET threads TO 4")
            available_cols = self._register_parquet_views(con, tables)
            con.execute("SET enable_external_access TO false")

            final_sql = apply_rls_and_cls(
                safe_sql,
                rls_filters=rls_filters,
                restricted_columns=restricted_columns,
                available_columns=available_cols if len(tables) == 1 else None,
            )

            rel = con.sql(final_sql)
            arrow_table: pa.Table = rel.to_arrow_table()
            elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

            columns = [{"name": field.name, "type": str(field.type)} for field in arrow_table.schema]
            df = pl.from_arrow(arrow_table)
            rows = df.to_dicts()

            return {
                "columns": columns,
                "rows": rows,
                "row_count": len(rows),
                "execution_time_ms": elapsed_ms,
                "executed_sql": final_sql,
                "engine": "duckdb",
                "cache_hit": False,
            }
        finally:
            con.close()

    def execute_safe_aggregation(
        self,
        req: SafeAggregationRequest,
        parquet_path: Path,
        use_cache: bool = True,
    ) -> Dict[str, Any]:
        """
        Execute a strictly whitelisted, parameterized aggregation directly on a Gold Parquet file.
        Prevents SQL injection by validating column names, aggregation functions, and operators
        against the Parquet schema and passing all filter values as bound parameters.
        """
        if not parquet_path.exists():
            raise FileNotFoundError(f"Gold Parquet not found for dataset '{req.dataset_id}'")

        agg_upper = req.aggregation.upper()
        if agg_upper not in ALLOWED_AGGREGATIONS:
            raise ValueError(f"Unsupported aggregation '{req.aggregation}'. Allowed: {sorted(ALLOWED_AGGREGATIONS)}")

        cache_key = self.cache.make_key(req.dataset_id, req.model_dump())
        if use_cache:
            cached = self.cache.get(cache_key)
            if cached is not None:
                return {**cached, "cache_hit": True}

        start_time = time.perf_counter()
        con = duckdb.connect(database=":memory:")
        try:
            con.execute("SET threads TO 4")
            con.execute("CREATE TEMP TABLE gold_fact AS SELECT * FROM read_parquet(?)", [str(parquet_path)])
            schema_cols = {r[0] for r in con.execute("DESCRIBE gold_fact").fetchall()}
            con.execute("SET enable_external_access TO false")

            # Whitelist metric & dimension columns
            if req.metric != "*" and req.metric not in schema_cols:
                raise ValueError(f"Invalid metric column '{req.metric}'. Available: {sorted(schema_cols)}")
            if req.dimension and req.dimension not in schema_cols:
                raise ValueError(f"Invalid dimension column '{req.dimension}'. Available: {sorted(schema_cols)}")

            # Build parameterized WHERE clause
            where_clauses: List[str] = []
            params: List[Any] = []
            for flt in req.filters:
                if flt.column not in schema_cols:
                    raise ValueError(f"Invalid filter column '{flt.column}'")
                op = flt.operator.upper()
                if op not in ALLOWED_FILTER_OPERATORS:
                    raise ValueError(f"Invalid filter operator '{flt.operator}'")
                q_col = _quote_ident(flt.column)
                if op in ("IS NULL", "IS NOT NULL"):
                    where_clauses.append(f"{q_col} {op}")
                elif op == "CONTAINS":
                    where_clauses.append(f"CAST({q_col} AS VARCHAR) ILIKE ?")
                    params.append(f"%{flt.value}%")
                elif op in ("IN", "NOT IN"):
                    vals = flt.value if isinstance(flt.value, list) else [flt.value]
                    if not vals:
                        continue
                    placeholders = ", ".join(["?"] * len(vals))
                    where_clauses.append(f"{q_col} {op} ({placeholders})")
                    params.extend(vals)
                else:
                    where_clauses.append(f"{q_col} {op} ?")
                    params.append(flt.value)

            where_sql = f"WHERE {' AND '.join(where_clauses)}" if where_clauses else ""
            metric_expr = "*" if req.metric == "*" else _quote_ident(req.metric)
            agg_sql = f"{agg_upper}({metric_expr})"

            if req.dimension:
                q_dim = _quote_ident(req.dimension)
                order_dir = "DESC" if req.sort_desc else "ASC"
                sql = (
                    f"SELECT CAST({q_dim} AS VARCHAR) AS dimension, {agg_sql} AS metric_value "
                    f"FROM gold_fact {where_sql} "
                    f"GROUP BY {q_dim} "
                    f"ORDER BY metric_value {order_dir} NULLS LAST "
                    f"LIMIT ?"
                )
                params.append(int(req.limit))
            else:
                sql = f"SELECT {agg_sql} AS metric_value FROM gold_fact {where_sql}"

            cursor = con.execute(sql, params)
            arrow_table = cursor.to_arrow_table()
            elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

            df = pl.from_arrow(arrow_table)
            rows = df.to_dicts()
            columns = [{"name": field.name, "type": str(field.type)} for field in arrow_table.schema]

            result = {
                "columns": columns,
                "rows": rows,
                "row_count": len(rows),
                "execution_time_ms": elapsed_ms,
                "executed_sql": sql,
                "engine": "duckdb",
                "cache_hit": False,
            }
            if use_cache:
                self.cache.set(cache_key, result)
            return result
        finally:
            con.close()


query_engine = DuckDBQueryEngine()
