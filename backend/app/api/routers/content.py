from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.models import ContentItem, User
from app.services.ai_brain import ai_brain

router = APIRouter(prefix="/content", tags=["AI Content Generator & Library"])


class GenerateContentRequest(BaseModel):
    client_id: int
    platform: str = "facebook"
    content_type: str = "post"  # post, caption, hashtags, description, idea, promotional, educational, product_description, video_script, video_concept
    topic: str
    category: Optional[str] = "Marketing"
    language: str = "English"
    tone: str = "Professional"
    target_audience: Optional[str] = "General Audience"
    save_to_library: bool = True


class GenerateImageRequest(BaseModel):
    client_id: int
    platform: str = "instagram"
    prompt: str
    style: str = "Modern promotional graphic"
    size: str = "1024x1024"
    save_to_library: bool = True


class ContentCreate(BaseModel):
    client_id: int
    title: str
    content_type: str = "post"
    platform: str = "facebook"
    category: Optional[str] = None
    language: str = "English"
    tone: str = "Professional"
    target_audience: Optional[str] = None
    body: str
    hashtags: List[str] = []
    media_urls: List[str] = []
    video_script: Optional[str] = None
    status: str = "draft"


class ContentUpdate(BaseModel):
    title: Optional[str] = None
    platform: Optional[str] = None
    category: Optional[str] = None
    language: Optional[str] = None
    tone: Optional[str] = None
    target_audience: Optional[str] = None
    body: Optional[str] = None
    hashtags: Optional[List[str]] = None
    media_urls: Optional[List[str]] = None
    video_script: Optional[str] = None
    status: Optional[str] = None


def _serialize(item: ContentItem):
    return {
        "id": item.id,
        "client_id": item.client_id,
        "title": item.title,
        "content_type": item.content_type,
        "platform": item.platform,
        "category": item.category,
        "language": item.language,
        "tone": item.tone,
        "target_audience": item.target_audience,
        "body": item.body,
        "hashtags": item.hashtags or [],
        "media_urls": item.media_urls or [],
        "video_script": item.video_script,
        "ai_provider": item.ai_provider,
        "ai_model": item.ai_model,
        "status": item.status,
        "created_at": item.created_at.isoformat(),
        "updated_at": item.updated_at.isoformat(),
    }


