"""Zero-Config Auto-Dashboard Orchestrator:
Ingestion (Bronze) -> Cleaning & Quality (Silver) -> Parquet & Pre-Aggs (Gold)
-> Pydantic Structured AI Blueprint -> DuckDB Hydration.
"""

import asyncio
from datetime import datetime, timezone
import json
from pathlib import Path
import time
from typing import Any, Dict, List, Literal, Optional
import uuid

import polars as pl
from pydantic import BaseModel, Field

from app.config import settings
from app.core.duckdb_manager import SafeAggregationRequest, query_engine
from app.services.ai_service import (
    AutoDashboardBlueprint,
    generate_auto_dashboard_blueprint,
)
from app.services.data_quality import load_quality_report
from app.services.etl import run_gold_etl, run_silver_etl
from app.services.ingestion import (
    medallion_dir,
    medallion_parquet_path,
    save_bronze_parquet,
)

JobStatus = Literal[
    "QUEUED",
    "INGESTING",
    "CLEANING_SILVER",
    "BUILDING_GOLD",
    "GENERATING_DASHBOARD",
    "COMPLETED",
    "FAILED",
]


class PipelineJobState(BaseModel):
    job_id: str
    dataset_id: str
    status: JobStatus = "QUEUED"
    current_step: str = "Queued"
    progress_pct: int = Field(default=0, ge=0, le=100)
    step_timings_ms: Dict[str, float] = Field(default_factory=dict)
    total_duration_ms: float = 0.0
    dashboard_id: Optional[str] = None
    error: Optional[str] = None
    created_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())
    updated_at: str = Field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


def _job_file(job_id: str) -> Path:
    return settings.jobs_dir / f"{job_id}.json"


def save_job_state(state: PipelineJobState) -> PipelineJobState:
    state.updated_at = datetime.now(timezone.utc).isoformat()
    _job_file(state.job_id).write_text(state.model_dump_json(indent=2), encoding="utf-8")
    return state


def load_job_state(job_id: str) -> Optional[PipelineJobState]:
    path = _job_file(job_id)
    if not path.exists():
        return None
    return PipelineJobState.model_validate_json(path.read_text(encoding="utf-8"))


def _format_kpi_value(val: Optional[float], fmt: str) -> str:
    if val is None:
        return "0"
    if fmt == "percent":
        return f"{val:,.2f}%"
    if fmt == "currency":
        if abs(val) >= 1_000_000:
            return f"${val / 1_000_000:,.2f}M"
        if abs(val) >= 1_000:
            return f"${val / 1_000:,.1f}K"
        return f"${val:,.2f}"
    if abs(val) >= 1_000_000:
        return f"{val / 1_000_000:,.2f}M"
    if float(val).is_integer():
        return f"{int(val):,}"
    return f"{val:,.2f}"


def hydrate_dashboard_with_duckdb(blueprint: AutoDashboardBlueprint) -> AutoDashboardBlueprint:
    """Execute every KPI and chart query against Gold Parquet via DuckDB."""
    gold_path = medallion_parquet_path(blueprint.dataset_id, "gold", "fact")
    hydrated = blueprint.model_copy(deep=True)

    for kpi in hydrated.kpis:
        res = query_engine.execute_safe_aggregation(
            SafeAggregationRequest(
                dataset_id=blueprint.dataset_id,
                dimension=None,
                metric=kpi.column,
                aggregation=kpi.aggregation,
                limit=1,
            ),
            gold_path,
        )
        raw_val = res["rows"][0]["metric_value"] if res["rows"] else 0.0
        num_val = float(raw_val) if raw_val is not None else 0.0
        kpi.value = round(num_val, 4)
        kpi.formatted_value = _format_kpi_value(num_val, kpi.format)

    for chart in hydrated.charts:
        res = query_engine.execute_safe_aggregation(
            SafeAggregationRequest(
                dataset_id=blueprint.dataset_id,
                dimension=chart.dimension,
                metric=chart.metric,
                aggregation=chart.aggregation,
                limit=chart.limit,
                sort_desc=chart.sort_desc,
            ),
            gold_path,
        )
        chart.rows = res["rows"]
        chart.query_time_ms = res["execution_time_ms"]
        chart.cache_hit = res.get("cache_hit", False)

    return hydrated


def _run_async(coro: Any) -> Any:
    try:
        asyncio.get_running_loop()
        # Running inside an active event loop; execute in a dedicated thread
        from concurrent.futures import ThreadPoolExecutor

        with ThreadPoolExecutor(max_workers=1) as pool:
            return pool.submit(asyncio.run, coro).result()
    except RuntimeError:
        return asyncio.run(coro)


