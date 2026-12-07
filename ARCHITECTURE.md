# KYRON BI — System Architecture

## Two-Backend Modular Design

KYRON BI separates **application governance & metadata** from **analytical data processing**:

1. **Application Layer (`apps/api` — NestJS)**
   - Handles JWT authentication, RBAC (`admin`, `analyst`, `viewer`), workspaces, projects, dashboard metadata, collaboration comments, scheduled jobs, notifications, and audit logs.
   - Persists metadata in PostgreSQL via TypeORM.
   - Communicates with the Python BI Engine over internal HTTP authenticated via `X-Internal-Service-Token` and `X-Correlation-ID`.
   - Enforces user permissions and Row-Level / Column-Level Security policies before forwarding queries.

2. **BI & AI Layer (`apps/bi-engine` — FastAPI)**
   - Handles multi-format file ingestion (CSV, TXT, TSV, XLSX, XLS, JSON, XML, Parquet, PDF tabular extraction).
   - Stores analytical datasets as versioned Parquet files (`original.parquet` preserved untouched; `current.parquet` updated on ETL commit).
   - Executes read-only analytical SQL in isolated in-memory DuckDB instances using Apache Arrow zero-copy table registration.
   - Runs Polars ETL pipelines, data profiling, relationship suggestions, semantic query compilation, forecasting, anomaly detection, and Ollama NL-to-SQL.
