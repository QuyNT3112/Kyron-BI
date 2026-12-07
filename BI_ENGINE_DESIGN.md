# KYRON BI — Analytical BI Engine Design

## Analytical Engine Abstraction
`apps/bi-engine/app/core/duckdb_manager.py` defines `AnalyticalEngine` (ABC) with `DuckDBQueryEngine` as the primary implementation. Additional engines (such as ClickHouse) can implement `execute_query()` without changing NestJS or frontend contracts.

## Execution Flow
1. Read `current.parquet` via Polars and convert to an Apache Arrow table.
2. Register only the authorized tables in an isolated in-memory DuckDB connection with `enable_external_access = false`.
3. Validate SQL via `validate_readonly_sql()` (blocks DDL/DML, multiple statements, and file/network functions; enforces `LIMIT`).
4. Apply Row-Level Security (`WHERE`) and Column-Level Security (`SELECT` projection) wrappers.
5. Execute via `con.sql(final_sql).to_arrow_table()` and return columns, rows, row count, and `execution_time_ms`.
