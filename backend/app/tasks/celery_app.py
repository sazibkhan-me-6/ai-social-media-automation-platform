from __future__ import annotations

from celery import Celery

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import AutomationWorkflow
from app.services.workflow_engine import execute_workflow

celery_app = Celery(
    "social_media_automation",
    broker=settings.CELERY_BROKER_URL,
    backend=settings.CELERY_RESULT_BACKEND,
)

celery_app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    beat_schedule={
        "process-due-scheduled-posts-every-minute": {
            "task": "app.tasks.celery_app.run_due_workflows_task",
            "schedule": 60.0,
        },
    },
)


@celery_app.task(name="app.tasks.celery_app.run_workflow_task")
def run_workflow_task(workflow_id: int, triggered_by: str = "celery"):
    db = SessionLocal()
    try:
        wf = db.query(AutomationWorkflow).filter(AutomationWorkflow.id == workflow_id).first()
        if not wf or not wf.is_enabled:
            return {"status": "skipped", "reason": "Workflow not found or disabled"}
        ex = execute_workflow(db, wf, triggered_by=triggered_by)
        return {"execution_id": ex.id, "status": ex.status, "error": ex.error_message}
    finally:
        db.close()


@celery_app.task(name="app.tasks.celery_app.run_due_workflows_task")
def run_due_workflows_task():
    db = SessionLocal()
    try:
        workflows = (
            db.query(AutomationWorkflow)
            .filter(
                AutomationWorkflow.is_enabled.is_(True),
                AutomationWorkflow.workflow_type == "auto_publish",
            )
            .all()
        )
        results = []
        for wf in workflows:
            ex = execute_workflow(db, wf, triggered_by="celery_beat")
            results.append({"workflow_id": wf.id, "execution_id": ex.id, "status": ex.status})
        return results
    finally:
        db.close()
