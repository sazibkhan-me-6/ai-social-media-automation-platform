from __future__ import annotations

import csv
import io
from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import Lead, User
from app.services.ai_brain import ai_brain

router = APIRouter(prefix="/leads", tags=["Lead Generation & Lead Manager"])

VALID_LEAD_STATUSES = [
    "New",
    "Qualified",
    "Contacted",
    "Interested",
    "Follow-up",
    "Converted",
    "Not Interested",
]


class LeadCreate(BaseModel):
    client_id: int
    business_name: str
    contact_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    website: Optional[str] = None
    category: Optional[str] = None
    source_platform: str = "linkedin"
    source_url: Optional[str] = None
    buying_intent_signal: Optional[str] = None
    tags: List[str] = []
    notes: Optional[str] = None
    assigned_user_id: Optional[int] = None
    next_follow_up_at: Optional[datetime] = None


class LeadUpdate(BaseModel):
    business_name: Optional[str] = None
    contact_name: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    website: Optional[str] = None
    category: Optional[str] = None
    source_platform: Optional[str] = None
    buying_intent_signal: Optional[str] = None
    quality_score: Optional[int] = None
    status: Optional[str] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None
    assigned_user_id: Optional[int] = None
    next_follow_up_at: Optional[datetime] = None


class LeadStrategyRequest(BaseModel):
    client_id: int
    target_industry: str
    target_location: Optional[str] = "Global"
    source_platform: str = "linkedin"
    ideal_customer_profile: str


def _score_lead(l: LeadCreate) -> int:
    score = 35
    if l.email:
        score += 20
    if l.phone:
        score += 15
    if l.website:
        score += 10
    if l.buying_intent_signal:
        score += 20
    return min(score, 100)


def _serialize(l: Lead):
    return {
        "id": l.id,
        "client_id": l.client_id,
        "business_name": l.business_name,
        "contact_name": l.contact_name,
        "email": l.email,
        "phone": l.phone,
        "website": l.website,
        "category": l.category,
        "source_platform": l.source_platform,
        "source_url": l.source_url,
        "buying_intent_signal": l.buying_intent_signal,
        "quality_score": l.quality_score,
        "status": l.status,
        "tags": l.tags or [],
        "notes": l.notes,
        "assigned_user_id": l.assigned_user_id,
        "next_follow_up_at": l.next_follow_up_at.isoformat() if l.next_follow_up_at else None,
        "converted_at": l.converted_at.isoformat() if l.converted_at else None,
        "created_at": l.created_at.isoformat(),
    }


