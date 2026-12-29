from __future__ import annotations

import secrets
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.core.security import encrypt_secret
from app.models import Client, SocialAccount, User
from app.services.social_adapters import (
    PLATFORM_SPECS,
    SUPPORTED_PLATFORMS,
    build_oauth_authorize_url,
    is_platform_configured,
)

router = APIRouter(prefix="/social-accounts", tags=["Social Account Manager"])


class SocialAccountCreate(BaseModel):
    client_id: int
    platform: str
    account_name: str
    account_handle: Optional[str] = None
    platform_account_id: Optional[str] = None
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_expires_at: Optional[datetime] = None
    permissions: List[str] = []
    automation_settings: Dict[str, Any] = {}
    metadata_json: Dict[str, Any] = {}


class SocialAccountUpdate(BaseModel):
    account_name: Optional[str] = None
    account_handle: Optional[str] = None
    platform_account_id: Optional[str] = None
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_expires_at: Optional[datetime] = None
    permissions: Optional[List[str]] = None
    automation_settings: Optional[Dict[str, Any]] = None
    metadata_json: Optional[Dict[str, Any]] = None


def _serialize_account(a: SocialAccount) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    status = a.status
    token_expiring_soon = False
    if a.token_expires_at:
        exp = a.token_expires_at if a.token_expires_at.tzinfo else a.token_expires_at.replace(tzinfo=timezone.utc)
        if exp <= now and status == "connected":
            status = "token_expired"
        elif (exp - now).total_seconds() < 86400 * 5:
            token_expiring_soon = True

    spec = PLATFORM_SPECS.get(a.platform, {})
    return {
        "id": a.id,
        "client_id": a.client_id,
        "platform": a.platform,
        "platform_name": spec.get("name", a.platform.title()),
        "account_name": a.account_name,
        "account_handle": a.account_handle,
        "platform_account_id": a.platform_account_id,
        "status": status,
        "auth_type": a.auth_type,
        "has_access_token": bool(a.encrypted_access_token),
        "token_expires_at": a.token_expires_at.isoformat() if a.token_expires_at else None,
        "token_expiring_soon": token_expiring_soon,
        "permissions": a.permissions or [],
        "automation_settings": a.automation_settings or {},
        "metadata_json": a.metadata_json or {},
        "last_synced_at": a.last_synced_at.isoformat() if a.last_synced_at else None,
        "last_error": a.last_error,
        "created_at": a.created_at.isoformat(),
    }


@router.get("/platforms")
def list_supported_platforms(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return [
        {
            "key": k,
            **v,
            "configured": is_platform_configured(db, k),
        }
        for k, v in PLATFORM_SPECS.items()
    ]


@router.get("")
def list_social_accounts(
    client_id: Optional[int] = Query(default=None),
    platform: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    scoped_client_id = enforce_client_access(current_user, client_id)
    q = db.query(SocialAccount)
    if scoped_client_id is not None:
        q = q.filter(SocialAccount.client_id == scoped_client_id)
    if platform and platform != "all":
        q = q.filter(SocialAccount.platform == platform)
    accounts = q.order_by(SocialAccount.created_at.desc()).all()
    return [_serialize_account(a) for a in accounts]


@router.post("", status_code=201)
def create_social_account(
    payload: SocialAccountCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, payload.client_id)
    platform = payload.platform.lower().strip()
    if platform not in SUPPORTED_PLATFORMS:
        raise HTTPException(status_code=400, detail=f"Unsupported platform '{platform}'. Supported: {', '.join(SUPPORTED_PLATFORMS)}")
    if not db.query(Client).filter(Client.id == payload.client_id).first():
        raise HTTPException(status_code=404, detail="Client not found.")

    spec = PLATFORM_SPECS[platform]
    has_token = bool(payload.access_token and payload.access_token.strip())
    account = SocialAccount(
        client_id=payload.client_id,
        platform=platform,
        account_name=payload.account_name,
        account_handle=payload.account_handle,
        platform_account_id=payload.platform_account_id,
        auth_type=spec["auth_type"],
        status="connected" if has_token else "credentials_required",
        encrypted_access_token=encrypt_secret(payload.access_token.strip()) if has_token else None,
        encrypted_refresh_token=encrypt_secret(payload.refresh_token.strip()) if payload.refresh_token else None,
        token_expires_at=payload.token_expires_at,
        permissions=payload.permissions or spec["required_scopes"],
        automation_settings=payload.automation_settings or {"auto_publish": True, "ai_auto_reply": False, "comment_monitoring": False},
        metadata_json=payload.metadata_json,
        last_error=None if has_token else f"OAuth or API token required before live {spec['name']} operations can run.",
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    log_audit(db, current_user, "add_social_account", "social_account", account.id, client_id=account.client_id, details={"platform": platform})
    db.commit()
    return _serialize_account(account)


@router.get("/oauth/authorize/{platform}")
def get_oauth_url(
    platform: str,
    client_id: int = Query(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, client_id)
    state = f"{client_id}:{secrets.token_urlsafe(16)}"
    res = build_oauth_authorize_url(db, platform.lower(), state)
    if not res.success:
        raise HTTPException(status_code=400, detail=res.error_message)
    return res.data


@router.get("/oauth/callback/{platform}")
def oauth_callback(platform: str, code: Optional[str] = None, state: Optional[str] = None, error: Optional[str] = None):
    if error:
        return {"status": "error", "platform": platform, "error": error}
    return {
        "status": "received",
        "platform": platform,
        "code_received": bool(code),
        "state": state,
        "message": "Authorization code received. Complete token exchange with your configured OAuth client credentials.",
    }


@router.patch("/{account_id}")
def update_social_account(
    account_id: int,
    payload: SocialAccountUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    account = db.query(SocialAccount).filter(SocialAccount.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Social account not found.")
    enforce_client_access(current_user, account.client_id)

    data = payload.model_dump(exclude_unset=True)
    if "access_token" in data:
        tok = data.pop("access_token")
        if tok:
            account.encrypted_access_token = encrypt_secret(tok.strip())
            account.status = "connected"
            account.last_error = None
    if "refresh_token" in data:
        rtok = data.pop("refresh_token")
        if rtok:
            account.encrypted_refresh_token = encrypt_secret(rtok.strip())
    for k, v in data.items():
        setattr(account, k, v)

    log_audit(db, current_user, "update_social_account", "social_account", account.id, client_id=account.client_id)
    db.commit()
    db.refresh(account)
    return _serialize_account(account)


@router.post("/{account_id}/disconnect")
def disconnect_social_account(
    account_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    account = db.query(SocialAccount).filter(SocialAccount.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Social account not found.")
    enforce_client_access(current_user, account.client_id)
    account.status = "disconnected"
    account.encrypted_access_token = None
    account.encrypted_refresh_token = None
    account.last_error = "Manually disconnected by administrator."
    log_audit(db, current_user, "disconnect_social_account", "social_account", account.id, client_id=account.client_id)
    db.commit()
    db.refresh(account)
    return _serialize_account(account)


@router.delete("/{account_id}")
def delete_social_account(
    account_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    account = db.query(SocialAccount).filter(SocialAccount.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Social account not found.")
    enforce_client_access(current_user, account.client_id)
    cid = account.client_id
    db.delete(account)
    log_audit(db, current_user, "delete_social_account", "social_account", account_id, client_id=cid)
    db.commit()
    return {"deleted": True, "id": account_id}
