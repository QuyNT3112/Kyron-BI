# KYRON BI — Testing & Quality Assurance

## Automated Test Suites

### 1. FastAPI BI & AI Engine (`pytest`)
Tests file ingestion, ETL pipeline, DuckDB SQL execution, SQL injection/DDL blocking, CSV/XLSX/PDF export, synthetic banking samples, anomaly detection, forecasting, NL-to-SQL, SQLite connector, and TMDL Power BI inspection:
```powershell
cd apps/bi-engine
.\.venv\Scripts\python.exe -m pytest -v
```

### 2. NestJS Application Backend (`jest` + `supertest`)
Tests user registration, JWT auth, workspace/project creation, and dashboard persistence/reopening:
```powershell
cd apps/api
npm run build
npx jest --config jest.config.json
```

### 3. React Frontend (`vitest` + `vite build`)
```powershell
cd apps/web
npm test
npm run build
```

### 4. Performance Benchmarks (100,000 rows)
Measured on `Windows-10-10.0.26100-SP0` (16 CPUs) via `apps/bi-engine/tests/benchmark.py`:
- **Ingestion + Parquet Save (100k rows)**: `49.29 ms`
- **Polars ETL Pipeline (filter + calculated column + profile + commit)**: `26.65 ms`
- **DuckDB Aggregation Query (grouped)**: `51.30 ms`
- **10 Concurrent DuckDB Queries**: `174.83 ms` total (`17.48 ms` average/query)

## Known Limitations
- **PDF Extraction**: Supports embedded vector tables via `pdfplumber`; scanned/image-only PDFs requiring OCR are not extracted without an external OCR engine.
- **Power BI (`.pbix`)**: Inspects OPC archive structure, `Report/Layout`, and `DataModelSchema` (in `.pbit`/`.tmdl`/`.pbir`); proprietary binary VertiPaq `DataModel` blobs cannot be decoded without Analysis Services.
- **Redis/Celery & MinIO**: Configured in `docker-compose.yml`; when running locally on Windows without Redis/MinIO, Celery runs in eager/in-memory mode and files are stored under `DATA_DIR`.
