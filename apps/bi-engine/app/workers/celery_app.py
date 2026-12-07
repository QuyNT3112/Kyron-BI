from celery import Celery
from app.config import settings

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
)


@celery_app.task(name="kyron.refresh_dataset")
def refresh_dataset_task(dataset_id: str):
    return {"dataset_id": dataset_id, "status": "refreshed"}
