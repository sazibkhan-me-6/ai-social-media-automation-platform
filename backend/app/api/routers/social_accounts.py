from __future__ import annotations

import html
import json
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import HTMLResponse
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import enforce_client_access, get_current_user, log_audit
from app.core.database import get_db
from app.core.security import create_access_token, decode_access_token, encrypt_secret
from app.models import Client, SocialAccount, User
from app.services.social_adapters import (
    PLATFORM_SPECS,
    SUPPORTED_PLATFORMS,
    build_oauth_authorize_url,
    exchange_oauth_code_and_fetch_profile,
    is_platform_configured,
    verify_direct_platform_token,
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


class DirectVerifyConnectRequest(BaseModel):
    client_id: int
    platform: str  # telegram or whatsapp
    access_token: str
    platform_account_id: Optional[str] = None
    phone_number_id: Optional[str] = None
    account_name: Optional[str] = None


class PortalAccessRequest(BaseModel):
    client_id: int
    platform: str
    account_name: str
    account_handle: Optional[str] = None
    platform_account_id: Optional[str] = None
    access_token: Optional[str] = None
    phone_number_id: Optional[str] = None
    permissions: List[str] = []
    auto_publish: bool = True
    ai_auto_reply: bool = True
    comment_monitoring: bool = True
    analytics_sync: bool = True
    set_as_primary: bool = True


class GrantAccessUpdate(BaseModel):
    access_token: Optional[str] = None
    platform_account_id: Optional[str] = None
    permissions: Optional[List[str]] = None
    auto_publish: bool = True
    ai_auto_reply: bool = True
    comment_monitoring: bool = True
    analytics_sync: bool = True
    set_as_primary: bool = True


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
        "is_primary": bool((a.metadata_json or {}).get("is_primary", False)),
        "portal_access_granted": bool((a.metadata_json or {}).get("portal_access_granted", False)),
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


@router.post("/verify-connect", status_code=201)
def verify_and_connect_direct_account(
    payload: DirectVerifyConnectRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Live-verifies Telegram Bot Token or WhatsApp Cloud API credentials and connects the account."""
    enforce_client_access(current_user, payload.client_id)
    platform = payload.platform.lower().strip()
    if platform not in ("telegram", "whatsapp"):
        raise HTTPException(status_code=400, detail="Direct API verification is only for Telegram and WhatsApp. Use OAuth 2.0 login for other platforms.")
    if not db.query(Client).filter(Client.id == payload.client_id).first():
        raise HTTPException(status_code=404, detail="Client not found.")

    verify_res = verify_direct_platform_token(
        platform=platform,
        access_token=payload.access_token.strip(),
        platform_account_id=payload.platform_account_id,
        phone_number_id=payload.phone_number_id,
    )
    if not verify_res.success:
        raise HTTPException(status_code=400, detail=verify_res.error_message)

    info = verify_res.data
    spec = PLATFORM_SPECS[platform]
    account = SocialAccount(
        client_id=payload.client_id,
        platform=platform,
        account_name=payload.account_name or info.get("account_name") or spec["name"],
        account_handle=info.get("account_handle"),
        platform_account_id=info.get("platform_account_id") or payload.platform_account_id,
        auth_type=spec["auth_type"],
        status="connected",
        encrypted_access_token=encrypt_secret(payload.access_token.strip()),
        permissions=spec["required_scopes"],
        automation_settings={"auto_publish": True, "ai_auto_reply": True, "comment_monitoring": False},
        metadata_json=info.get("metadata", {}),
        last_synced_at=datetime.now(timezone.utc),
        last_error=None,
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    log_audit(db, current_user, "verify_connect_social_account", "social_account", account.id, client_id=account.client_id, details={"platform": platform})
    db.commit()
    return _serialize_account(account)


class PortalAutoLinkRequest(BaseModel):
    client_id: int
    platform: str
    account_name: Optional[str] = None


@router.post("/portal-auto-link")
def auto_link_portal_session(
    payload: PortalAutoLinkRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Automatically links & activates a portal workspace entry when the user opens a platform Login Portal.
    If an already-connected account exists for this client+platform, activates it as primary.
    Never fabricates an API token: live API publishing still requires official OAuth 2.0 or API token.
    """
    enforce_client_access(current_user, payload.client_id)
    plat = payload.platform.lower().strip()
    if plat not in SUPPORTED_PLATFORMS:
        raise HTTPException(status_code=400, detail=f"Unsupported platform '{plat}'.")
    if not db.query(Client).filter(Client.id == payload.client_id).first():
        raise HTTPException(status_code=404, detail="Client workspace not found.")

    spec = PLATFORM_SPECS[plat]
    existing = (
        db.query(SocialAccount)
        .filter(SocialAccount.client_id == payload.client_id, SocialAccount.platform == plat)
        .order_by(SocialAccount.created_at.desc())
        .all()
    )

    # Prefer an already-connected account if present
    target = next((a for a in existing if a.status == "connected"), existing[0] if existing else None)
    for ex in existing:
        m = dict(ex.metadata_json or {})
        if m.get("is_primary") and (not target or ex.id != target.id):
            m["is_primary"] = False
            ex.metadata_json = m

    if target:
        meta = dict(target.metadata_json or {})
        meta["is_primary"] = True
        meta["portal_access_granted"] = True
        meta["portal_opened_at"] = datetime.now(timezone.utc).isoformat()
        target.metadata_json = meta
        target.automation_settings = {
            "auto_publish": True,
            "ai_auto_reply": True,
            "comment_monitoring": True,
            "analytics_sync": True,
        }
        db.commit()
        db.refresh(target)
        return {"auto_linked": True, "already_connected": target.status == "connected", "account": _serialize_account(target)}

    account = SocialAccount(
        client_id=payload.client_id,
        platform=plat,
        account_name=payload.account_name or f"{spec['name']} Portal Account",
        auth_type=spec["auth_type"],
        status="credentials_required",
        permissions=spec["required_scopes"],
        automation_settings={
            "auto_publish": True,
            "ai_auto_reply": True,
            "comment_monitoring": True,
            "analytics_sync": True,
        },
        metadata_json={
            "is_primary": True,
            "portal_access_granted": True,
            "portal_opened_at": datetime.now(timezone.utc).isoformat(),
        },
        last_error=f"Portal session active. Complete official {spec['name']} OAuth/API authorization to enable live automated publishing & inbox sync.",
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    log_audit(db, current_user, "portal_auto_link", "social_account", account.id, client_id=account.client_id, details={"platform": plat})
    db.commit()
    return {"auto_linked": True, "already_connected": False, "account": _serialize_account(account)}


@router.post("/portal-access", status_code=201)
def grant_portal_account_access(
    payload: PortalAccessRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Grants software access to a platform account from the Social Login Portal,
    configures full module permissions (publishing, inbox, comments, analytics),
    and optionally marks it as the primary active account for the client workspace.
    """
    enforce_client_access(current_user, payload.client_id)
    platform = payload.platform.lower().strip()
    if platform not in SUPPORTED_PLATFORMS:
        raise HTTPException(status_code=400, detail=f"Unsupported platform '{platform}'.")
    if not db.query(Client).filter(Client.id == payload.client_id).first():
        raise HTTPException(status_code=404, detail="Client workspace not found.")

    spec = PLATFORM_SPECS[platform]
    token_clean = (payload.access_token or "").strip()
    verified_info: Dict[str, Any] = {}

    if token_clean and platform in ("telegram", "whatsapp"):
        verify_res = verify_direct_platform_token(
            platform=platform,
            access_token=token_clean,
            platform_account_id=payload.platform_account_id,
            phone_number_id=payload.phone_number_id,
        )
        if not verify_res.success:
            raise HTTPException(status_code=400, detail=verify_res.error_message)
        verified_info = verify_res.data

    if payload.set_as_primary:
        existing_same = (
            db.query(SocialAccount)
            .filter(SocialAccount.client_id == payload.client_id, SocialAccount.platform == platform)
            .all()
        )
        for ex in existing_same:
            meta = dict(ex.metadata_json or {})
            if meta.get("is_primary"):
                meta["is_primary"] = False
                ex.metadata_json = meta

    has_token = bool(token_clean)
    meta_out = dict(verified_info.get("metadata") or {})
    if payload.phone_number_id:
        meta_out["phone_number_id"] = payload.phone_number_id
    meta_out["is_primary"] = payload.set_as_primary
    meta_out["portal_access_granted"] = True
    meta_out["portal_access_granted_at"] = datetime.now(timezone.utc).isoformat()

    account = SocialAccount(
        client_id=payload.client_id,
        platform=platform,
        account_name=payload.account_name.strip() or verified_info.get("account_name") or spec["name"],
        account_handle=payload.account_handle or verified_info.get("account_handle"),
        platform_account_id=payload.platform_account_id or verified_info.get("platform_account_id"),
        auth_type=spec["auth_type"],
        status="connected" if has_token else "credentials_required",
        encrypted_access_token=encrypt_secret(token_clean) if has_token else None,
        permissions=payload.permissions or spec["required_scopes"],
        automation_settings={
            "auto_publish": payload.auto_publish,
            "ai_auto_reply": payload.ai_auto_reply,
            "comment_monitoring": payload.comment_monitoring,
            "analytics_sync": payload.analytics_sync,
        },
        metadata_json=meta_out,
        last_synced_at=datetime.now(timezone.utc) if has_token else None,
        last_error=None if has_token else f"Portal account linked as primary workspace account. Authorize via OAuth 2.0 or add an official {spec['name']} API token to enable live automated publishing.",
    )
    db.add(account)
    db.commit()
    db.refresh(account)
    log_audit(
        db,
        current_user,
        "grant_portal_account_access",
        "social_account",
        account.id,
        client_id=account.client_id,
        details={"platform": platform, "has_token": has_token, "is_primary": payload.set_as_primary},
    )
    db.commit()
    return _serialize_account(account)


@router.post("/{account_id}/grant-access")
def update_account_access(
    account_id: int,
    payload: GrantAccessUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Updates software access permissions and sets an existing account as the active primary account."""
    account = db.query(SocialAccount).filter(SocialAccount.id == account_id).first()
    if not account:
        raise HTTPException(status_code=404, detail="Social account not found.")
    enforce_client_access(current_user, account.client_id)

    if payload.set_as_primary:
        others = (
            db.query(SocialAccount)
            .filter(
                SocialAccount.client_id == account.client_id,
                SocialAccount.platform == account.platform,
                SocialAccount.id != account.id,
            )
            .all()
        )
        for ex in others:
            m = dict(ex.metadata_json or {})
            if m.get("is_primary"):
                m["is_primary"] = False
                ex.metadata_json = m

    if payload.access_token and payload.access_token.strip():
        account.encrypted_access_token = encrypt_secret(payload.access_token.strip())
        account.status = "connected"
        account.last_synced_at = datetime.now(timezone.utc)
        account.last_error = None
    if payload.platform_account_id is not None:
        account.platform_account_id = payload.platform_account_id
    if payload.permissions is not None:
        account.permissions = payload.permissions

    account.automation_settings = {
        "auto_publish": payload.auto_publish,
        "ai_auto_reply": payload.ai_auto_reply,
        "comment_monitoring": payload.comment_monitoring,
        "analytics_sync": payload.analytics_sync,
    }
    meta = dict(account.metadata_json or {})
    meta["is_primary"] = payload.set_as_primary
    meta["portal_access_granted"] = True
    meta["portal_access_granted_at"] = datetime.now(timezone.utc).isoformat()
    account.metadata_json = meta

    log_audit(db, current_user, "update_account_access", "social_account", account.id, client_id=account.client_id)
    db.commit()
    db.refresh(account)
    return _serialize_account(account)


@router.get("/oauth/authorize/{platform}")
def get_oauth_url(
    platform: str,
    request: Request,
    client_id: int = Query(...),
    account_id: Optional[int] = Query(default=None),
    frontend_origin: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    enforce_client_access(current_user, client_id)
    plat = platform.lower().strip()
    base_url = str(request.base_url).rstrip("/")
    redirect_uri = f"{base_url}/api/v1/social-accounts/oauth/callback/{plat}"
    code_verifier = secrets.token_urlsafe(48) if plat == "x" else None

    state_token = create_access_token(
        {
            "purpose": "oauth_connect",
            "client_id": client_id,
            "user_id": current_user.id,
            "platform": plat,
            "account_id": account_id,
            "redirect_uri": redirect_uri,
            "code_verifier": code_verifier,
            "frontend_origin": frontend_origin or "",
            "nonce": secrets.token_urlsafe(8),
        },
        expires_delta=timedelta(minutes=15),
    )

    res = build_oauth_authorize_url(
        db,
        plat,
        state=state_token,
        redirect_uri_override=redirect_uri,
        code_verifier=code_verifier,
    )
    if not res.success:
        raise HTTPException(status_code=400, detail=res.error_message)
    return res.data


def _oauth_result_html(success: bool, platform: str, message: str, account: Optional[Dict[str, Any]] = None) -> HTMLResponse:
    payload = json.dumps({"type": "sma-oauth-complete", "success": success, "platform": platform, "message": message, "account": account})
    safe_msg = html.escape(message)
    safe_plat = html.escape(PLATFORM_SPECS.get(platform, {}).get("name", platform.title()))
    badge_color = "#10b981" if success else "#f43f5e"
    title = f"{safe_plat} Connected!" if success else f"{safe_plat} Connection Failed"
    body = f"""<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><title>{title}</title>
<style>
  body {{ margin:0; font-family:system-ui,-apple-system,sans-serif; background:#020617; color:#f8fafc; display:flex; align-items:center; justify-content:center; min-height:100vh; }}
  .card {{ max-width:440px; padding:28px; border-radius:14px; background:#0f172a; border:1px solid #1e293b; text-align:center; }}
  .dot {{ width:48px; height:48px; border-radius:99px; background:{badge_color}; margin:0 auto 14px; display:flex; align-items:center; justify-content:center; font-size:24px; color:white; }}
  h2 {{ margin:0 0 8px; font-size:18px; }}
  p {{ margin:0 0 18px; font-size:13px; color:#94a3b8; line-height:1.5; }}
  button {{ background:#4f46e5; color:white; border:0; padding:10px 18px; border-radius:8px; cursor:pointer; font-weight:600; }}
</style>
</head>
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
</body>
</html>"""
    return HTMLResponse(content=body, status_code=200 if success else 400)


@router.get("/oauth/callback/{platform}", response_class=HTMLResponse)
def oauth_callback(
    platform: str,
    code: Optional[str] = None,
    state: Optional[str] = None,
    error: Optional[str] = None,
    error_description: Optional[str] = None,
    db: Session = Depends(get_db),
):
    plat = platform.lower().strip()
    if error:
        return _oauth_result_html(False, plat, error_description or error)
    if not code or not state:
        return _oauth_result_html(False, plat, "Missing OAuth authorization code or state parameter.")

    state_data = decode_access_token(state)
    if not state_data or state_data.get("purpose") != "oauth_connect" or state_data.get("platform") != plat:
        return _oauth_result_html(False, plat, "Invalid or expired OAuth state token. Please try connecting again.")

    client_id = int(state_data["client_id"])
    user_id = state_data.get("user_id")
    account_id = state_data.get("account_id")
    redirect_uri = state_data.get("redirect_uri", "")
    code_verifier = state_data.get("code_verifier")

    ex = exchange_oauth_code_and_fetch_profile(
        db=db,
        platform=plat,
        code=code,
        redirect_uri=redirect_uri,
        code_verifier=code_verifier,
    )
    if not ex.success:
        return _oauth_result_html(False, plat, ex.error_message or "Failed to exchange OAuth token.")

    info = ex.data
    spec = PLATFORM_SPECS[plat]
    account: Optional[SocialAccount] = None
    if account_id:
        account = db.query(SocialAccount).filter(SocialAccount.id == int(account_id), SocialAccount.client_id == client_id).first()
    if not account and info.get("platform_account_id"):
        account = (
            db.query(SocialAccount)
            .filter(
                SocialAccount.client_id == client_id,
                SocialAccount.platform == plat,
                SocialAccount.platform_account_id == info["platform_account_id"],
            )
            .first()
        )

    if account:
        # Clear primary flag on other accounts for the same client+platform
        others = (
            db.query(SocialAccount)
            .filter(
                SocialAccount.client_id == client_id,
                SocialAccount.platform == plat,
                SocialAccount.id != account.id,
            )
            .all()
        )
        for ex in others:
            m = dict(ex.metadata_json or {})
            if m.get("is_primary"):
                m["is_primary"] = False
                ex.metadata_json = m

        account.account_name = info.get("account_name") or account.account_name
        account.account_handle = info.get("account_handle") or account.account_handle
        account.platform_account_id = info.get("platform_account_id") or account.platform_account_id
        account.status = "connected"
        account.encrypted_access_token = encrypt_secret(info["access_token"])
        if info.get("refresh_token"):
            account.encrypted_refresh_token = encrypt_secret(info["refresh_token"])
        account.token_expires_at = info.get("token_expires_at")
        account.last_synced_at = datetime.now(timezone.utc)
        account.last_error = None
        account.automation_settings = {
            "auto_publish": True,
            "ai_auto_reply": True,
            "comment_monitoring": True,
            "analytics_sync": True,
        }
        meta = dict(account.metadata_json or {})
        meta["is_primary"] = True
        meta["portal_access_granted"] = True
        account.metadata_json = meta
    else:
        others = (
            db.query(SocialAccount)
            .filter(SocialAccount.client_id == client_id, SocialAccount.platform == plat)
            .all()
        )
        for ex in others:
            m = dict(ex.metadata_json or {})
            if m.get("is_primary"):
                m["is_primary"] = False
                ex.metadata_json = m

        meta_new = dict(info.get("metadata") or {})
        meta_new["is_primary"] = True
        meta_new["portal_access_granted"] = True
        account = SocialAccount(
            client_id=client_id,
            platform=plat,
            account_name=info.get("account_name") or f"{spec['name']} Account",
            account_handle=info.get("account_handle"),
            platform_account_id=info.get("platform_account_id"),
            auth_type="oauth2",
            status="connected",
            encrypted_access_token=encrypt_secret(info["access_token"]),
            encrypted_refresh_token=encrypt_secret(info["refresh_token"]) if info.get("refresh_token") else None,
            token_expires_at=info.get("token_expires_at"),
            permissions=spec["required_scopes"],
            automation_settings={"auto_publish": True, "ai_auto_reply": True, "comment_monitoring": True, "analytics_sync": True},
            metadata_json=meta_new,
            last_synced_at=datetime.now(timezone.utc),
            last_error=None,
        )
        db.add(account)

    db.commit()
    db.refresh(account)
    user = db.query(User).filter(User.id == user_id).first() if user_id else None
    log_audit(db, user, "oauth_connect_social_account", "social_account", account.id, client_id=client_id, details={"platform": plat})
    db.commit()

    return _oauth_result_html(
        True,
        plat,
        f"Successfully connected {account.account_name}. You can now close this window.",
        account=_serialize_account(account),
    )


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
