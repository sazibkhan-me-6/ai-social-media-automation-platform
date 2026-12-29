from __future__ import annotations

from datetime import datetime
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import Campaign, ScheduledPost, User

router = APIRouter(prefix="/campaigns", tags=["Marketing Campaign Manager"])


class CampaignCreate(BaseModel):
    client_id: int
    name: str
    objective: str = "Brand Awareness"
    target_platforms: List[str] = []
    target_audience: Optional[str] = None
    status: str = "draft"
    budget: float = 0.0
    currency: str = "USD"
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    notes: Optional[str] = None


class CampaignUpdate(BaseModel):
    name: Optional[str] = None
    objective: Optional[str] = None
    target_platforms: Optional[List[str]] = None
    target_audience: Optional[str] = None
    status: Optional[str] = None
    budget: Optional[float] = None
    currency: Optional[str] = None
    start_date: Optional[datetime] = None
    end_date: Optional[datetime] = None
    notes: Optional[str] = None


def _serialize(db: Session, c: Campaign):
    post_count = db.query(ScheduledPost).filter(ScheduledPost.campaign_id == c.id).count()
    published_count = db.query(ScheduledPost).filter(ScheduledPost.campaign_id == c.id, ScheduledPost.status == "published").count()
    return {
        "id": c.id,
        "client_id": c.client_id,
        "name": c.name,
        "objective": c.objective,
        "target_platforms": c.target_platforms or [],
        "target_audience": c.target_audience,
        "status": c.status,
        "budget": c.budget,
        "currency": c.currency,
        "start_date": c.start_date.isoformat() if c.start_date else None,
        "end_date": c.end_date.isoformat() if c.end_date else None,
        "ad_account_connected": c.ad_account_connected,
        "ad_metrics": c.ad_metrics or {},
        "ad_metrics_status": "Connected" if c.ad_account_connected else "Ad account API not connected — impressions, clicks, conversions, and ad spend require official ad-account OAuth permissions.",
        "posts_total": post_count,
        "posts_published": published_count,
        "notes": c.notes,
        "created_at": c.created_at.isoformat(),
    }


@router.get("")
def list_campaigns(
    client_id: Optional[int] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(Campaign)
    if scoped_client_id is not None:
        q = q.filter(Campaign.client_id == scoped_client_id)
    if status_filter and status_filter != "all":
        q = q.filter(Campaign.status == status_filter)
    return [_serialize(db, c) for c in q.order_by(Campaign.created_at.desc()).all()]


@router.post("", status_code=201)
def create_campaign(
    payload: CampaignCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    campaign = Campaign(**payload.model_dump())
    db.add(campaign)
    db.commit()
    db.refresh(campaign)
    log_audit(db, current_user, "create_campaign", "campaign", campaign.id, client_id=campaign.client_id)
    db.commit()
    return _serialize(db, campaign)


@router.patch("/{campaign_id}")
def update_campaign(
    campaign_id: int,
    payload: CampaignUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    enforce_client_access(current_user, campaign.client_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(campaign, k, v)
    db.commit()
    db.refresh(campaign)
    return _serialize(db, campaign)


@router.delete("/{campaign_id}")
def delete_campaign(
    campaign_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    campaign = db.query(Campaign).filter(Campaign.id == campaign_id).first()
    if not campaign:
        raise HTTPException(status_code=404, detail="Campaign not found.")
    enforce_client_access(current_user, campaign.client_id)
    db.delete(campaign)
    db.commit()
    return {"deleted": True, "id": campaign_id}
