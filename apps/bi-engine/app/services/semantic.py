import re
from pathlib import Path
from typing import Any, Dict, List, Optional
from app.core.duckdb_manager import query_engine
from app.services.ingestion import dataset_parquet_path


def _safe_ident(name: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9_]", "_", name.strip())
    return f'"{cleaned}"'


def compile_semantic_query(
    tables_meta: List[Dict[str, Any]],
    relationships: List[Dict[str, Any]],
    measures: List[Dict[str, Any]],
    selected_measures: List[str],
    dimensions: Optional[List[str]] = None,
    filters: Optional[List[Dict[str, Any]]] = None,
    order_by: Optional[List[Dict[str, str]]] = None,
    limit: int = 1000,
) -> Dict[str, Any]:
    """
    Compile a semantic query (dimensions + reusable measures + filters + relationships)
    into a single validated DuckDB SQL query, guaranteeing consistent metric calculation.
    """
    if not tables_meta:
        raise ValueError("At least one dataset table is required in the semantic model.")

    # Map table alias -> Parquet path
    table_paths: Dict[str, Path] = {}
    alias_by_id: Dict[str, str] = {}
    for t in tables_meta:
        ds_id = t["dataset_id"]
        alias = re.sub(r"[^a-zA-Z0-9_]", "_", t.get("alias") or t.get("name") or ds_id)
        table_paths[alias] = dataset_parquet_path(ds_id, "current")
        alias_by_id[ds_id] = alias

    base_alias = alias_by_id[tables_meta[0]["dataset_id"]]
    from_clause = f'FROM "{base_alias}"'

    joined = {tables_meta[0]["dataset_id"]}
    for rel in relationships:
        from_id = rel.get("from_dataset_id")
        to_id = rel.get("to_dataset_id")
        from_col = rel.get("from_column")
        to_col = rel.get("to_column")
        if from_id in joined and to_id in alias_by_id and to_id not in joined:
            a_from = alias_by_id[from_id]
            a_to = alias_by_id[to_id]
            from_clause += f' LEFT JOIN "{a_to}" ON "{a_from}".{_safe_ident(from_col)} = "{a_to}".{_safe_ident(to_col)}'
            joined.add(to_id)
        elif to_id in joined and from_id in alias_by_id and from_id not in joined:
            a_from = alias_by_id[from_id]
            a_to = alias_by_id[to_id]
            from_clause += f' LEFT JOIN "{a_from}" ON "{a_to}".{_safe_ident(to_col)} = "{a_from}".{_safe_ident(from_col)}'
            joined.add(from_id)

    select_parts: List[str] = []
    group_by_parts: List[str] = []

    for dim in dimensions or []:
        if "." in dim:
            t_part, c_part = dim.split(".", 1)
            expr = f'{_safe_ident(t_part)}.{_safe_ident(c_part)}'
            alias_out = _safe_ident(c_part)
        else:
            expr = _safe_ident(dim)
            alias_out = _safe_ident(dim)
        select_parts.append(f"{expr} AS {alias_out}")
        group_by_parts.append(expr)

    measure_map = {m["name"]: m for m in measures}
    for m_name in selected_measures:
        m = measure_map.get(m_name)
        if not m:
            raise ValueError(f"Semantic measure '{m_name}' not found.")
        expr = m["expression"].strip()
        # Basic safety check on measure expression
        if ";" in expr:
            raise ValueError(f"Invalid measure expression for '{m_name}'")
        select_parts.append(f"({expr}) AS {_safe_ident(m_name)}")

    if not select_parts:
        select_parts = ["*"]

    where_clauses: List[str] = []
    for f in filters or []:
        col = f.get("column")
        op = f.get("operator", "=")
        val = f.get("value")
        if not col:
            continue
        col_expr = (
            f'{_safe_ident(col.split(".", 1)[0])}.{_safe_ident(col.split(".", 1)[1])}'
            if "." in col
            else _safe_ident(col)
        )
        if op in ("=", "!=", ">", "<", ">=", "<="):
            if isinstance(val, (int, float)):
                where_clauses.append(f"{col_expr} {op} {val}")
            else:
                safe_v = str(val).replace("'", "''")
                where_clauses.append(f"{col_expr} {op} '{safe_v}'")
        elif op == "IN" and isinstance(val, list) and val:
            vals = ", ".join(
                str(v) if isinstance(v, (int, float)) else "'" + str(v).replace("'", "''") + "'"
                for v in val
            )
            where_clauses.append(f"{col_expr} IN ({vals})")
        elif op == "BETWEEN" and isinstance(val, list) and len(val) == 2:
            v1 = str(val[0]).replace("'", "''")
            v2 = str(val[1]).replace("'", "''")
            where_clauses.append(f"{col_expr} BETWEEN '{v1}' AND '{v2}'")

    sql = f"SELECT {', '.join(select_parts)} {from_clause}"
    if where_clauses:
        sql += " WHERE " + " AND ".join(where_clauses)
    if group_by_parts and selected_measures:
        sql += " GROUP BY " + ", ".join(group_by_parts)
    if order_by:
        ob_parts = [f"{_safe_ident(o['column'])} {'DESC' if o.get('direction', 'asc').lower() == 'desc' else 'ASC'}" for o in order_by]
        sql += " ORDER BY " + ", ".join(ob_parts)
    sql += f" LIMIT {min(int(limit), 50000)}"

    return {"sql": sql, "tables": table_paths}


def execute_semantic_query(
    tables_meta: List[Dict[str, Any]],
    relationships: List[Dict[str, Any]],
    measures: List[Dict[str, Any]],
    selected_measures: List[str],
    dimensions: Optional[List[str]] = None,
    filters: Optional[List[Dict[str, Any]]] = None,
    order_by: Optional[List[Dict[str, str]]] = None,
    limit: int = 1000,
    rls_filters: Optional[List[Dict[str, Any]]] = None,
    restricted_columns: Optional[List[str]] = None,
) -> Dict[str, Any]:
    compiled = compile_semantic_query(
        tables_meta=tables_meta,
        relationships=relationships,
        measures=measures,
        selected_measures=selected_measures,
        dimensions=dimensions,
        filters=filters,
        order_by=order_by,
        limit=limit,
    )
    return query_engine.execute_query(
        sql=compiled["sql"],
        tables=compiled["tables"],
        max_rows=limit,
        rls_filters=rls_filters,
        restricted_columns=restricted_columns,
    )