@router.post("/generate")
def generate_ai_content(
    payload: GenerateContentRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    prompt = (
        f"Generate a {payload.content_type} for {payload.platform}.\n"
        f"Topic: {payload.topic}\n"
        f"Category: {payload.category}\n"
        f"Language: {payload.language}\n"
        f"Tone: {payload.tone}\n"
        f"Target Audience: {payload.target_audience}\n\n"
        "Return strict JSON with keys: "
        '{"title": "...", "body": "...", "hashtags": ["#tag1", "#tag2"], "video_script": "optional script if video content else null"}'
    )
    res = ai_brain.chat_completion(
        db,
        task_type=f"content_{payload.content_type}",
        user_prompt=prompt,
        client_id=payload.client_id,
        json_mode=True,
    )
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)

    data = res.structured or {}
    title = data.get("title") or f"{payload.platform.title()} {payload.content_type}: {payload.topic[:60]}"
    body = data.get("body") or res.content
    hashtags = data.get("hashtags") if isinstance(data.get("hashtags"), list) else []
    video_script = data.get("video_script")

    saved_item = None
    if payload.save_to_library:
        item = ContentItem(
            client_id=payload.client_id,
            title=title,
            content_type=payload.content_type,
            platform=payload.platform,
            category=payload.category,
            language=payload.language,
            tone=payload.tone,
            target_audience=payload.target_audience,
            body=body,
            hashtags=hashtags,
            video_script=video_script,
            prompt_used=payload.topic,
            ai_provider=res.provider,
            ai_model=res.model,
            status="draft",
            created_by=current_user.id,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        log_audit(db, current_user, "generate_ai_content", "content_item", item.id, client_id=item.client_id)
        db.commit()
        saved_item = _serialize(item)

    return {
        "generated": {
            "title": title,
            "body": body,
            "hashtags": hashtags,
            "video_script": video_script,
            "provider": res.provider,
            "model": res.model,
            "total_tokens": res.total_tokens,
        },
        "item": saved_item,
    }


@router.post("/generate-image")
def generate_ai_image(
    payload: GenerateImageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    full_prompt = f"{payload.style} for {payload.platform}: {payload.prompt}"
    res = ai_brain.generate_image(db, prompt=full_prompt, size=payload.size, client_id=payload.client_id)
    if not res.success:
        raise HTTPException(status_code=503, detail=res.error)

    image_url = res.structured.get("image_url", res.content)
    saved_item = None
    if payload.save_to_library:
        item = ContentItem(
            client_id=payload.client_id,
            title=f"AI Graphic ({payload.platform.title()}): {payload.prompt[:60]}",
            content_type="image",
            platform=payload.platform,
            body=res.structured.get("revised_prompt", payload.prompt),
            media_urls=[image_url] if image_url else [],
            prompt_used=full_prompt,
            ai_provider=res.provider,
            ai_model=res.model,
            status="draft",
            created_by=current_user.id,
        )
        db.add(item)
        db.commit()
        db.refresh(item)
        saved_item = _serialize(item)

    return {"image_url": image_url, "provider": res.provider, "model": res.model, "item": saved_item}


@router.get("")
def list_content(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    status_filter: Optional[str] = Query(default=None),
    content_type: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(ContentItem)
    if scoped_client_id is not None:
        q = q.filter(ContentItem.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(ContentItem.platform == platform)
    if status_filter and status_filter != "all":
        q = q.filter(ContentItem.status == status_filter)
    if content_type and content_type != "all":
        q = q.filter(ContentItem.content_type == content_type)
    return [_serialize(i) for i in q.order_by(ContentItem.created_at.desc()).all()]


@router.post("", status_code=201)
def create_content(
    payload: ContentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    item = ContentItem(**payload.model_dump(), created_by=current_user.id)
    db.add(item)
    db.commit()
    db.refresh(item)
    log_audit(db, current_user, "create_content", "content_item", item.id, client_id=item.client_id)
    db.commit()
    return _serialize(item)


@router.patch("/{item_id}")
def update_content(
    item_id: int,
    payload: ContentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = db.query(ContentItem).filter(ContentItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Content item not found.")
    enforce_client_access(current_user, item.client_id)
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(item, k, v)
    log_audit(db, current_user, "update_content", "content_item", item.id, client_id=item.client_id)
    db.commit()
    db.refresh(item)
    return _serialize(item)


@router.post("/{item_id}/approve")
def approve_content(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = db.query(ContentItem).filter(ContentItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Content item not found.")
    enforce_client_access(current_user, item.client_id)
    item.status = "approved"
    log_audit(db, current_user, "approve_content", "content_item", item.id, client_id=item.client_id)
    db.commit()
    db.refresh(item)
    return _serialize(item)


@router.post("/{item_id}/reject")
def reject_content(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = db.query(ContentItem).filter(ContentItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Content item not found.")
    enforce_client_access(current_user, item.client_id)
    item.status = "rejected"
    log_audit(db, current_user, "reject_content", "content_item", item.id, client_id=item.client_id)
    db.commit()
    db.refresh(item)
    return _serialize(item)


@router.delete("/{item_id}")
def delete_content(
    item_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    item = db.query(ContentItem).filter(ContentItem.id == item_id).first()
    if not item:
        raise HTTPException(status_code=404, detail="Content item not found.")
    enforce_client_access(current_user, item.client_id)
    cid = item.client_id
    db.delete(item)
    log_audit(db, current_user, "delete_content", "content_item", item_id, client_id=cid)
    db.commit()
    return {"deleted": True, "id": item_id}
