from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any, Dict, List, Optional
import time
import duckdb
import pyarrow as pa
import polars as pl
from app.config import settings
from app.security import validate_readonly_sql, apply_rls_and_cls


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


class DuckDBQueryEngine(AnalyticalEngine):
    """
    DuckDB analytical query engine operating over Parquet/Arrow datasets.
    Creates an isolated in-memory DuckDB connection per query, registers
    only the authorized dataset views, validates read-only SQL, and tracks execution metrics.
    """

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
            con.execute("SET enable_external_access TO false")

            available_cols: List[str] = []
            for table_name, parquet_path in tables.items():
                if not parquet_path.exists():
                    raise FileNotFoundError(f"Dataset storage not found for table '{table_name}'")
                safe_name = "".join(c if c.isalnum() or c == "_" else "_" for c in table_name)
                arrow_src = pl.read_parquet(parquet_path).to_arrow()
                con.register(safe_name, arrow_src)
                if not available_cols:
                    available_cols = [field.name for field in arrow_src.schema]

            final_sql = apply_rls_and_cls(
                safe_sql,
                rls_filters=rls_filters,
                restricted_columns=restricted_columns,
                available_columns=available_cols if len(tables) == 1 else None,
            )

            rel = con.sql(final_sql)
            arrow_table: pa.Table = rel.to_arrow_table()
            elapsed_ms = round((time.perf_counter() - start_time) * 1000, 2)

            columns = [
                {"name": field.name, "type": str(field.type)}
                for field in arrow_table.schema
            ]
            # Convert via Polars for clean JSON-serializable Python dicts
            df = pl.from_arrow(arrow_table)
            rows = df.to_dicts()

            return {
                "columns": columns,
                "rows": rows,
                "row_count": len(rows),
                "execution_time_ms": elapsed_ms,
                "executed_sql": final_sql,
                "engine": "duckdb",
            }
        finally:
            con.close()


query_engine = DuckDBQueryEngine()
