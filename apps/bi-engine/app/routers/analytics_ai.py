import shutil
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from pydantic import BaseModel

from app.config import settings
from app.security import verify_internal_token
from app.services.analytics import (
    run_anomaly_detection,
    run_correlation_analysis,
    run_descriptive_analytics,
    run_forecast,
    run_what_if_simulation,
)
from app.services.ai_service import (
    answer_nl_query,
    check_ollama_status,
    generate_dashboard_spec,
    refine_dashboard_spec,
)
from app.services.banking_samples import generate_synthetic_banking_datasets, get_banking_templates
from app.services.connectors import build_connector
from app.services.ingestion import profile_dataframe, save_dataset_parquet
from app.services.powerbi_import import inspect_powerbi_artifact

router = APIRouter(prefix="/internal", tags=["Analytics, AI, Connectors & Interop"], dependencies=[Depends(verify_internal_token)])


class DescriptiveReq(BaseModel):
    dataset_id: str
    column: str
    group_by: Optional[str] = None


class CorrelationReq(BaseModel):
    dataset_id: str
    columns: Optional[List[str]] = None


class AnomalyReq(BaseModel):
    dataset_id: str
    value_column: str
    date_column: Optional[str] = None
    z_threshold: float = 2.5


class ForecastReq(BaseModel):
    dataset_id: str
    date_column: str
    value_column: str
    periods: int = 6


class WhatIfReq(BaseModel):
    base_metrics: Dict[str, float]
    adjustments: Dict[str, float]


@router.post("/analytics/descriptive")
async def api_descriptive(req: DescriptiveReq):
    try:
        return run_descriptive_analytics(req.dataset_id, req.column, req.group_by)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/analytics/correlation")
async def api_correlation(req: CorrelationReq):
    try:
        return run_correlation_analysis(req.dataset_id, req.columns)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/analytics/anomalies")
async def api_anomalies(req: AnomalyReq):
    try:
        return run_anomaly_detection(req.dataset_id, req.value_column, req.date_column, req.z_threshold)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/analytics/forecast")
async def api_forecast(req: ForecastReq):
    try:
        return run_forecast(req.dataset_id, req.date_column, req.value_column, req.periods)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/analytics/what-if")
async def api_what_if(req: WhatIfReq):
    return run_what_if_simulation(req.base_metrics, req.adjustments)


# ---- AI Endpoints ----
class NLQueryReq(BaseModel):
    question: str
    dataset_id: str
    table_name: str
    columns: List[Dict[str, Any]]
    measures: Optional[List[Dict[str, Any]]] = None
    model: Optional[str] = None
    ollama_url: Optional[str] = None


class DashboardGenReq(BaseModel):
    prompt: str
    dataset_id: str
    table_name: str
    columns: List[Dict[str, Any]]


class DashboardRefineReq(BaseModel):
    dashboard: Dict[str, Any]
    instruction: str


@router.get("/ai/ollama-status")
async def api_ollama_status(base_url: Optional[str] = None):
    return await check_ollama_status(base_url)


@router.post("/ai/nl-query")
async def api_nl_query(req: NLQueryReq):
    try:
        return await answer_nl_query(
            question=req.question,
            dataset_id=req.dataset_id,
            table_name=req.table_name,
            columns=req.columns,
            measures=req.measures,
            model=req.model,
            ollama_url=req.ollama_url,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/ai/generate-dashboard")
async def api_generate_dashboard(req: DashboardGenReq):
    return await generate_dashboard_spec(req.prompt, req.dataset_id, req.table_name, req.columns)


@router.post("/ai/refine-dashboard")
async def api_refine_dashboard(req: DashboardRefineReq):
    return refine_dashboard_spec(req.dashboard, req.instruction)


# ---- Connectors ----
class ConnectorReq(BaseModel):
    connector_type: str
    config: Dict[str, Any]
    table_name: Optional[str] = None
    limit: int = 1000


@router.post("/connectors/test")
async def api_connector_test(req: ConnectorReq):
    try:
        conn = build_connector(req.connector_type, req.config)
        return conn.test_connection()
    except Exception as exc:
        return {"ok": False, "message": str(exc)}


@router.post("/connectors/tables")
async def api_connector_tables(req: ConnectorReq):
    try:
        conn = build_connector(req.connector_type, req.config)
        return {"tables": conn.list_tables()}
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post("/connectors/import")
async def api_connector_import(req: ConnectorReq):
    try:
        conn = build_connector(req.connector_type, req.config)
        df = conn.preview_table(req.table_name or "endpoint_data", limit=req.limit)
        ds_id, _, _ = save_dataset_parquet(df)
        return {
            "dataset_id": ds_id,
            "profile": profile_dataframe(df),
            "preview_rows": df.head(50).to_dicts(),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---- Power BI Interop ----
@router.post("/powerbi/inspect")
async def api_powerbi_inspect(file: UploadFile = File(...)):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")
    temp_path = settings.uploads_dir / f"pbi_{uuid.uuid4()}_{file.filename}"
    with temp_path.open("wb") as buf:
        shutil.copyfileobj(file.file, buf)
    return inspect_powerbi_artifact(temp_path, file.filename)


# ---- Banking Synthetic Samples ----
@router.post("/banking/seed-samples")
async def api_seed_banking():
    return {"datasets": generate_synthetic_banking_datasets()}


@router.get("/banking/templates")
async def api_banking_templates():
    return {"templates": get_banking_templates()}
