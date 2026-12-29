from __future__ import annotations

from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import CompetitorProfile, ResearchReport, User
from app.services.ai_brain import ai_brain

router = APIRouter(prefix="/research", tags=["Competitor, Trend & Hashtag Research"])


class CompetitorCreate(BaseModel):
    client_id: int
    name: str
    platform: str
    handle_or_url: str
    industry: Optional[str] = None
    notes: Optional[str] = None


class ResearchQueryRequest(BaseModel):
    client_id: int
    research_type: str = "trend"  # trend, hashtag, industry, market, audience, content_ideas
    query: str
    platform: str = "all"


@router.get("/competitors")
def list_competitors(
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(CompetitorProfile)
    if scoped_client_id is not None:
        q = q.filter(CompetitorProfile.client_id == scoped_client_id)
    items = q.order_by(CompetitorProfile.created_at.desc()).all()
    return [
        {
            "id": c.id,
            "client_id": c.client_id,
            "name": c.name,
            "platform": c.platform,
            "handle_or_url": c.handle_or_url,
            "industry": c.industry,
            "notes": c.notes,
            "latest_analysis": c.latest_analysis or {},
            "last_analyzed_at": c.last_analyzed_at.isoformat() if c.last_analyzed_at else None,
            "created_at": c.created_at.isoformat(),
        }
        for c in items
    ]


@router.post("/competitors", status_code=201)
def create_competitor(
    payload: CompetitorCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    comp = CompetitorProfile(**payload.model_dump())
    db.add(comp)
    db.commit()
    db.refresh(comp)
    log_audit(db, current_user, "add_competitor", "competitor", comp.id, client_id=comp.client_id)
    db.commit()
    return {
        "id": comp.id,
        "client_id": comp.client_id,
        "name": comp.name,
        "platform": comp.platform,
        "handle_or_url": comp.handle_or_url,
        "industry": comp.industry,
        "notes": comp.notes,
        "latest_analysis": comp.latest_analysis or {},
        "last_analyzed_at": None,
        "created_at": comp.created_at.isoformat(),
    }


@router.post("/competitors/{comp_id}/analyze")
def analyze_competitor(
    comp_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    comp = db.query(CompetitorProfile).filter(CompetitorProfile.id == comp_id).first()
    if not comp:
        raise HTTPException(status_code=404, detail="Competitor not found.")
    enforce_client_access(current_user, comp.client_id)

    prompt = (
        f"Analyze competitor '{comp.name}' ({comp.handle_or_url}) on {comp.platform} in industry '{comp.industry or 'General'}'.\n"
        f"Provided context/notes: {comp.notes or 'None'}\n"
        "Respect platform privacy; base analysis on provided info and strategic positioning.\n"
        'Return strict JSON: {"positioning": "...", "content_pillars": ["..."], "strengths": ["..."], "gaps_and_opportunities": ["..."], "recommended_content_ideas": ["..."]}'
    )
    res = ai_brain.chat_completion(db, task_type="competitor_analysis", user_prompt=prompt, client_id=comp.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)

    comp.latest_analysis = res.structured
    comp.last_analyzed_at = datetime.now(timezone.utc)
    db.commit()
    return {"id": comp.id, "analysis": comp.latest_analysis, "last_analyzed_at": comp.last_analyzed_at.isoformat()}


@router.delete("/competitors/{comp_id}")
def delete_competitor(
    comp_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    comp = db.query(CompetitorProfile).filter(CompetitorProfile.id == comp_id).first()
    if not comp:
        raise HTTPException(status_code=404, detail="Competitor not found.")
    enforce_client_access(current_user, comp.client_id)
    db.delete(comp)
    db.commit()
    return {"deleted": True, "id": comp_id}


@router.get("/reports")
def list_research_reports(
    client_id: Optional[int] = Query(default=None),
    research_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(ResearchReport)
    if scoped_client_id is not None:
        q = q.filter(ResearchReport.client_id == scoped_client_id)
    if research_type and research_type != "all":
        q = q.filter(ResearchReport.research_type == research_type)
    reports = q.order_by(ResearchReport.created_at.desc()).all()
    return [
        {
            "id": r.id,
            "client_id": r.client_id,
            "research_type": r.research_type,
            "query": r.query,
            "platform": r.platform,
            "summary": r.summary,
            "findings": r.findings or {},
            "recommendations": r.recommendations or [],
            "created_at": r.created_at.isoformat(),
        }
        for r in reports
    ]


@router.post("/run")
def run_ai_research(
    payload: ResearchQueryRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    prompt = (
        f"Conduct {payload.research_type} research for topic/niche '{payload.query}' on platform '{payload.platform}'.\n"
        'Return strict JSON: {"summary": "...", "trending_topics": ["..."], "hashtags": ["#..."], "audience_insights": ["..."], "content_ideas": ["..."], "recommendations": ["..."]}'
    )
    res = ai_brain.chat_completion(db, task_type=f"research_{payload.research_type}", user_prompt=prompt, client_id=payload.client_id, json_mode=True)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)
    data = res.structured or {}
    report = ResearchReport(
        client_id=payload.client_id,
        research_type=payload.research_type,
        query=payload.query,
        platform=payload.platform,
        summary=data.get("summary", res.content[:400]),
        findings=data,
        recommendations=data.get("recommendations", []) if isinstance(data.get("recommendations"), list) else [],
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    return {
        "id": report.id,
        "client_id": report.client_id,
        "research_type": report.research_type,
        "query": report.query,
        "platform": report.platform,
        "summary": report.summary,
        "findings": report.findings,
        "recommendations": report.recommendations,
        "created_at": report.created_at.isoformat(),
    }
