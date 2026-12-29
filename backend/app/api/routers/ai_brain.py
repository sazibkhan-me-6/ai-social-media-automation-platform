from __future__ import annotations

from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.core.security import decrypt_secret, encrypt_secret, mask_secret
from app.models import AIBrainConfig, AIUsageLog, User
from app.services.ai_brain import ai_brain

router = APIRouter(prefix="/ai-brain", tags=["AI Brain Settings"])


class AIBrainConfigUpdate(BaseModel):
    client_id: Optional[int] = None
    provider: str = "openai"
    text_model: str = "gpt-4o-mini"
    image_model: str = "dall-e-3"
    api_key: Optional[str] = None  # Only updated if provided non-empty
    custom_base_url: Optional[str] = None
    temperature: float = 0.7
    max_tokens: int = 1200
    system_prompt: Optional[str] = None
    business_knowledge: Optional[str] = None
    prompt_templates: Dict[str, Any] = {}


@router.get("/config")
def get_ai_config(
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    resolved = ai_brain.resolve_config(db, scoped_client_id)
    cfg = (
        db.query(AIBrainConfig).filter(AIBrainConfig.client_id == scoped_client_id).first()
        if scoped_client_id is not None
        else db.query(AIBrainConfig).filter(AIBrainConfig.client_id.is_(None)).first()
    )
    masked_key = mask_secret(resolved["api_key"]) if resolved["api_key"] else ""
    return {
        "client_id": scoped_client_id,
        "provider": resolved["provider"],
        "text_model": resolved["text_model"],
        "image_model": resolved["image_model"],
        "custom_base_url": resolved["base_url"] or "",
        "temperature": resolved["temperature"],
        "max_tokens": resolved["max_tokens"],
        "system_prompt": resolved["system_prompt"],
        "business_knowledge": resolved["business_knowledge"],
        "prompt_templates": cfg.prompt_templates if cfg else {},
        "configured": resolved["configured"],
        "masked_api_key": masked_key,
    }


@router.put("/config")
def save_ai_config(
    payload: AIBrainConfigUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, payload.client_id)
    cfg = (
        db.query(AIBrainConfig).filter(AIBrainConfig.client_id == scoped_client_id).first()
        if scoped_client_id is not None
        else db.query(AIBrainConfig).filter(AIBrainConfig.client_id.is_(None)).first()
    )
    if not cfg:
        cfg = AIBrainConfig(client_id=scoped_client_id)
        db.add(cfg)

    cfg.provider = payload.provider
    cfg.text_model = payload.text_model
    cfg.image_model = payload.image_model
    if payload.api_key and payload.api_key.strip():
        cfg.encrypted_api_key = encrypt_secret(payload.api_key.strip())
    cfg.custom_base_url = payload.custom_base_url or None
    cfg.temperature = payload.temperature
    cfg.max_tokens = payload.max_tokens
    cfg.system_prompt = payload.system_prompt
    cfg.business_knowledge = payload.business_knowledge
    cfg.prompt_templates = payload.prompt_templates

    log_audit(db, current_user, "update_ai_brain_config", "ai_brain_config", scoped_client_id or "global", client_id=scoped_client_id)
    db.commit()
    return get_ai_config(client_id=scoped_client_id, db=db, current_user=current_user)


@router.get("/usage")
def list_ai_usage(
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(AIUsageLog)
    if scoped_client_id is not None:
        q = q.filter(AIUsageLog.client_id == scoped_client_id)
    logs = q.order_by(AIUsageLog.created_at.desc()).limit(100).all()
    total_tokens = sum(l.total_tokens for l in logs)
    return {
        "total_calls": len(logs),
        "total_tokens": total_tokens,
        "logs": [
            {
                "id": l.id,
                "client_id": l.client_id,
                "provider": l.provider,
                "model": l.model,
                "task_type": l.task_type,
                "prompt_tokens": l.prompt_tokens,
                "completion_tokens": l.completion_tokens,
                "total_tokens": l.total_tokens,
                "status": l.status,
                "error_message": l.error_message,
                "created_at": l.created_at.isoformat(),
            }
            for l in logs
        ],
    }