def run_auto_dashboard_pipeline(
    dataset_id: str,
    job_id: Optional[str] = None,
    source_df: Optional[pl.DataFrame] = None,
) -> Dict[str, Any]:
    """
    Execute the complete Zero-Config Medallion Auto-Dashboard pipeline:
      1. INGESTING (Bronze)
      2. CLEANING_SILVER (Silver + Pydantic Data Quality Report)
      3. BUILDING_GOLD (Gold Parquet + Pre-aggregations)
      4. GENERATING_DASHBOARD (Pydantic Structured AI Blueprint + DuckDB Hydration)
    """
    jid = job_id or str(uuid.uuid4())
    state = load_job_state(jid) or PipelineJobState(job_id=jid, dataset_id=dataset_id)
    pipeline_t0 = time.perf_counter()

    try:
        # Step 1: INGESTING (Bronze)
        t_step = time.perf_counter()
        state.status = "INGESTING"
        state.current_step = "Ingesting raw data into Bronze layer"
        state.progress_pct = 15
        save_job_state(state)

        bronze_path = medallion_parquet_path(dataset_id, "bronze", "raw")
        if source_df is not None:
            save_bronze_parquet(source_df, dataset_id=dataset_id)
        elif not bronze_path.exists():
            raise FileNotFoundError(f"Bronze source data missing for '{dataset_id}'")
        state.step_timings_ms["INGESTING"] = round((time.perf_counter() - t_step) * 1000, 2)

        # Step 2: CLEANING_SILVER
        state.status = "CLEANING_SILVER"
        state.current_step = "Cleaning, typing & running Data Quality checks (Silver)"
        state.progress_pct = 40
        save_job_state(state)

        silver_res = run_silver_etl(dataset_id)
        state.step_timings_ms["CLEANING_SILVER"] = silver_res["duration_ms"]

        # Step 3: BUILDING_GOLD
        state.status = "BUILDING_GOLD"
        state.current_step = "Optimizing Gold Parquet & building pre-aggregations"
        state.progress_pct = 70
        save_job_state(state)

        gold_res = run_gold_etl(dataset_id)
        query_engine.cache.invalidate_dataset(dataset_id)
        state.step_timings_ms["BUILDING_GOLD"] = gold_res["duration_ms"]

        # Step 4: GENERATING_DASHBOARD
        t_step = time.perf_counter()
        state.status = "GENERATING_DASHBOARD"
        state.current_step = "Generating AI Dashboard Blueprint & hydrating via DuckDB"
        state.progress_pct = 90
        save_job_state(state)

        blueprint = _run_async(
            generate_auto_dashboard_blueprint(
                dataset_id=dataset_id,
                gold_schema=gold_res["gold_schema"],
                quality_report=silver_res["quality_report"],
            )
        )
        hydrated = hydrate_dashboard_with_duckdb(blueprint)
        state.step_timings_ms["GENERATING_DASHBOARD"] = round((time.perf_counter() - t_step) * 1000, 2)

        meta_dir = medallion_dir(dataset_id, "metadata")
        (meta_dir / "dashboard.json").write_text(hydrated.model_dump_json(indent=2), encoding="utf-8")

        state.total_duration_ms = round((time.perf_counter() - pipeline_t0) * 1000, 2)
        state.status = "COMPLETED"
        state.current_step = "Dashboard ready"
        state.progress_pct = 100
        state.dashboard_id = dataset_id
        save_job_state(state)

        (meta_dir / "pipeline_metrics.json").write_text(state.model_dump_json(indent=2), encoding="utf-8")

        return {
            "job_id": jid,
            "dataset_id": dataset_id,
            "dashboard_id": dataset_id,
            "status": "COMPLETED",
            "step_timings_ms": state.step_timings_ms,
            "total_duration_ms": state.total_duration_ms,
            "dashboard": hydrated.model_dump(),
        }

    except Exception as exc:
        state.status = "FAILED"
        state.current_step = "Pipeline failed"
        state.error = str(exc)
        state.total_duration_ms = round((time.perf_counter() - pipeline_t0) * 1000, 2)
        save_job_state(state)
        raise


def get_dashboard_payload(dataset_id: str) -> Optional[Dict[str, Any]]:
    meta_dir = settings.datasets_dir / dataset_id / "metadata"
    dash_path = meta_dir / "dashboard.json"
    if not dash_path.exists():
        return None
    blueprint = AutoDashboardBlueprint.model_validate_json(dash_path.read_text(encoding="utf-8"))
    # Re-hydrate live from DuckDB (fast via cache)
    hydrated = hydrate_dashboard_with_duckdb(blueprint)

    quality_report = load_quality_report(meta_dir / "quality_report.json")
    gold_schema_path = meta_dir / "gold_schema.json"
    gold_schema = json.loads(gold_schema_path.read_text(encoding="utf-8")) if gold_schema_path.exists() else {}
    metrics_path = meta_dir / "pipeline_metrics.json"
    pipeline_metrics = json.loads(metrics_path.read_text(encoding="utf-8")) if metrics_path.exists() else {}

    return {
        "dashboard": hydrated.model_dump(),
        "quality_report": quality_report,
        "gold_schema": gold_schema,
        "pipeline_metrics": pipeline_metrics,
    }


def list_dashboards() -> List[Dict[str, Any]]:
    items: List[Dict[str, Any]] = []
    if not settings.datasets_dir.exists():
        return items
    for ds_dir in settings.datasets_dir.iterdir():
        if not ds_dir.is_dir():
            continue
        dash_path = ds_dir / "metadata" / "dashboard.json"
        if not dash_path.exists():
            continue
        try:
            data = json.loads(dash_path.read_text(encoding="utf-8"))
            items.append({
                "dataset_id": ds_dir.name,
                "title": data.get("title", ds_dir.name),
                "subtitle": data.get("subtitle", ""),
                "domain": data.get("domain", "Analytics"),
                "kpi_count": len(data.get("kpis", [])),
                "chart_count": len(data.get("charts", [])),
                "created_at": data.get("created_at", ""),
            })
        except Exception:
            continue
    items.sort(key=lambda x: x.get("created_at", ""), reverse=True)
    return items
