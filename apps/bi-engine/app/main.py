import uuid
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.routers import analytics_ai, datasets, etl, jobs, query

app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="KYRON BI — Zero-Config Auto-Dashboard Engine (Medallion + DuckDB + Parquet + Celery)",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def correlation_id_middleware(request: Request, call_next):
    corr_id = request.headers.get("X-Correlation-ID", str(uuid.uuid4()))
    response = await call_next(request)
    response.headers["X-Correlation-ID"] = corr_id
    return response


@app.get("/health")
async def health():
    return {
        "status": "ok",
        "service": "kyron-bi-engine",
        "version": settings.APP_VERSION,
    }


app.include_router(datasets.router)
app.include_router(etl.router)
app.include_router(query.router)
app.include_router(analytics_ai.router)
app.include_router(jobs.router)
