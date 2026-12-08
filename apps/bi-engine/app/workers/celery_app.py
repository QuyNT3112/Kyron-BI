import threading
import uuid
from typing import Any, Dict

from celery import Celery

from app.config import settings
from app.services.auto_pipeline import (
    PipelineJobState,
    run_auto_dashboard_pipeline,
    save_job_state,
)

celery_app = Celery(
    "kyron_bi_worker",
    broker=settings.REDIS_URL if settings.REDIS_ENABLED else "memory://",
    backend=settings.REDIS_URL if settings.REDIS_ENABLED else "cache+memory://",
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_always_eager=not settings.REDIS_ENABLED,
    task_acks_late=True,
    worker_prefetch_multiplier=1,
)


@celery_app.task(
    name="kyron.run_auto_dashboard",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=60,
    retry_jitter=True,
    max_retries=3,
)
def run_auto_dashboard_task(self, dataset_id: str, job_id: str) -> Dict[str, Any]:
    """Celery task executing the Medallion Auto-Dashboard pipeline with exponential backoff."""
    return run_auto_dashboard_pipeline(dataset_id=dataset_id, job_id=job_id)


@celery_app.task(name="kyron.refresh_dataset")
def refresh_dataset_task(dataset_id: str) -> Dict[str, Any]:
    job_id = str(uuid.uuid4())
    save_job_state(PipelineJobState(job_id=job_id, dataset_id=dataset_id))
    return run_auto_dashboard_pipeline(dataset_id=dataset_id, job_id=job_id)


def dispatch_auto_dashboard_job(dataset_id: str, run_sync: bool = False) -> PipelineJobState:
    """
    Create a PipelineJobState and dispatch execution to Celery (or background thread
    in local non-Redis mode so API returns immediately for realtime job polling).
    """
    job_id = str(uuid.uuid4())
    state = save_job_state(
        PipelineJobState(
            job_id=job_id,
            dataset_id=dataset_id,
            status="QUEUED",
            current_step="Queued for Medallion pipeline",
            progress_pct=5,
        )
    )

    if run_sync:
        run_auto_dashboard_pipeline(dataset_id=dataset_id, job_id=job_id)
        return state

    if settings.REDIS_ENABLED:
        run_auto_dashboard_task.delay(dataset_id=dataset_id, job_id=job_id)
    else:
        t = threading.Thread(
            target=run_auto_dashboard_pipeline,
            kwargs={"dataset_id": dataset_id, "job_id": job_id},
            daemon=True,
        )
        t.start()

    return state
