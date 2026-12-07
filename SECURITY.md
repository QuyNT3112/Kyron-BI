# KYRON BI — Security & Governance

1. **Authentication**: JWT Bearer tokens (`passport-jwt`) with `bcryptjs` password hashing.
2. **Authorization**: `AuthGuard('jwt')` on all application routes; `RolesGuard` for RBAC (`admin`, `analyst`, `viewer`).
3. **Internal Service Auth**: FastAPI `/internal/*` routes require `X-Internal-Service-Token`. The frontend never communicates directly with FastAPI or DuckDB.
4. **SQL Sandbox**: `validate_readonly_sql()` enforces single-statement `SELECT`/`WITH`, blocks DDL/DML (`DROP`, `DELETE`, `INSERT`, `UPDATE`, `ALTER`, `ATTACH`, `COPY`, `PRAGMA`) and file/network functions (`read_parquet`, `read_csv`, `http_get`), and sets `enable_external_access TO false` in DuckDB.
5. **Row-Level & Column-Level Security**: `apply_rls_and_cls()` injects role-based predicates and column projections at query execution time.
6. **Audit Trail**: User actions (login, dataset upload, ETL commit, dashboard creation, SQL execution) are recorded in `audit_logs`.