@router.get("")
def list_leads(
    client_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(Lead)
    if scoped_client_id is not None:
        q = q.filter(Lead.client_id == scoped_client_id)
    if status_filter and status_filter != "all":
        q = q.filter(Lead.status == status_filter)
    if platform and platform != "all":
        q = q.filter(Lead.source_platform == platform)
    if search:
        q = q.filter(Lead.business_name.ilike(f"%{search}%"))
    return [_serialize(l) for l in q.order_by(Lead.created_at.desc()).all()]


@router.post("", status_code=201)
def create_lead(
    payload: LeadCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    # Duplicate detection within the same client workspace
    dup_q = db.query(Lead).filter(
        Lead.client_id == payload.client_id,
        Lead.business_name.ilike(payload.business_name.strip()),
    )
    if payload.email:
        dup_q = db.query(Lead).filter(
            Lead.client_id == payload.client_id,
            (Lead.email == payload.email.strip()) | (Lead.business_name.ilike(payload.business_name.strip())),
        )
    if dup_q.first():
        raise HTTPException(status_code=409, detail="Duplicate lead detected for this client (matching business name or email).")

    lead = Lead(
        **payload.model_dump(),
        quality_score=_score_lead(payload),
        status="New",
    )
    db.add(lead)
    db.commit()
    db.refresh(lead)
    log_audit(db, current_user, "create_lead", "lead", lead.id, client_id=lead.client_id)
    db.commit()
    return _serialize(lead)


@router.patch("/{lead_id}")
def update_lead(
    lead_id: int,
    payload: LeadUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    enforce_client_access(current_user, lead.client_id)
    data = payload.model_dump(exclude_unset=True)
    if "status" in data:
        if data["status"] not in VALID_LEAD_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid lead status. Valid: {', '.join(VALID_LEAD_STATUSES)}")
        if data["status"] == "Converted" and not lead.converted_at:
            lead.converted_at = datetime.now(timezone.utc)
    for k, v in data.items():
        setattr(lead, k, v)
    log_audit(db, current_user, "update_lead", "lead", lead.id, client_id=lead.client_id)
    db.commit()
    db.refresh(lead)
    return _serialize(lead)


@router.post("/{lead_id}/ai-qualify")
def ai_qualify_lead(
    lead_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    enforce_client_access(current_user, lead.client_id)
    prompt = (
        f"Qualify this B2B/social lead:\n"
        f"Business: {lead.business_name}, Category: {lead.category}, Website: {lead.website}, "
        f"Source: {lead.source_platform}, Intent Signal: {lead.buying_intent_signal}, Notes: {lead.notes}\n"
        'Return strict JSON: {"quality_score": 0-100, "recommended_status": "Qualified|Contacted|Follow-up|Not Interested", "outreach_angle": "...", "tags": ["..."]}'
    )
    res = ai_brain.chat_completion(db, task_type="lead_qualification", user_prompt=prompt, client_id=lead.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)
    data = res.structured or {}
    if isinstance(data.get("quality_score"), int):
        lead.quality_score = max(0, min(100, data["quality_score"]))
    if data.get("recommended_status") in VALID_LEAD_STATUSES:
        lead.status = data["recommended_status"]
    if isinstance(data.get("tags"), list):
        lead.tags = list(set((lead.tags or []) + data["tags"]))
    if data.get("outreach_angle"):
        lead.notes = ((lead.notes or "") + f"\n[AI Outreach Angle]: {data['outreach_angle']}").strip()
    db.commit()
    db.refresh(lead)
    return {"qualification": data, "lead": _serialize(lead)}


@router.post("/ai-discovery-plan")
def generate_lead_discovery_plan(
    payload: LeadStrategyRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Generates a compliant, permitted-API lead generation & buying-intent search strategy (no unauthorized scraping)."""
    enforce_client_access(current_user, payload.client_id)
    prompt = (
        f"Create a compliant social media lead discovery plan for {payload.source_platform} (no unauthorized scraping).\n"
        f"Industry: {payload.target_industry}\nLocation: {payload.target_location}\nICP: {payload.ideal_customer_profile}\n"
        'Return strict JSON: {"search_queries": ["..."], "buying_intent_keywords": ["..."], "outreach_templates": ["..."], "qualification_criteria": ["..."]}'
    )
    res = ai_brain.chat_completion(db, task_type="lead_discovery_plan", user_prompt=prompt, client_id=payload.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)
    return {"plan": res.structured, "provider": res.provider, "model": res.model}


@router.get("/export/csv")
def export_leads_csv(
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(Lead)
    if scoped_client_id is not None:
        q = q.filter(Lead.client_id == scoped_client_id)
    leads = q.order_by(Lead.created_at.desc()).all()

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["ID", "Business Name", "Contact", "Email", "Phone", "Website", "Category", "Platform", "Score", "Status", "Tags", "Notes"])
    for l in leads:
        writer.writerow([l.id, l.business_name, l.contact_name or "", l.email or "", l.phone or "", l.website or "", l.category or "", l.source_platform, l.quality_score, l.status, ", ".join(l.tags or []), l.notes or ""])
    buf.seek(0)
    return StreamingResponse(
        iter([buf.getvalue()]),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=leads_export.csv"},
    )


@router.delete("/{lead_id}")
def delete_lead(
    lead_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    lead = db.query(Lead).filter(Lead.id == lead_id).first()
    if not lead:
        raise HTTPException(status_code=404, detail="Lead not found.")
    enforce_client_access(current_user, lead.client_id)
    db.delete(lead)
    db.commit()
    return {"deleted": True, "id": lead_id}
