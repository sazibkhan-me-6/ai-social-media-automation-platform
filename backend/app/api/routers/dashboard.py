from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user
from app.core.database import get_db
from app.models import (
    AuditLog,
    AutomationWorkflow,
    Campaign,
    Client,
    Conversation,
    Lead,
    ScheduledPost,
    SocialAccount,
    SocialComment,
    User,
    WorkflowExecution,
)
from app.services.analytics_service import compute_analytics_summary
from app.services.social_adapters import PLATFORM_SPECS, is_platform_configured

router = APIRouter(prefix="/dashboard", tags=["Main Admin Dashboard"])


@router.get("/overview")
def get_dashboard_overview(
    client_id: Optional[int] = Query(default=None),
    days: int = Query(default=30, ge=1, le=365),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    since = datetime.now(timezone.utc) - timedelta(days=days)

    def scope(q, model):
        if scoped_client_id is not None and hasattr(model, "client_id"):
            return q.filter(model.client_id == scoped_client_id)
        return q

    accounts = scope(db.query(SocialAccount), SocialAccount).all()
    clients_count = 1 if scoped_client_id is not None else db.query(Client).filter(Client.status == "active").count()
    posts = scope(db.query(ScheduledPost).filter(ScheduledPost.created_at >= since), ScheduledPost).all()
    conversations = scope(db.query(Conversation), Conversation).all()
    comments_count = scope(db.query(SocialComment).filter(SocialComment.created_at >= since), SocialComment).count()
    leads = scope(db.query(Lead).filter(Lead.created_at >= since), Lead).all()
    campaigns = scope(db.query(Campaign), Campaign).all()
    workflows = scope(db.query(AutomationWorkflow), AutomationWorkflow).all()

    failed_executions = (
        scope(db.query(WorkflowExecution), WorkflowExecution)
        .filter(WorkflowExecution.status == "failed")
        .order_by(WorkflowExecution.started_at.desc())
        .limit(5)
        .all()
    )
    failed_posts = [p for p in posts if p.status == "failed"][:5]

    recent_audit = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc())
        .limit(12)
        .all()
    )

    analytics = compute_analytics_summary(db, client_id=scoped_client_id, days=days)

    api_statuses = [
        {
            "platform": key,
            "name": spec["name"],
            "configured": is_platform_configured(db, key),
            "connected_accounts": sum(1 for a in accounts if a.platform == key and a.status == "connected"),
            "total_accounts": sum(1 for a in accounts if a.platform == key),
        }
        for key, spec in PLATFORM_SPECS.items()
    ]

    lead_by_status = {}
    for l in leads:
        lead_by_status[l.status] = lead_by_status.get(l.status, 0) + 1

    return {
        "kpis": {
            "total_connected_accounts": sum(1 for a in accounts if a.status == "connected"),
            "total_accounts": len(accounts),
            "total_clients": clients_count,
            "published_posts": sum(1 for p in posts if p.status == "published"),
            "scheduled_posts": sum(1 for p in posts if p.status == "scheduled"),
            "pending_posts": sum(1 for p in posts if p.status in ("draft", "pending_approval")),
            "failed_posts": sum(1 for p in posts if p.status == "failed"),
            "total_messages": len(conversations),
            "unanswered_messages": sum(1 for c in conversations if c.status in ("open", "pending_approval")),
            "total_comments": comments_count,
            "total_leads": len(leads),
            "converted_leads": sum(1 for l in leads if l.status == "Converted"),
            "active_campaigns": sum(1 for c in campaigns if c.status == "active"),
            "active_workflows": sum(1 for w in workflows if w.is_enabled),
        },
        "performance": analytics["performance"],
        "metrics_notice": analytics["metrics_notice"],
        "platform_breakdown": analytics["platform_breakdown"],
        "trends": analytics["trends"],
        "lead_funnel": [{"status": k, "count": v} for k, v in lead_by_status.items()],
        "campaign_summary": [
            {
                "id": c.id,
                "name": c.name,
                "status": c.status,
                "objective": c.objective,
                "platforms": c.target_platforms,
                "budget": c.budget,
                "ad_account_connected": c.ad_account_connected,
            }
            for c in campaigns[:6]
        ],
        "api_statuses": api_statuses,
        "failed_alerts": [
            {
                "type": "workflow",
                "id": ex.id,
                "title": f"Workflow #{ex.workflow_id} failed",
                "detail": ex.error_message or "Execution failed",
                "timestamp": ex.started_at.isoformat(),
            }
            for ex in failed_executions
        ]
        + [
            {
                "type": "publishing",
                "id": p.id,
                "title": f"{p.platform.title()} post #{p.id} failed",
                "detail": p.error_message or "Publishing failed",
                "timestamp": p.updated_at.isoformat(),
            }
            for p in failed_posts
        ],
        "recent_activities": [
            {
                "id": a.id,
                "user_email": a.user_email,
                "action": a.action,
                "resource_type": a.resource_type,
                "resource_id": a.resource_id,
                "created_at": a.created_at.isoformat(),
            }
            for a in recent_audit
        ],
    }
