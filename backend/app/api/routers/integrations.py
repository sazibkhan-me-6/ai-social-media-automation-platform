from __future__ import annotations

import json
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, log_audit, require_roles
from app.core.database import get_db
from app.core.security import encrypt_secret, mask_secret
from app.models import PlatformIntegrationConfig, User
from app.services.social_adapters import (
    PLATFORM_SPECS,
    get_platform_credentials,
    is_platform_configured,
    test_platform_connection,
)

router = APIRouter(prefix="/integrations", tags=["API Integrations"])


class IntegrationUpdate(BaseModel):
    is_enabled: bool = True
    client_id: Optional[str] = None
    client_secret: Optional[str] = None
    extra_credentials: Optional[Dict[str, Any]] = None
    redirect_uri: Optional[str] = None
    scopes: Optional[List[str]] = None
    rate_limit_per_hour: int = 100


@router.get("")
def list_integrations(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    results = []
    for key, spec in PLATFORM_SPECS.items():
        creds = get_platform_credentials(db, key)
        cfg = db.query(PlatformIntegrationConfig).filter(PlatformIntegrationConfig.platform == key).first()
        configured = is_platform_configured(db, key)
        results.append(
            {
                "platform": key,
                "name": spec["name"],
                "api_name": spec["api_name"],
                "auth_type": spec["auth_type"],
                "docs_url": spec["docs_url"],
                "required_env": spec["required_env"],
                "required_scopes": spec["required_scopes"],
                "supported_formats": spec["supported_formats"],
                "supports_messaging": spec["supports_messaging"],
                "supports_comments": spec["supports_comments"],
                "supports_ads_monitoring": spec["supports_ads_monitoring"],
                "restrictions": spec["restrictions"],
                "configured": configured,
                "status": "configured" if configured else "not_configured",
                "is_enabled": creds["is_enabled"],
                "masked_client_id": mask_secret(creds.get("client_id")),
                "has_client_secret": bool(creds.get("client_secret")),
                "redirect_uri": creds["redirect_uri"],
                "rate_limit_per_hour": cfg.rate_limit_per_hour if cfg else 100,
            }
        )
    return results


@router.put("/{platform}")
def update_integration(
    platform: str,
    payload: IntegrationUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_roles("super_admin", "agency_manager")),
):
    key = platform.lower().strip()
    if key not in PLATFORM_SPECS:
        raise HTTPException(status_code=404, detail=f"Unsupported platform: {key}")

    cfg = db.query(PlatformIntegrationConfig).filter(PlatformIntegrationConfig.platform == key).first()
    if not cfg:
        cfg = PlatformIntegrationConfig(platform=key)
        db.add(cfg)

    cfg.is_enabled = payload.is_enabled
    if payload.client_id and payload.client_id.strip():
        cfg.encrypted_client_id = encrypt_secret(payload.client_id.strip())
    if payload.client_secret and payload.client_secret.strip():
        cfg.encrypted_client_secret = encrypt_secret(payload.client_secret.strip())
    if payload.extra_credentials is not None:
        cfg.encrypted_extra_credentials = encrypt_secret(json.dumps(payload.extra_credentials))
    if payload.redirect_uri is not None:
        cfg.redirect_uri = payload.redirect_uri or None
    if payload.scopes is not None:
        cfg.scopes = payload.scopes
    cfg.rate_limit_per_hour = payload.rate_limit_per_hour

    log_audit(db, current_user, "update_integration", "platform_integration", key)
    db.commit()
    return test_platform_connection(db, key)


@router.post("/{platform}/test")
def test_integration(
    platform: str,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    return test_platform_connection(db, platform.lower().strip())
