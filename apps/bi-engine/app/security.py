import re
from typing import List, Optional, Dict, Any
from fastapi import Header, HTTPException, status
from app.config import settings


async def verify_internal_token(
    x_internal_service_token: Optional[str] = Header(default=None, alias="X-Internal-Service-Token")
):
    """Enforce internal service authentication between NestJS and FastAPI."""
    if not x_internal_service_token or x_internal_service_token != settings.INTERNAL_SERVICE_TOKEN:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token",
        )
    return True


FORBIDDEN_SQL_KEYWORDS = [
    r"\bDROP\b",
    r"\bDELETE\b",
    r"\bINSERT\b",
    r"\bUPDATE\b",
    r"\bALTER\b",
    r"\bCREATE\b",
    r"\bREPLACE\b",
    r"\bTRUNCATE\b",
    r"\bATTACH\b",
    r"\bDETACH\b",
    r"\bCOPY\b",
    r"\bEXPORT\b",
    r"\bIMPORT\b",
    r"\bLOAD\b",
    r"\bINSTALL\b",
    r"\bCALL\b",
    r"\bEXEC\b",
    r"\bEXECUTE\b",
    r"\bPRAGMA\b",
    r"\bSET\b",
    r"\bVACUUM\b",
    r"\bGRANT\b",
    r"\bREVOKE\b",
]

FORBIDDEN_FUNCTIONS = [
    r"\bread_csv\b",
    r"\bread_parquet\b",
    r"\bread_json\b",
    r"\bparquet_scan\b",
    r"\bglob\b",
    r"\bhttp_get\b",
    r"\bsqlite_scan\b",
    r"\bpostgres_scan\b",
]


def validate_readonly_sql(sql: str, max_rows: int = 50000) -> str:
    """
    Validate that SQL is strictly a single read-only SELECT / WITH CTE query.
    Blocks DDL/DML, multiple statements, and dangerous file-system/network functions.
    Appends a safe LIMIT if none is present.
    """
    if not sql or not sql.strip():
        raise ValueError("SQL query cannot be empty.")

    cleaned = sql.strip()
    # Strip trailing semicolon if single statement
    if cleaned.endswith(";"):
        cleaned = cleaned[:-1].strip()

    # Disallow multiple statements
    # Remove string literals before checking for semicolons
    no_strings = re.sub(r"'([^']|'')*'", "''", cleaned)
    if ";" in no_strings:
        raise ValueError("Multiple SQL statements are not permitted.")

    upper = no_strings.upper().lstrip()
    if not (upper.startswith("SELECT") or upper.startswith("WITH")):
        raise ValueError("Only read-only SELECT or WITH (CTE) queries are permitted.")

    for pattern in FORBIDDEN_SQL_KEYWORDS:
        if re.search(pattern, no_strings, re.IGNORECASE):
            kw = pattern.replace(r"\b", "")
            raise ValueError(f"Forbidden SQL keyword detected: {kw}")

    for pattern in FORBIDDEN_FUNCTIONS:
        if re.search(pattern, no_strings, re.IGNORECASE):
            fn = pattern.replace(r"\b", "")
            raise ValueError(f"Direct file/network function not permitted in user SQL: {fn}")

    # Enforce row limit
    if not re.search(r"\bLIMIT\s+\d+", no_strings, re.IGNORECASE):
        cleaned = f"SELECT * FROM ({cleaned}) AS _kyron_sub LIMIT {max_rows}"

    return cleaned


def apply_rls_and_cls(
    sql: str,
    rls_filters: Optional[List[Dict[str, Any]]] = None,
    restricted_columns: Optional[List[str]] = None,
    available_columns: Optional[List[str]] = None,
) -> str:
    """
    Wrap query with Row-Level Security predicates and Column-Level Security projections.
    """
    wrapped = f"SELECT * FROM ({sql}) AS _rls_base"
    if rls_filters:
        predicates = []
        for f in rls_filters:
            col = re.sub(r"[^a-zA-Z0-9_]", "", str(f.get("column", "")))
            op = f.get("operator", "=")
            val = f.get("value")
            if not col:
                continue
            if op in ("=", "!=", ">", "<", ">=", "<="):
                if isinstance(val, (int, float)):
                    predicates.append(f'"{col}" {op} {val}')
                else:
                    safe_val = str(val).replace("'", "''")
                    predicates.append(f'"{col}" {op} \'{safe_val}\'')
            elif op == "IN" and isinstance(val, list) and val:
                items = ", ".join(
                    str(v) if isinstance(v, (int, float)) else "'" + str(v).replace("'", "''") + "'"
                    for v in val
                )
                predicates.append(f'"{col}" IN ({items})')
        if predicates:
            wrapped = f"{wrapped} WHERE {' AND '.join(predicates)}"

    if restricted_columns and available_columns:
        restricted_set = {c.lower() for c in restricted_columns}
        allowed = [f'"{c}"' for c in available_columns if c.lower() not in restricted_set]
        if allowed:
            wrapped = f"SELECT {', '.join(allowed)} FROM ({wrapped}) AS _cls_base"

    return wrapped
