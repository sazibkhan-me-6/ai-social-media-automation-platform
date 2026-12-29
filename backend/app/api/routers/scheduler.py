from __future__ import annotations

from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import create_notification, enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import PublishingLog, ScheduledPost, SocialAccount, User
from app.services.social_adapters import publish_to_platform, validate_post_for_platform

router = APIRouter(prefix="/scheduler", tags=["Post Scheduler & Publishing History"])


class ScheduledPostCreate(BaseModel):
    client_id: int
    social_account_id: int
    content_item_id: Optional[int] = None
    campaign_id: Optional[int] = None
    post_format: str = "post"
    caption: str
    hashtags: List[str] = []
    media_urls: List[str] = []
    scheduled_at: datetime
    timezone: str = "UTC"
    status: str = "scheduled"  # draft, pending_approval, scheduled


class BulkScheduleRequest(BaseModel):
    posts: List[ScheduledPostCreate]


class ScheduledPostUpdate(BaseModel):
    caption: Optional[str] = None
    hashtags: Optional[List[str]] = None
    media_urls: Optional[List[str]] = None
    scheduled_at: Optional[datetime] = None
    timezone: Optional[str] = None
    status: Optional[str] = None
    post_format: Optional[str] = None


def _serialize_post(p: ScheduledPost):
    return {
        "id": p.id,
        "client_id": p.client_id,
        "social_account_id": p.social_account_id,
        "content_item_id": p.content_item_id,
        "campaign_id": p.campaign_id,
        "platform": p.platform,
        "post_format": p.post_format,
        "caption": p.caption,
        "hashtags": p.hashtags or [],
        "media_urls": p.media_urls or [],
        "scheduled_at": p.scheduled_at.isoformat(),
        "timezone": p.timezone,
        "status": p.status,
        "platform_post_id": p.platform_post_id,
        "platform_post_url": p.platform_post_url,
        "retry_count": p.retry_count,
        "max_retries": p.max_retries,
        "error_message": p.error_message,
        "published_at": p.published_at.isoformat() if p.published_at else None,
        "created_at": p.created_at.isoformat(),
    }


