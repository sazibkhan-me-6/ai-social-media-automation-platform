from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import AutomationWorkflow, User, WorkflowExecution
from app.services.workflow_engine import execute_workflow

router = APIRouter(prefix="/workflows", tags=["Automation Workflows"])


class WorkflowCreate(BaseModel):
    client_id: Optional[int] = None
    name: str
    description: Optional[str] = None
    workflow_type: str = "custom"  # auto_publish, ai_reply, lead_collection, analytics_report, custom
    is_enabled: bool = True
    trigger_type: str = "schedule"
    trigger_config: Dict[str, Any] = {}
    conditions: List[Dict[str, Any]] = []
    actions: List[Dict[str, Any]] = []
    schedule_cron: Optional[str] = None
    max_retries: int = 3
    retry_delay_seconds: int = 60


class WorkflowUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    workflow_type: Optional[str] = None
    is_enabled: Optional[bool] = None
    trigger_type: Optional[str] = None
    trigger_config: Optional[Dict[str, Any]] = None
    conditions: Optional[List[Dict[str, Any]]] = None
    actions: Optional[List[Dict[str, Any]]] = None
    schedule_cron: Optional[str] = None
    max_retries: Optional[int] = None
    retry_delay_seconds: Optional[int] = None


def _serialize_wf(w: AutomationWorkflow):
    return {
        "id": w.id,
        "client_id": w.client_id,
        "name": w.name,
        "description": w.description,
        "workflow_type": w.workflow_type,
        "is_enabled": w.is_enabled,
        "trigger_type": w.trigger_type,
        "trigger_config": w.trigger_config or {},
        "conditions": w.conditions or [],
        "actions": w.actions or [],
        "schedule_cron": w.schedule_cron,
        "max_retries": w.max_retries,
        "retry_delay_seconds": w.retry_delay_seconds,
        "last_run_at": w.last_run_at.isoformat() if w.last_run_at else None,
        "last_status": w.last_status,
        "created_at": w.created_at.isoformat(),
    }


def _serialize_exec(e: WorkflowExecution):
    return {
        "id": e.id,
        "workflow_id": e.workflow_id,
        "client_id": e.client_id,
        "status": e.status,
        "triggered_by": e.triggered_by,
        "steps_log": e.steps_log or [],
        "error_message": e.error_message,
        "retry_attempt": e.retry_attempt,
        "started_at": e.started_at.isoformat(),
        "completed_at": e.completed_at.isoformat() if e.completed_at else None,
    }


@router.get("")
def list_workflows(
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(AutomationWorkflow)
    if scoped_client_id is not None:
        q = q.filter((AutomationWorkflow.client_id == scoped_client_id) | (AutomationWorkflow.client_id.is_(None)))
    return [_serialize_wf(w) for w in q.order_by(AutomationWorkflow.created_at.desc()).all()]


@router.post("", status_code=201)
def create_workflow(
    payload: WorkflowCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if payload.client_id is not None:
        enforce_client_access(current_user, payload.client_id)
    wf = AutomationWorkflow(**payload.model_dump())
    db.add(wf)
    db.commit()
    db.refresh(wf)
    log_audit(db, current_user, "create_workflow", "workflow", wf.id, client_id=wf.client_id)
    db.commit()
    return _serialize_wf(wf)


@router.patch("/{workflow_id}")
def update_workflow(
    workflow_id: int,
    payload: WorkflowUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    wf = db.query(AutomationWorkflow).filter(AutomationWorkflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.client_id is not None:
        enforce_client_access(current_user, wf.client_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(wf, k, v)
    log_audit(db, current_user, "update_workflow", "workflow", wf.id, client_id=wf.client_id)
    db.commit()
    db.refresh(wf)
    return _serialize_wf(wf)


@router.post("/{workflow_id}/run")
def run_workflow_now(
    workflow_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    wf = db.query(AutomationWorkflow).filter(AutomationWorkflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.client_id is not None:
        enforce_client_access(current_user, wf.client_id)
    ex = execute_workflow(db, wf, triggered_by=f"manual:{current_user.email}")
    log_audit(db, current_user, "run_workflow", "workflow", wf.id, client_id=wf.client_id, details={"status": ex.status})
    db.commit()
    return _serialize_exec(ex)


@router.get("/executions")
def list_workflow_executions(
    workflow_id: Optional[int] = Query(default=None),
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(WorkflowExecution)
    if workflow_id is not None:
        q = q.filter(WorkflowExecution.workflow_id == workflow_id)
    if scoped_client_id is not None:
        q = q.filter(WorkflowExecution.client_id == scoped_client_id)
    return [_serialize_exec(e) for e in q.order_by(WorkflowExecution.started_at.desc()).limit(100).all()]


@router.delete("/{workflow_id}")
def delete_workflow(
    workflow_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    wf = db.query(AutomationWorkflow).filter(AutomationWorkflow.id == workflow_id).first()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found.")
    if wf.client_id is not None:
        enforce_client_access(current_user, wf.client_id)
    db.delete(wf)
    db.commit()
    return {"deleted": True, "id": workflow_id}
