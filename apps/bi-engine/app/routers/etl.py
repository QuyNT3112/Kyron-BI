from typing import Any, Dict, List, Optional
import polars as pl
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from app.security import verify_internal_token
from app.services.auto_pipeline import load_job_state
from app.services.etl import propose_ai_cleaning_steps, run_etl_pipeline, run_gold_etl, run_silver_etl
from app.services.ingestion import dataset_parquet_path

router = APIRouter(prefix="/internal/etl", tags=["ETL"], dependencies=[Depends(verify_internal_token)])


class ETLPipelineRequest(BaseModel):
    dataset_id: str
    steps: List[Dict[str, Any]]
    commit: bool = False


class AICleanRequest(BaseModel):
    dataset_id: str
    instruction: Optional[str] = None


@router.post("/execute")
async def execute_etl(req: ETLPipelineRequest):
    try:
        return run_etl_pipeline(req.dataset_id, req.steps, commit=req.commit)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"ETL execution failed: {exc}")


@router.post("/ai-propose")
async def ai_propose_cleaning(req: AICleanRequest):
    path = dataset_parquet_path(req.dataset_id, "current")
    if not path.exists():
        raise HTTPException(status_code=404, detail="Dataset not found")
    df = pl.read_parquet(path)
    proposals = propose_ai_cleaning_steps(df, req.instruction)
    return {"dataset_id": req.dataset_id, "proposals": proposals}


@router.get("/jobs/{job_id}")
async def internal_job_status(job_id: str):
    state = load_job_state(job_id)
    if state is None:
        raise HTTPException(status_code=404, detail=f"Job '{job_id}' not found")
    return state.model_dump()
