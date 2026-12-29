from __future__ import annotations

import base64
import hashlib
import html
import json
import secrets
import urllib.parse
from datetime import timedelta
from typing import Any, Dict, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.core.security import (
    create_access_token,
    decode_access_token,
    encrypt_secret,
    mask_secret,
)
from app.models import AIBrainConfig, AIUsageLog, User
from app.services.ai_brain import ai_brain

router = APIRouter(prefix="/ai-brain", tags=["AI Brain Settings"])


class AIBrainConfigUpdate(BaseModel):
    client_id: Optional[int] = None
    provider: str = "openai"
    text_model: str = "gpt-4o-mini"
    image_model: str = "dall-e-3"
    api_key: Optional[str] = None
    custom_base_url: Optional[str] = None
    temperature: float = 0.7
    max_tokens: int = 1200
    system_prompt: Optional[str] = None
    business_knowledge: Optional[str] = None
    prompt_templates: Dict[str, Any] = {}


class AIVerifyConnectRequest(BaseModel):
    client_id: Optional[int] = None
    provider: str = "openai"  # openai, openrouter, gemini, anthropic, custom_openai_compatible
    api_key: str
    text_model: Optional[str] = None
    custom_base_url: Optional[str] = None


PROVIDER_DEFAULTS: Dict[str, Dict[str, str]] = {
    "openai": {
        "base_url": "https://api.openai.com/v1",
        "text_model": "gpt-4o-mini",
        "image_model": "dall-e-3",
    },
    "openrouter": {
        "base_url": "https://openrouter.ai/api/v1",
        "text_model": "openai/gpt-4o-mini",
        "image_model": "dall-e-3",
    },
    "gemini": {
        "base_url": "https://generativelanguage.googleapis.com/v1beta/openai/",
        "text_model": "gemini-2.5-flash",
        "image_model": "dall-e-3",
    },
    "anthropic": {
        "base_url": "https://api.anthropic.com/v1/",
        "text_model": "claude-3-5-sonnet-latest",
        "image_model": "dall-e-3",
    },
}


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


