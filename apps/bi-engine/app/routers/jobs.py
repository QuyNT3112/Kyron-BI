"""Public v1 API endpoints for Zero-Config Auto-Dashboard, Celery Job Tracking, and Copilot."""

import shutil
import uuid
from pathlib import Path
from typing import Optional

import polars as pl
from fastapi import APIRouter, File, Form, HTTPException, UploadFile
from pydantic import BaseModel

from app.config import settings
from app.core.duckdb_manager import SafeAggregationRequest, query_engine
from app.services.ai_service import (
    AutoDashboardBlueprint,
    modify_dashboard_with_copilot,
)
from app.services.auto_pipeline import (
    get_dashboard_payload,
    hydrate_dashboard_with_duckdb,
    list_dashboards,
    load_job_state,
)
from app.services.banking_samples import (
    BANKING_SAMPLE_CATALOG,
    build_banking_sample_dataframe,
)
from app.services.ingestion import (
    load_file_to_polars,
    medallion_dir,
    medallion_parquet_path,
    save_bronze_parquet,
)
from app.workers.celery_app import dispatch_auto_dashboard_job

router = APIRouter(prefix="/api/v1", tags=["Zero-Config Auto-Dashboard"])


class SampleTriggerRequest(BaseModel):
    sample_key: str = "credit_risk"
    rows: int = 5000
    sync: bool = False


class CopilotPromptRequest(BaseModel):
    prompt: str


@router.get("/auto-dashboard/samples")
async def get_available_samples():
    return {
        "samples": [
            {"key": k, **v} for k, v in BANKING_SAMPLE_CATALOG.items()
        ]
    }


@router.post("/auto-dashboard/sample")
async def trigger_sample_auto_dashboard(req: SampleTriggerRequest):
    if req.sample_key not in BANKING_SAMPLE_CATALOG:
        raise HTTPException(
            status_code=400,
            detail=f"Unknown sample '{req.sample_key}'. Available: {list(BANKING_SAMPLE_CATALOG.keys())}",
        )
    dataset_id = f"{req.sample_key}_{uuid.uuid4().hex[:8]}"
    df = build_banking_sample_dataframe(req.sample_key, rows=max(100, min(req.rows, 100000)))
    save_bronze_parquet(df, dataset_id=dataset_id)
    job_state = dispatch_auto_dashboard_job(dataset_id=dataset_id, run_sync=req.sync)
    return {
        "job_id": job_state.job_id,
        "dataset_id": dataset_id,
        "status": job_state.status,
    }


@router.post("/auto-dashboard/upload")
async def trigger_upload_auto_dashboard(
    file: UploadFile = File(...),
    sheet_name: Optional[str] = Form(default=None),
    delimiter: Optional[str] = Form(default=None),
    sync: bool = Form(default=False),
):
    if not file.filename:
        raise HTTPException(status_code=400, detail="Missing filename")

    ext = Path(file.filename).suffix.lower().lstrip(".")
    if ext not in ("csv", "tsv", "txt", "xlsx", "xlsm", "xls", "parquet", "json"):
        raise HTTPException(status_code=400, detail=f"Unsupported file format '.{ext}' for Auto-Dashboard")

    upload_id = uuid.uuid4().hex[:10]
    safe_stem = "".join(c if c.isalnum() or c == "_" else "_" for c in Path(file.filename).stem).strip("_") or "dataset"
    dataset_id = f"{safe_stem.lower()}_{upload_id}"
    temp_path = settings.uploads_dir / f"{upload_id}_{file.filename}"

    try:
        with temp_path.open("wb") as buffer:
            shutil.copyfileobj(file.file, buffer)
        df, _ = load_file_to_polars(temp_path, ext, sheet_name=sheet_name, delimiter=delimiter)
        if df.height == 0 or df.width == 0:
            raise HTTPException(status_code=400, detail="Uploaded file contains no rows or columns")
        save_bronze_parquet(df, dataset_id=dataset_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"Failed to ingest file: {exc}")

    job_state = dispatch_auto_dashboard_job(dataset_id=dataset_id, run_sync=sync)
    return {
        "job_id": job_state.job_id,
        "dataset_id": dataset_id,
        "filename": file.filename,
        "status": job_state.status,
    }


@router.get("/jobs/{job_id}")
async def get_job_status(job_id: str):
    state = load_job_state(job_id)
    if state is None:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return state.model_dump()


@router.get("/dashboards")
async def get_all_dashboards():
    return {"dashboards": list_dashboards()}


@router.get("/dashboards/{dataset_id}")
async def get_single_dashboard(dataset_id: str):
    payload = get_dashboard_payload(dataset_id)
    if payload is None:
        raise HTTPException(status_code=404, detail=f"Dashboard for dataset '{dataset_id}' not found")
    return payload


@router.post("/dashboards/{dataset_id}/copilot")
async def copilot_modify_dashboard(dataset_id: str, req: CopilotPromptRequest):
    meta_dir = medallion_dir(dataset_id, "metadata")
    dash_path = meta_dir / "dashboard.json"
    if not dash_path.exists():
        raise HTTPException(status_code=404, detail=f"Dashboard for dataset '{dataset_id}' not found")

    blueprint = AutoDashboardBlueprint.model_validate_json(dash_path.read_text(encoding="utf-8"))
    gold_path = medallion_parquet_path(dataset_id, "gold", "fact")
    if not gold_path.exists():
        raise HTTPException(status_code=404, detail="Gold Parquet table not found")

    valid_cols = pl.read_parquet_schema(gold_path).names()
    updated_bp, changes = modify_dashboard_with_copilot(blueprint, req.prompt, valid_cols)
    hydrated = hydrate_dashboard_with_duckdb(updated_bp)
    dash_path.write_text(hydrated.model_dump_json(indent=2), encoding="utf-8")

    return {
        "dashboard": hydrated.model_dump(),
        "changes_applied": changes,
    }


@router.post("/query/aggregate")
async def public_safe_aggregate(req: SafeAggregationRequest, use_cache: bool = True):
    try:
        gold_path = medallion_parquet_path(req.dataset_id, "gold", "fact")
        return query_engine.execute_safe_aggregation(req, gold_path, use_cache=use_cache)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
