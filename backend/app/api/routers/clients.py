from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit, require_roles
from app.core.database import get_db
from app.models import Client, Lead, ScheduledPost, SocialAccount, User

router = APIRouter(prefix="/clients", tags=["Client Management"])


class ClientCreate(BaseModel):
    name: str
    company_name: Optional[str] = None
    industry: Optional[str] = None
    website: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    workspace_type: str = "client"
    timezone: str = "UTC"
    assigned_platforms: List[str] = []
    business_info: Optional[str] = None
    ai_instructions: Optional[str] = None
    brand_voice: Optional[str] = "Professional & Engaging"
    automation_settings: Dict[str, Any] = {}


class ClientUpdate(BaseModel):
    name: Optional[str] = None
    company_name: Optional[str] = None
    industry: Optional[str] = None
    website: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None
    workspace_type: Optional[str] = None
    status: Optional[str] = None
    timezone: Optional[str] = None
    assigned_platforms: Optional[List[str]] = None
    business_info: Optional[str] = None
    ai_instructions: Optional[str] = None
    brand_voice: Optional[str] = None
    automation_settings: Optional[Dict[str, Any]] = None


def _serialize_client(db: Session, c: Client) -> Dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "company_name": c.company_name,
        "industry": c.industry,
        "website": c.website,
        "contact_email": c.contact_email,
        "contact_phone": c.contact_phone,
        "workspace_type": c.workspace_type,
        "status": c.status,
        "timezone": c.timezone,
        "assigned_platforms": c.assigned_platforms or [],
        "business_info": c.business_info,
        "ai_instructions": c.ai_instructions,
        "brand_voice": c.brand_voice,
        "automation_settings": c.automation_settings or {},
        "stats": {
            "accounts": db.query(SocialAccount).filter(SocialAccount.client_id == c.id).count(),
            "posts": db.query(ScheduledPost).filter(ScheduledPost.client_id == c.id).count(),
            "leads": db.query(Lead).filter(Lead.client_id == c.id).count(),
        },
        "created_at": c.created_at.isoformat(),
    }


@router.get("")
def list_clients(
    status_filter: Optional[str] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    q = db.query(Client)
    if current_user.role not in ("super_admin", "agency_manager"):
        scoped_id = enforce_client_access(current_user, None)
        q = q.filter(Client.id == scoped_id)
    if status_filter:
        q = q.filter(Client.status == status_filter)
    clients = q.order_by(Client.created_at.desc()).all()
    return [_serialize_client(db, c) for c in clients]


@router.post("", status_code=201)
def create_client(
    payload: ClientCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "agency_manager")),
):
    client = Client(**payload.model_dump())
    db.add(client)
    db.commit()
    db.refresh(client)
    log_audit(db, current_user, "create_client", "client", client.id, client_id=client.id)
    db.commit()
    return _serialize_client(db, client)


@router.get("/{client_id}")
def get_client(
    client_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, client_id)
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=404, detail="Client not found.")
    return _serialize_client(db, client)


@router.patch("/{client_id}")
def update_client(
    client_id: int,
    payload: ClientUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "agency_manager")),
):
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=404, detail="Client not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(client, k, v)
    log_audit(db, current_user, "update_client", "client", client.id, client_id=client.id)
    db.commit()
    db.refresh(client)
    return _serialize_client(db, client)


@router.delete("/{client_id}")
def delete_client(
    client_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin")),
):
    client = db.query(Client).filter(Client.id == client_id).first()
    if not client:
        raise HTTPException(status_code=404, detail="Client not found.")
    db.delete(client)
    log_audit(db, current_user, "delete_client", "client", client_id)
    db.commit()
    return {"deleted": True, "id": client_id}
