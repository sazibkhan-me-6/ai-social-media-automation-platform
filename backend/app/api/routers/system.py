from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Dict

from fastapi import APIRouter, Depends
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, log_audit, require_roles
from app.core.config import settings
from app.core.database import get_db
from app.models import AuditLog, Client, Lead, ScheduledPost, SocialAccount, SystemSetting, User

router = APIRouter(prefix="/system", tags=["System Settings & Audit Logs"])


class SettingUpdate(BaseModel):
    value: Dict[str, Any]


@router.get("/settings")
def get_system_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = db.query(SystemSetting).all()
    data = {r.key: r.value for r in rows}
    data.setdefault("general", {"platform_name": settings.APP_NAME, "default_timezone": "UTC", "default_theme": "dark"})
    data.setdefault("security", {"enforce_token_encryption": True, "audit_logging_enabled": True, "session_timeout_minutes": settings.ACCESS_TOKEN_EXPIRE_MINUTES})
    data.setdefault("backup", {"auto_backup_schedule": "daily", "retention_days": 30})
    return {
        "settings": data,
        "runtime": {
            "app_env": settings.APP_ENV,
            "database_driver": "postgresql" if "postgres" in settings.DATABASE_URL else "sqlite",
            "local_scheduler_enabled": settings.ENABLE_LOCAL_SCHEDULER,
        },
    }


@router.put("/settings/{key}")
def update_system_setting(
    key: str,
    payload: SettingUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin")),
):
    row = db.query(SystemSetting).filter(SystemSetting.key == key).first()
    if not row:
        row = SystemSetting(key=key, value=payload.value)
        db.add(row)
    else:
        row.value = payload.value
    log_audit(db, current_user, "update_system_setting", "system_setting", key)
    db.commit()
    return {"key": key, "value": row.value}


@router.get("/audit-logs")
def list_audit_logs(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "agency_manager")),
):
    logs = db.query(AuditLog).order_by(AuditLog.created_at.desc()).limit(200).all()
    return [
        {
            "id": l.id,
            "user_email": l.user_email,
            "client_id": l.client_id,
            "action": l.action,
            "resource_type": l.resource_type,
            "resource_id": l.resource_id,
            "details": l.details,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]


@router.get("/backup/export")
def export_json_backup(
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin")),
):
    """Exports non-secret operational records as a JSON backup snapshot."""
    backup = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "clients_count": db.query(Client).count(),
        "social_accounts_count": db.query(SocialAccount).count(),
        "scheduled_posts_count": db.query(ScheduledPost).count(),
        "leads_count": db.query(Lead).count(),
        "clients": [{"id": c.id, "name": c.name, "industry": c.industry, "status": c.status} for c in db.query(Client).all()],
    }
    log_audit(db, current_user, "export_backup", "system", "json_snapshot")
    db.commit()
    return Response(
        content=json.dumps(backup, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": "attachment; filename=platform_backup.json"},
    )