@router.get("/oauth/authorize")
def start_ai_oauth_login(
    request: Request,
    provider: str = Query(default="openrouter"),
    client_id: Optional[int] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Starts 1-click official OAuth PKCE Login for AI Auto-Connect (OpenRouter supports native OAuth PKCE
    that gives instant access to OpenAI GPT-4o, Claude, Gemini, and more with zero manual key copying).
    """
    scoped_client_id = enforce_client_access(current_user, client_id)
    prov = provider.lower().strip()
    if prov != "openrouter":
        raise HTTPException(
            status_code=400,
            detail=f"Direct browser OAuth PKCE auto-connect is supported via OpenRouter (which unlocks OpenAI, Gemini & Claude). For {prov}, use the provider Login Portal + Verify & Connect.",
        )

    code_verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(code_verifier.encode("utf-8")).digest()
    code_challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")

    state_token = create_access_token(
        {
            "purpose": "ai_oauth_connect",
            "provider": prov,
            "client_id": scoped_client_id,
            "user_id": current_user.id,
            "code_verifier": code_verifier,
            "nonce": secrets.token_urlsafe(8),
        },
        expires_delta=timedelta(minutes=15),
    )

    base_url = str(request.base_url).rstrip("/")
    callback_url = f"{base_url}/api/v1/ai-brain/oauth/callback?state={urllib.parse.quote(state_token)}"
    authorize_url = (
        "https://openrouter.ai/auth?"
        + urllib.parse.urlencode(
            {
                "callback_url": callback_url,
                "code_challenge": code_challenge,
                "code_challenge_method": "S256",
            }
        )
    )
    return {"authorize_url": authorize_url, "provider": prov}


def _ai_oauth_html(success: bool, message: str, provider: str = "openrouter", model: str = "openai/gpt-4o-mini") -> HTMLResponse:
    payload = json.dumps({"type": "sma-ai-oauth-complete", "success": success, "message": message, "provider": provider, "model": model})
    safe_msg = html.escape(message)
    color = "#10b981" if success else "#f43f5e"
    title = "AI Connected Automatically!" if success else "AI Connection Failed"
    body = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>{title}</title>
<style>
  body {{ margin:0; font-family:system-ui,-apple-system,sans-serif; background:#020617; color:#f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; }}
  .card {{ max-width:440px; padding:28px; border-radius:14px; background:#0f172a; border:1px solid #1e293b; text-align:center; }}
  .dot {{ width:48px; height:48px; border-radius:99px; background:{color}; margin:0 auto 14px; display:flex; align-items:center; justify-content:center; font-size:24px; color:white; }}
  h2 {{ margin:0 0 8px; font-size:18px; }}
  p {{ margin:0 0 18px; font-size:13px; color:#94a3b8; line-height:1.5; }}
  button {{ background:#4f46e5; color:white; border:0; padding:10px 18px; border-radius:8px; cursor:pointer; font-weight:600; }}
</style></head>
<body>
  <div class="card">
    <div class="dot">{"✓" if success else "!"}</div>
    <h2>{title}</h2>
    <p>{safe_msg}</p>
    <button onclick="window.close()">Close Window</button>
  </div>
  <script>
    (function() {{
      var data = {payload};
      if (window.opener) {{
        try {{ window.opener.postMessage(data, "*"); }} catch (e) {{}}
        setTimeout(function() {{ window.close(); }}, {1200 if success else 4500});
      }}
    }})();
  </script>
</body></html>"""
    return HTMLResponse(content=body, status_code=200 if success else 400)


@router.get("/oauth/callback", response_class=HTMLResponse)
def ai_oauth_callback(
    code: Optional[str] = None,
    state: Optional[str] = None,
    db: Session = Depends(get_db),
):
    if not code or not state:
        return _ai_oauth_html(False, "Missing authorization code or state parameter.")
    state_data = decode_access_token(state)
    if not state_data or state_data.get("purpose") != "ai_oauth_connect":
        return _ai_oauth_html(False, "Invalid or expired AI OAuth session. Please try logging in again.")

    code_verifier = state_data.get("code_verifier")
    client_id = state_data.get("client_id")
    user_id = state_data.get("user_id")

    try:
        with httpx.Client(timeout=20.0) as client:
            resp = client.post(
                "https://openrouter.ai/api/v1/auth/keys",
                json={
                    "code": code,
                    "code_verifier": code_verifier,
                    "code_challenge_method": "S256",
                },
            )
            body = resp.json() if resp.content else {}
            api_key = body.get("key")
            if resp.status_code not in (200, 201) or not api_key:
                err = body.get("error", {}).get("message") if isinstance(body.get("error"), dict) else body.get("message")
                return _ai_oauth_html(False, err or f"OpenRouter key exchange failed (HTTP {resp.status_code}).")
    except httpx.HTTPError as exc:
        return _ai_oauth_html(False, f"Network error during AI login exchange: {exc}")

    # Save encrypted key in AIBrainConfig (also update global if client_id is None)
    cfg = (
        db.query(AIBrainConfig).filter(AIBrainConfig.client_id == client_id).first()
        if client_id is not None
        else db.query(AIBrainConfig).filter(AIBrainConfig.client_id.is_(None)).first()
    )
    if not cfg:
        cfg = AIBrainConfig(client_id=client_id)
        db.add(cfg)

    cfg.provider = "openrouter"
    cfg.text_model = "openai/gpt-4o-mini"
    cfg.image_model = "dall-e-3"
    cfg.custom_base_url = "https://openrouter.ai/api/v1"
    cfg.encrypted_api_key = encrypt_secret(api_key)
    db.commit()

    user = db.query(User).filter(User.id == user_id).first() if user_id else None
    log_audit(db, user, "ai_oauth_auto_connect", "ai_brain_config", client_id or "global", client_id=client_id, details={"provider": "openrouter"})
    db.commit()

    return _ai_oauth_html(
        True,
        "AI Brain automatically connected via OpenRouter OAuth! You can now generate posts, captions, scripts, and AI replies immediately.",
        provider="openrouter",
        model="openai/gpt-4o-mini",
    )


@router.post("/verify-connect")
def verify_and_connect_ai_provider(
    payload: AIVerifyConnectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Live-verifies an AI provider API key from the AI Login Portal and auto-connects the AI Brain."""
    scoped_client_id = enforce_client_access(current_user, payload.client_id)
    prov = payload.provider.lower().strip()
    key = payload.api_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="API key cannot be empty.")

    defaults = PROVIDER_DEFAULTS.get(prov, PROVIDER_DEFAULTS["openai"])
    base_url = (payload.custom_base_url or defaults["base_url"]).rstrip("/")
    text_model = payload.text_model or defaults["text_model"]

    # Live-verify against provider's /models endpoint & auto-pick latest live Gemini model if available
    try:
        with httpx.Client(timeout=15.0) as client:
            headers = {"Authorization": f"Bearer {key}"}
            if prov == "anthropic":
                headers = {"x-api-key": key, "anthropic-version": "2023-06-01"}
            r = client.get(f"{base_url}/models", headers=headers)
            if r.status_code not in (200, 201):
                detail = f"{prov.upper()} rejected the API key (HTTP {r.status_code}). Please check your key and try again."
                try:
                    j = r.json()
                    if isinstance(j.get("error"), dict) and j["error"].get("message"):
                        detail = j["error"]["message"]
                except Exception:
                    pass
                raise HTTPException(status_code=400, detail=detail)

            if prov == "gemini" and not payload.text_model:
                try:
                    models_data = r.json().get("data", [])
                    ids = [str(m.get("id", "")).replace("models/", "") for m in models_data if isinstance(m, dict)]
                    preferred = [
                        m for m in ids
                        if "flash" in m and "gemini" in m and "2.0" not in m and "1.5" not in m and "image" not in m and "tts" not in m
                    ]
                    if preferred:
                        preferred.sort(reverse=True)
                        text_model = preferred[0]
                    elif "gemini-2.5-flash" in ids:
                        text_model = "gemini-2.5-flash"
                except Exception:
                    pass
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not reach {prov} API: {exc}")

    cfg = (
        db.query(AIBrainConfig).filter(AIBrainConfig.client_id == scoped_client_id).first()
        if scoped_client_id is not None
        else db.query(AIBrainConfig).filter(AIBrainConfig.client_id.is_(None)).first()
    )
    if not cfg:
        cfg = AIBrainConfig(client_id=scoped_client_id)
        db.add(cfg)

    cfg.provider = prov
    cfg.text_model = text_model
    cfg.image_model = defaults["image_model"]
    cfg.custom_base_url = None if prov == "openai" and not payload.custom_base_url else base_url
    cfg.encrypted_api_key = encrypt_secret(key)
    db.commit()

    log_audit(db, current_user, "ai_verify_connect", "ai_brain_config", scoped_client_id or "global", client_id=scoped_client_id, details={"provider": prov})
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
