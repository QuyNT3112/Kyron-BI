# KYRON-BI — Zero-Config Auto-Dashboard & Medallion OLAP Platform

> **1-Click Automated Business Intelligence** powered by **Python (FastAPI)**, **Medallion Architecture (Bronze / Silver / Gold Parquet)**, **DuckDB OLAP**, **Celery + Redis**, **Pydantic v2 Structured AI Outputs**, and **React + ECharts**.

Upload any raw dataset (CSV, Excel, JSON, Parquet) or click **"Chạy thử dữ liệu mẫu Ngân hàng (1-Click)"** — KYRON-BI automatically executes end-to-end ETL, Data Quality validation, Parquet optimization, and AI-driven dashboard generation with zero manual configuration.

---

## System Architecture

```mermaid
flowchart LR
    UI["React + Vite + ECharts<br/>(apps/web)"] -->|"1-Click Upload / Sample"| API["FastAPI BI Engine<br/>(apps/bi-engine :8000)"]
    UI -.->|"Auth / Workspace Gateway"| GW["NestJS Gateway<br/>(apps/api :4000)"]
    API -->|"Dispatch Async Job"| CELERY["Celery Worker<br/>(Exponential Backoff)"]
    CELERY <-->|"Broker & Result"| REDIS[("Redis :6379")]

    subgraph MED["Medallion Lakehouse Storage (Parquet)"]
        B["Bronze<br/>raw.parquet"] -->|"Polars Cleaning +<br/>Pydantic Data Quality"| S["Silver<br/>cleaned.parquet +<br/>quality_report.json"]
        S -->|"ZSTD + Row-Group Sort +<br/>Pre-Aggregations"| G["Gold<br/>fact.parquet +<br/>agg_*.parquet"]
    end

    CELERY --> MED
    CELERY -->|"Pydantic Structured Output"| AI["AI Blueprint + Copilot<br/>(Ollama / Schema Engine)"]
    API -->|"Whitelist + Parameterized SQL"| DUCK["DuckDB OLAP Engine<br/>(Direct Parquet Pushdown)"]
    DUCK <-->|"Query Cache"| REDIS
    DUCK --> G
```

---

## Core Engineering Highlights

### 1. Medallion ETL & Pydantic v2 Data Quality (`apps/bi-engine/app/services/`)
- **Bronze (`bronze/raw.parquet`)**: Raw ingestion across CSV, TSV, Excel (`.xlsx/.xls`), JSON, and Parquet via Polars.
- **Silver (`silver/cleaned.parquet`)**: Automated column sanitization, deduplication, date parsing, missing-value imputation, extreme outlier (`>3*IQR`) winsorization, and a persisted **Pydantic v2 `DataQualityReport`** (`quality_score`, completeness %, null ratios, outlier counts, and semantic role detection: `datetime` / `dimension` / `measure` / `identifier`).
- **Gold (`gold/fact.parquet` + `gold/agg_*.parquet`)**: ZSTD-compressed Parquet sorted by primary datetime column for row-group pruning, plus materialized pre-aggregations.

### 2. High-Performance DuckDB OLAP & SQL Injection Guard (`app/core/duckdb_manager.py`)
- Executes queries directly over Gold Parquet tables with `SET enable_external_access TO false`.
- **SQL-Injection-Proof `execute_safe_aggregation`**: Strict schema-level whitelisting of column names, aggregation functions (`SUM`, `AVG`, `COUNT`, `MIN`, `MAX`), and filter operators (`=`, `!=`, `>`, `>=`, `<`, `<=`, `IN`, `NOT IN`, `CONTAINS`, `IS NULL`, `IS NOT NULL`) with bound parameters (`?`).
- **Redis Query Caching** (with automatic in-memory TTL fallback) keyed by `dataset_id` + query hash.

### 3. Celery Async Orchestration & Step Telemetry (`app/workers/celery_app.py`, `app/services/auto_pipeline.py`)
- Asynchronous `run_auto_dashboard_pipeline` dispatched to Celery with exponential backoff retries (`autoretry_for=(Exception,)`, `retry_backoff=True`, `max_retries=3`).
- Real-time job polling endpoint `GET /api/v1/jobs/{job_id}` reporting step states (`INGESTING`, `CLEANING_SILVER`, `BUILDING_GOLD`, `GENERATING_DASHBOARD`, `COMPLETED`, `FAILED`) and per-step execution duration (ms).

### 4. Pydantic Structured AI Blueprint & Copilot (`app/services/ai_service.py`)
- Enforces `AutoDashboardBlueprint` schema (3–4 KPI cards + 4–6 ECharts configurations + executive insight) so JSON parsing never fails, with schema-aware deterministic fallback when Ollama is offline.
- Interactive **AI Copilot** (`POST /api/v1/dashboards/{dataset_id}/copilot`) for natural-language chart edits (e.g., *"Đổi biểu đồ 1 sang biểu đồ cột"*).

### 5. Streamlined 2-Flow Frontend (`apps/web/src/`)
- **Flow 1 — Unified Upload & Sample Hub (`HomeView.tsx`)**: Drag-and-drop upload, 1-Click Banking Samples (`credit_risk`, `bank_churn`), real-time Celery progress stepper, and auto-redirect to `/dashboard/:id`.
- **Flow 2 — Smart Dashboard (`SmartDashboardView.tsx`)**: Clean View Mode with KPI cards, ECharts visualizations, right-side **AI Copilot Drawer**, and **Pipeline & Query Metrics** modal (Gold schema, Data Quality report, ETL & DuckDB timings).

---

## Performance Benchmark (100,000 Rows — Banking Credit Risk)

Measured via `apps/bi-engine/tests/benchmark.py` (16-core Windows host, Polars + DuckDB + Parquet ZSTD):

| Stage / Operation | Latency |
| --- | --- |
| Bronze Ingestion (100k rows $\rightarrow$ Parquet) | `744.23 ms` |
| Silver ETL + Data Quality Report | `88.14 ms` |
| Gold ETL + Pre-Aggregations | `84.27 ms` |
| DuckDB Cold Safe-Aggregation Query | `209.32 ms` |
| DuckDB Cached Query (`cache_hit=True`) | `0.16 ms` |
| 10 Concurrent DuckDB Queries | `291.07 ms` total (`29.11 ms/query`) |

---

## Quick Start (1 Command)

Start the entire stack (**FastAPI BI Engine + Celery Worker + Redis + PostgreSQL + NestJS Gateway + React Web**):

```bash
docker compose up -d --build
```

- **Web UI (Zero-Config Auto-Dashboard):** http://localhost:5173
- **Python BI Engine API Docs (Swagger):** http://localhost:8000/docs
- **NestJS Gateway:** http://localhost:4000

### Local Development & Testing

```bash
# 1. Python BI Engine (tests + 100k benchmark)
cd apps/bi-engine
python -m pytest -v
PYTHONPATH=. python tests/benchmark.py
uvicorn app.main:app --reload --port 8000

# 2. Frontend (React + Vite)
cd apps/web
npm install
npm run build
npm test
npm run dev
```
