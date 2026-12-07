# KYRON BI — Intelligence Beyond Data

KYRON BI is an AI-native Business Intelligence platform combining interactive data preparation, relational data modeling, a centralized semantic layer, Apache ECharts & AG Grid visualizations, drag-and-drop dashboard composition, and local-first AI analytics via Ollama.

## Architecture

- **Frontend (`apps/web`)**: React 18, TypeScript, Tailwind CSS, Apache ECharts, AG Grid, `react-grid-layout`, Zustand.
- **Application Backend (`apps/api`)**: Node.js, NestJS, TypeORM, PostgreSQL (with SQLite local fallback), JWT + RBAC, Socket.IO WebSockets, Swagger/OpenAPI.
- **BI & AI Engine (`apps/bi-engine`)**: Python 3.11, FastAPI, DuckDB, Polars, Apache Arrow, `pdfplumber`, `openpyxl`, `reportlab`, Celery + Redis, Ollama.

## Quick Start (Docker Compose)

```bash
cp .env.example .env
docker compose up --build
```

- Frontend: `http://localhost:5173`
- NestJS API & Swagger: `http://localhost:4000/api/docs`
- FastAPI BI Engine & OpenAPI: `http://localhost:8000/docs`

## Quick Start (Local Development)

See [DEVELOPMENT_GUIDE.md](DEVELOPMENT_GUIDE.md).
