# KYRON BI — Development Guide

## Prerequisites
- Node.js 20+ (verified on v24.16.0)
- Python 3.11+ (verified on 3.11.7)
- PostgreSQL 16/17 (or `DB_TYPE=sqlite` for quick local testing)

## Running Services Locally

### 1. FastAPI BI & AI Engine (`apps/bi-engine`)
```powershell
cd apps/bi-engine
.\.venv\Scripts\uvicorn.exe app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 2. NestJS Application Backend (`apps/api`)
```powershell
cd apps/api
$env:DB_TYPE="sqlite" # or set DATABASE_URL for PostgreSQL
npm run start:dev
```

### 3. React Frontend (`apps/web`)
```powershell
cd apps/web
npm run dev
```
Open `http://localhost:5173`.