@router.get("/posts")
def list_scheduled_posts(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(ScheduledPost)
    if scoped_client_id is not None:
        q = q.filter(ScheduledPost.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(ScheduledPost.platform == platform)
    if status_filter and status_filter != "all":
        q = q.filter(ScheduledPost.status == status_filter)
    return [_serialize_post(p) for p in q.order_by(ScheduledPost.scheduled_at.desc()).all()]


@router.post("/posts", status_code=201)
def create_scheduled_post(
    payload: ScheduledPostCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    account = db.query(SocialAccount).filter(SocialAccount.id == payload.social_account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Target social account not found.")
    if account.client_id != payload.client_id:
        raise HTTPException(status_code=400, detail="Social account does not belong to the selected client.")

    validation_err = validate_post_for_platform(account.platform, payload.caption, payload.media_urls, payload.post_format)
    if validation_err and payload.status == "scheduled":
        raise HTTPException(status_code=400, detail=f"Platform validation failed: {validation_err}")

    post = ScheduledPost(
        client_id=payload.client_id,
        social_account_id=account.id,
        content_item_id=payload.content_item_id,
        campaign_id=payload.campaign_id,
        platform=account.platform,
        post_format=payload.post_format,
        caption=payload.caption,
        hashtags=payload.hashtags,
        media_urls=payload.media_urls,
        scheduled_at=payload.scheduled_at,
        timezone=payload.timezone,
        status=payload.status,
    )
    db.add(post)
    db.commit()
    db.refresh(post)
    log_audit(db, current_user, "schedule_post", "scheduled_post", post.id, client_id=post.client_id, details={"platform": post.platform})
    db.commit()
    return _serialize_post(post)


@router.post("/posts/bulk", status_code=201)
def bulk_schedule_posts(
    payload: BulkScheduleRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    created = []
    for item in payload.posts:
        enforce_client_access(current_user, item.client_id)
        account = db.query(SocialAccount).filter(SocialAccount.id == item.social_account_id).first()
        if not account:
            raise HTTPException(status_code=404, detail=f"Social account #{item.social_account_id} not found.")
        post = ScheduledPost(
            client_id=item.client_id,
            social_account_id=account.id,
            content_item_id=item.content_item_id,
            campaign_id=item.campaign_id,
            platform=account.platform,
            post_format=item.post_format,
            caption=item.caption,
            hashtags=item.hashtags,
            media_urls=item.media_urls,
            scheduled_at=item.scheduled_at,
            timezone=item.timezone,
            status=item.status,
        )
        db.add(post)
        db.flush()
        created.append(_serialize_post(post))
    db.commit()
    return {"created_count": len(created), "posts": created}


@router.patch("/posts/{post_id}")
def update_scheduled_post(
    post_id: int,
    payload: ScheduledPostUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    post = db.query(ScheduledPost).filter(ScheduledPost.id == post_id).first()
    if not post:
        raise HTTPException(status_code=404, detail="Scheduled post not found.")
    enforce_client_access(current_user, post.client_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(post, k, v)
    db.commit()
    db.refresh(post)
    return _serialize_post(post)


def _execute_publish(db: Session, post: ScheduledPost, user: User):
    account = db.query(SocialAccount).filter(SocialAccount.id == post.social_account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Linked social account not found.")

    full_caption = post.caption
    if post.hashtags:
        tags = " ".join(h if h.startswith("#") else f"#{h}" for h in post.hashtags)
        full_caption = f"{full_caption}\n\n{tags}"

    result = publish_to_platform(db, account, full_caption, post.media_urls or [], post.post_format)

    log_entry = PublishingLog(
        scheduled_post_id=post.id,
        client_id=post.client_id,
        platform=post.platform,
        status="published" if result.success else "failed",
        platform_post_id=result.external_id,
        response_payload=result.data,
        error_message=result.error_message,
    )
    db.add(log_entry)

    if result.success:
        post.status = "published"
        post.platform_post_id = result.external_id
        post.platform_post_url = result.external_url
        post.published_at = datetime.now(timezone.utc)
        post.error_message = None
        create_notification(
            db,
            title=f"Post Published ({post.platform.title()})",
            message=f"Post #{post.id} confirmed published by {post.platform.title()} API (ID: {result.external_id}).",
            severity="success",
            category="publishing",
            client_id=post.client_id,
        )
    else:
        post.status = "failed"
        post.retry_count += 1
        post.error_message = result.error_message
        create_notification(
            db,
            title=f"Publishing Failed ({post.platform.title()})",
            message=f"Post #{post.id} failed: {result.error_message}",
            severity="error",
            category="publishing",
            client_id=post.client_id,
        )

    log_audit(db, user, "publish_post", "scheduled_post", post.id, client_id=post.client_id, details={"success": result.success, "error": result.error_message})
    db.commit()
    db.refresh(post)
    return {"success": result.success, "error_code": result.error_code, "error_message": result.error_message, "post": _serialize_post(post)}


@router.post("/posts/{post_id}/publish-now")
def publish_post_now(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    post = db.query(ScheduledPost).filter(ScheduledPost.id == post_id).first()
    if not post:
        raise HTTPException(status_code=404, detail="Scheduled post not found.")
    enforce_client_access(current_user, post.client_id)
    return _execute_publish(db, post, current_user)


@router.post("/posts/{post_id}/retry")
def retry_failed_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    post = db.query(ScheduledPost).filter(ScheduledPost.id == post_id).first()
    if not post:
        raise HTTPException(status_code=404, detail="Scheduled post not found.")
    enforce_client_access(current_user, post.client_id)
    return _execute_publish(db, post, current_user)


@router.delete("/posts/{post_id}")
def delete_scheduled_post(
    post_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    post = db.query(ScheduledPost).filter(ScheduledPost.id == post_id).first()
    if not post:
        raise HTTPException(status_code=404, detail="Scheduled post not found.")
    enforce_client_access(current_user, post.client_id)
    db.delete(post)
    db.commit()
    return {"deleted": True, "id": post_id}


@router.get("/history")
def list_publishing_history(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(PublishingLog)
    if scoped_client_id is not None:
        q = q.filter(PublishingLog.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(PublishingLog.platform == platform)
    logs = q.order_by(PublishingLog.created_at.desc()).limit(200).all()
    return [
        {
            "id": l.id,
            "scheduled_post_id": l.scheduled_post_id,
            "client_id": l.client_id,
            "platform": l.platform,
            "status": l.status,
            "platform_post_id": l.platform_post_id,
            "error_message": l.error_message,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]
