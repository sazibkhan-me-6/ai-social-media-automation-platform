from __future__ import annotations

import base64
import hashlib
import json
import urllib.parse
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import httpx
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decrypt_secret
from app.models import PlatformIntegrationConfig, SocialAccount


@dataclass
class AdapterResult:
    success: bool
    platform: str
    data: Dict[str, Any] = field(default_factory=dict)
    external_id: Optional[str] = None
    external_url: Optional[str] = None
    error_code: Optional[str] = None
    error_message: Optional[str] = None


PLATFORM_SPECS: Dict[str, Dict[str, Any]] = {
    "facebook": {
        "name": "Facebook",
        "auth_type": "oauth2",
        "api_name": "Meta Graph API",
        "docs_url": "https://developers.facebook.com/docs/pages-api/",
        "required_env": ["META_APP_ID", "META_APP_SECRET"],
        "required_scopes": [
            "pages_manage_posts",
            "pages_read_engagement",
            "pages_messaging",
            "pages_show_list",
            "ads_read",
        ],
        "authorize_url": "https://www.facebook.com/v21.0/dialog/oauth",
        "token_url": "https://graph.facebook.com/v21.0/oauth/access_token",
        "max_caption_length": 63206,
        "supported_formats": ["post", "photo", "video", "reel"],
        "supports_messaging": True,
        "supports_comments": True,
        "supports_ads_monitoring": True,
        "restrictions": "Requires a Facebook Page and Meta App Review for public production permissions.",
    },
    "instagram": {
        "name": "Instagram",
        "auth_type": "oauth2",
        "api_name": "Instagram Graph API (via Meta)",
        "docs_url": "https://developers.facebook.com/docs/instagram-api/",
        "required_env": ["META_APP_ID", "META_APP_SECRET"],
        "required_scopes": [
            "instagram_basic",
            "instagram_content_publish",
            "instagram_manage_comments",
            "instagram_manage_messages",
            "instagram_manage_insights",
        ],
        "authorize_url": "https://www.facebook.com/v21.0/dialog/oauth",
        "token_url": "https://graph.facebook.com/v21.0/oauth/access_token",
        "max_caption_length": 2200,
        "requires_media": True,
        "supported_formats": ["post", "reel", "carousel"],
        "supports_messaging": True,
        "supports_comments": True,
        "supports_ads_monitoring": True,
        "restrictions": "Requires an Instagram Professional (Business/Creator) account linked to a Facebook Page; media URL required for feed/reel publishing.",
    },
    "tiktok": {
        "name": "TikTok",
        "auth_type": "oauth2",
        "api_name": "TikTok Content Posting API",
        "docs_url": "https://developers.tiktok.com/doc/content-posting-api-get-started",
        "required_env": ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
        "required_scopes": ["user.info.basic", "video.publish", "video.list"],
        "authorize_url": "https://www.tiktok.com/v2/auth/authorize/",
        "token_url": "https://open.tiktokapis.com/v2/oauth/token/",
        "max_caption_length": 2200,
        "requires_media": True,
        "supported_formats": ["video", "short"],
        "supports_messaging": False,
        "supports_comments": False,
        "supports_ads_monitoring": True,
        "restrictions": "Direct video publishing requires audited TikTok Content Posting API approval; DM automation is restricted.",
    },
    "youtube": {
        "name": "YouTube",
        "auth_type": "oauth2",
        "api_name": "YouTube Data API v3",
        "docs_url": "https://developers.google.com/youtube/v3",
        "required_env": ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET"],
        "required_scopes": [
            "https://www.googleapis.com/auth/youtube.upload",
            "https://www.googleapis.com/auth/youtube.force-ssl",
            "https://www.googleapis.com/auth/yt-analytics.readonly",
        ],
        "authorize_url": "https://accounts.google.com/o/oauth2/v2/auth",
        "token_url": "https://oauth2.googleapis.com/token",
        "max_caption_length": 5000,
        "requires_media": True,
        "supported_formats": ["video", "short"],
        "supports_messaging": False,
        "supports_comments": True,
        "supports_ads_monitoring": False,
        "restrictions": "Video uploads require verified Google OAuth app (unverified apps lock uploads to private). Subject to daily API quota.",
    },
    "linkedin": {
        "name": "LinkedIn",
        "auth_type": "oauth2",
        "api_name": "LinkedIn Marketing / Posts API",
        "docs_url": "https://learn.microsoft.com/en-us/linkedin/marketing/",
        "required_env": ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
        "required_scopes": ["openid", "profile", "w_member_social", "w_organization_social", "r_organization_social"],
        "authorize_url": "https://www.linkedin.com/oauth/v2/authorization",
        "token_url": "https://www.linkedin.com/oauth/v2/accessToken",
        "max_caption_length": 3000,
        "supported_formats": ["post", "article", "video"],
        "supports_messaging": False,
        "supports_comments": True,
        "supports_ads_monitoring": True,
        "restrictions": "Organization posting and comment management require LinkedIn Marketing Developer Platform approval.",
    },
    "x": {
        "name": "X (Twitter)",
        "auth_type": "oauth2",
        "api_name": "X API v2",
        "docs_url": "https://developer.x.com/en/docs/x-api",
        "required_env": ["X_CLIENT_ID", "X_CLIENT_SECRET"],
        "required_scopes": ["tweet.read", "tweet.write", "users.read", "offline.access", "dm.read", "dm.write"],
        "authorize_url": "https://twitter.com/i/oauth2/authorize",
        "token_url": "https://api.twitter.com/2/oauth2/token",
        "max_caption_length": 280,
        "supported_formats": ["post", "thread"],
        "supports_messaging": True,
        "supports_comments": True,
        "supports_ads_monitoring": False,
        "restrictions": "Post limit is 280 characters (standard). Reading timelines/DMs requires Basic or Pro X API tier.",
    },
    "pinterest": {
        "name": "Pinterest",
        "auth_type": "oauth2",
        "api_name": "Pinterest API v5",
        "docs_url": "https://developers.pinterest.com/docs/api/v5/",
        "required_env": ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"],
        "required_scopes": ["boards:read", "boards:write", "pins:read", "pins:write", "user_accounts:read"],
        "authorize_url": "https://www.pinterest.com/oauth/",
        "token_url": "https://api.pinterest.com/v5/oauth/token",
        "max_caption_length": 500,
        "requires_media": True,
        "supported_formats": ["pin"],
        "supports_messaging": False,
        "supports_comments": False,
        "supports_ads_monitoring": True,
        "restrictions": "Creating Pins requires an image/video URL and target Board ID.",
    },
    "telegram": {
        "name": "Telegram",
        "auth_type": "bot_token",
        "api_name": "Telegram Bot API",
        "docs_url": "https://core.telegram.org/bots/api",
        "required_env": ["TELEGRAM_BOT_TOKEN"],
        "required_scopes": ["Bot Admin in Target Channel / Group"],
        "authorize_url": None,
        "token_url": None,
        "max_caption_length": 4096,
        "supported_formats": ["post", "photo", "message"],
        "supports_messaging": True,
        "supports_comments": False,
        "supports_ads_monitoring": False,
        "restrictions": "Bot must be added as an administrator to the target Telegram Channel or Group (`platform_account_id` = chat_id or @channelusername).",
    },
    "whatsapp": {
        "name": "WhatsApp",
        "auth_type": "cloud_api",
        "api_name": "WhatsApp Business Cloud API",
        "docs_url": "https://developers.facebook.com/docs/whatsapp/cloud-api",
        "required_env": ["WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID"],
        "required_scopes": ["whatsapp_business_messaging", "whatsapp_business_management"],
        "authorize_url": None,
        "token_url": None,
        "max_caption_length": 4096,
        "supported_formats": ["message", "template"],
        "supports_messaging": True,
        "supports_comments": False,
        "supports_ads_monitoring": False,
        "restrictions": "Requires a verified WhatsApp Business Account. Outbound messages outside the 24-hour customer service window require approved templates.",
    },
}

SUPPORTED_PLATFORMS = list(PLATFORM_SPECS.keys())


def get_platform_credentials(db: Session, platform: str) -> Dict[str, Any]:
    """Resolves platform credentials from encrypted DB config first, falling back to environment variables."""
    cfg = db.query(PlatformIntegrationConfig).filter(PlatformIntegrationConfig.platform == platform).first()
    creds: Dict[str, Any] = {
        "client_id": None,
        "client_secret": None,
        "extra": {},
        "redirect_uri": f"{settings.OAUTH_REDIRECT_BASE_URL}/{platform}",
        "is_enabled": True,
    }
    if cfg:
        creds["client_id"] = decrypt_secret(cfg.encrypted_client_id)
        creds["client_secret"] = decrypt_secret(cfg.encrypted_client_secret)
        if cfg.encrypted_extra_credentials:
            raw_extra = decrypt_secret(cfg.encrypted_extra_credentials)
            if raw_extra:
                try:
                    creds["extra"] = json.loads(raw_extra)
                except json.JSONDecodeError:
                    creds["extra"] = {}
        if cfg.redirect_uri:
            creds["redirect_uri"] = cfg.redirect_uri
        creds["is_enabled"] = cfg.is_enabled

    # Environment fallbacks
    env_map = {
        "facebook": (settings.META_APP_ID, settings.META_APP_SECRET),
        "instagram": (settings.META_APP_ID, settings.META_APP_SECRET),
        "tiktok": (settings.TIKTOK_CLIENT_KEY, settings.TIKTOK_CLIENT_SECRET),
        "youtube": (settings.YOUTUBE_CLIENT_ID, settings.YOUTUBE_CLIENT_SECRET),
        "linkedin": (settings.LINKEDIN_CLIENT_ID, settings.LINKEDIN_CLIENT_SECRET),
        "x": (settings.X_CLIENT_ID, settings.X_CLIENT_SECRET),
        "pinterest": (settings.PINTEREST_APP_ID, settings.PINTEREST_APP_SECRET),
        "telegram": (settings.TELEGRAM_BOT_TOKEN, None),
        "whatsapp": (settings.WHATSAPP_PHONE_NUMBER_ID, settings.WHATSAPP_ACCESS_TOKEN),
    }
    env_id, env_secret = env_map.get(platform, (None, None))
    if not creds["client_id"] and env_id:
        creds["client_id"] = env_id
    if not creds["client_secret"] and env_secret:
        creds["client_secret"] = env_secret

    return creds


def is_platform_configured(db: Session, platform: str) -> bool:
    creds = get_platform_credentials(db, platform)
    if platform == "telegram":
        return bool(creds.get("client_id"))
    return bool(creds.get("client_id") and creds.get("client_secret"))


def build_oauth_authorize_url(
    db: Session,
    platform: str,
    state: str,
    redirect_uri_override: Optional[str] = None,
    code_verifier: Optional[str] = None,
) -> AdapterResult:
    spec = PLATFORM_SPECS.get(platform)
    if not spec:
        return AdapterResult(False, platform, error_code="UNSUPPORTED_PLATFORM", error_message=f"Unsupported platform: {platform}")
    if spec["auth_type"] != "oauth2" or not spec.get("authorize_url"):
        return AdapterResult(
            False,
            platform,
            error_code="OAUTH_NOT_APPLICABLE",
            error_message=f"{spec['name']} uses {spec['auth_type']} authentication rather than OAuth 2.0 redirect flow. Use Direct API Verification in the Connect modal.",
        )
    creds = get_platform_credentials(db, platform)
    if not creds.get("client_id") or not creds.get("client_secret"):
        return AdapterResult(
            False,
            platform,
            error_code="CREDENTIALS_REQUIRED",
            error_message=f"{spec['name']} OAuth credentials ({', '.join(spec['required_env'])}) are not configured. Configure them first.",
        )

    redirect_uri = redirect_uri_override or creds["redirect_uri"]
    params: Dict[str, str] = {
        "client_id": creds["client_id"],
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(spec["required_scopes"]),
        "state": state,
    }
    if platform == "tiktok":
        params = {
            "client_key": creds["client_id"],
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": ",".join(spec["required_scopes"]),
            "state": state,
        }
    elif platform == "youtube":
        params["access_type"] = "offline"
        params["prompt"] = "consent"
    elif platform == "x" and code_verifier:
        digest = hashlib.sha256(code_verifier.encode("utf-8")).digest()
        challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
        params["code_challenge"] = challenge
        params["code_challenge_method"] = "S256"
    elif platform in ("facebook", "instagram"):
        params["scope"] = ",".join(spec["required_scopes"])

    url = f"{spec['authorize_url']}?{urllib.parse.urlencode(params)}"
    return AdapterResult(True, platform, data={"authorize_url": url, "redirect_uri": redirect_uri})


def exchange_oauth_code_and_fetch_profile(
    db: Session,
    platform: str,
    code: str,
    redirect_uri: str,
    code_verifier: Optional[str] = None,
) -> AdapterResult:
    """Exchanges an official OAuth 2.0 authorization code for tokens and fetches the connected profile."""
    spec = PLATFORM_SPECS.get(platform)
    if not spec or not spec.get("token_url"):
        return AdapterResult(False, platform, error_code="OAUTH_NOT_APPLICABLE", error_message="OAuth token exchange is not applicable for this platform.")

    creds = get_platform_credentials(db, platform)
    client_id = creds.get("client_id")
    client_secret = creds.get("client_secret")
    if not client_id or not client_secret:
        return AdapterResult(False, platform, error_code="CREDENTIALS_REQUIRED", error_message=f"Missing {spec['name']} OAuth app credentials.")

    try:
        with httpx.Client(timeout=25.0) as client:
            headers: Dict[str, str] = {"Accept": "application/json"}
            data: Dict[str, str] = {
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": redirect_uri,
            }

            if platform in ("facebook", "instagram"):
                resp = client.get(
                    spec["token_url"],
                    params={
                        "client_id": client_id,
                        "client_secret": client_secret,
                        "redirect_uri": redirect_uri,
                        "code": code,
                    },
                )
            elif platform == "tiktok":
                data["client_key"] = client_id
                data["client_secret"] = client_secret
                resp = client.post(spec["token_url"], data=data, headers=headers)
            elif platform == "x":
                basic = base64.b64encode(f"{client_id}:{client_secret}".encode("utf-8")).decode("ascii")
                headers["Authorization"] = f"Basic {basic}"
                data["client_id"] = client_id
                if code_verifier:
                    data["code_verifier"] = code_verifier
                resp = client.post(spec["token_url"], data=data, headers=headers)
            elif platform == "pinterest":
                basic = base64.b64encode(f"{client_id}:{client_secret}".encode("utf-8")).decode("ascii")
                headers["Authorization"] = f"Basic {basic}"
                resp = client.post(spec["token_url"], data=data, headers=headers)
            else:
                data["client_id"] = client_id
                data["client_secret"] = client_secret
                resp = client.post(spec["token_url"], data=data, headers=headers)

            token_body = resp.json() if resp.content else {}
            access_token = token_body.get("access_token")
            if resp.status_code not in (200, 201) or not access_token:
                err_msg = (
                    token_body.get("error_description")
                    or (token_body.get("error", {}).get("message") if isinstance(token_body.get("error"), dict) else token_body.get("error"))
                    or f"{spec['name']} token exchange failed (HTTP {resp.status_code})"
                )
                return AdapterResult(False, platform, data=token_body, error_code="TOKEN_EXCHANGE_FAILED", error_message=str(err_msg))

            refresh_token = token_body.get("refresh_token")
            expires_in = token_body.get("expires_in")
            expires_at = (
                datetime.now(timezone.utc) + timedelta(seconds=int(expires_in))
                if expires_in and str(expires_in).isdigit()
                else None
            )

            # Fetch real profile metadata from the official platform API
            account_name = f"{spec['name']} Account"
            account_handle = None
            platform_account_id = None
            metadata: Dict[str, Any] = {}

            if platform == "facebook":
                me = client.get(f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/me", params={"fields": "id,name", "access_token": access_token}).json()
                pages = client.get(f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/me/accounts", params={"access_token": access_token}).json()
                if pages.get("data"):
                    page = pages["data"][0]
                    account_name = page.get("name", me.get("name", account_name))
                    platform_account_id = str(page.get("id"))
                    access_token = page.get("access_token", access_token)
                    metadata["pages_count"] = len(pages["data"])
                else:
                    account_name = me.get("name", account_name)
                    platform_account_id = str(me.get("id", ""))
            elif platform == "instagram":
                pages = client.get(
                    f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/me/accounts",
                    params={"fields": "id,name,instagram_business_account{id,username,name}", "access_token": access_token},
                ).json()
                ig = None
                for p in pages.get("data", []):
                    if p.get("instagram_business_account"):
                        ig = p["instagram_business_account"]
                        break
                if ig:
                    account_name = ig.get("name") or ig.get("username") or account_name
                    account_handle = f"@{ig['username']}" if ig.get("username") else None
                    platform_account_id = str(ig["id"])
                else:
                    me = client.get(f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/me", params={"fields": "id,name", "access_token": access_token}).json()
                    account_name = me.get("name", account_name)
                    platform_account_id = str(me.get("id", ""))
            elif platform == "youtube":
                ch = client.get(
                    "https://www.googleapis.com/youtube/v3/channels",
                    params={"part": "snippet", "mine": "true"},
                    headers={"Authorization": f"Bearer {access_token}"},
                ).json()
                items = ch.get("items", [])
                if items:
                    account_name = items[0]["snippet"].get("title", account_name)
                    account_handle = items[0]["snippet"].get("customUrl")
                    platform_account_id = str(items[0]["id"])
            elif platform == "linkedin":
                prof = client.get("https://api.linkedin.com/v2/userinfo", headers={"Authorization": f"Bearer {access_token}"}).json()
                if prof.get("sub"):
                    account_name = prof.get("name", account_name)
                    account_handle = prof.get("email")
                    platform_account_id = f"urn:li:person:{prof['sub']}"
            elif platform == "x":
                me = client.get("https://api.twitter.com/2/users/me", headers={"Authorization": f"Bearer {access_token}"}).json()
                u = me.get("data", {})
                if u.get("id"):
                    account_name = u.get("name", account_name)
                    account_handle = f"@{u['username']}" if u.get("username") else None
                    platform_account_id = str(u["id"])
            elif platform == "pinterest":
                me = client.get("https://api.pinterest.com/v5/user_account", headers={"Authorization": f"Bearer {access_token}"}).json()
                if me.get("username"):
                    account_name = me.get("business_name") or me.get("username")
                    account_handle = f"@{me['username']}"
                    platform_account_id = str(me.get("id") or me["username"])
            elif platform == "tiktok":
                me = client.get(
                    "https://open.tiktokapis.com/v2/user/info/",
                    params={"fields": "open_id,display_name,username"},
                    headers={"Authorization": f"Bearer {access_token}"},
                ).json()
                u = me.get("data", {}).get("user", {})
                if u.get("open_id"):
                    account_name = u.get("display_name", account_name)
                    account_handle = f"@{u['username']}" if u.get("username") else None
                    platform_account_id = str(u["open_id"])

            return AdapterResult(
                True,
                platform,
                data={
                    "access_token": access_token,
                    "refresh_token": refresh_token,
                    "token_expires_at": expires_at,
                    "account_name": account_name,
                    "account_handle": account_handle,
                    "platform_account_id": platform_account_id,
                    "metadata": metadata,
                },
            )
    except httpx.HTTPError as exc:
        return AdapterResult(False, platform, error_code="NETWORK_ERROR", error_message=f"Network error during {spec['name']} OAuth: {exc}")


def verify_direct_platform_token(
    platform: str,
    access_token: str,
    platform_account_id: Optional[str] = None,
    phone_number_id: Optional[str] = None,
) -> AdapterResult:
    """Verifies Telegram Bot Token or WhatsApp Cloud API token live against official APIs."""
    try:
        with httpx.Client(timeout=15.0) as client:
            if platform == "telegram":
                r = client.get(f"https://api.telegram.org/bot{access_token}/getMe")
                body = r.json()
                if r.status_code == 200 and body.get("ok"):
                    bot = body["result"]
                    return AdapterResult(
                        True,
                        platform,
                        data={
                            "account_name": bot.get("first_name", "Telegram Bot"),
                            "account_handle": f"@{bot['username']}" if bot.get("username") else None,
                            "platform_account_id": platform_account_id or (f"@{bot['username']}" if bot.get("username") else str(bot.get("id"))),
                        },
                    )
                return AdapterResult(False, platform, error_code="INVALID_TOKEN", error_message=body.get("description", "Invalid Telegram Bot Token."))

            if platform == "whatsapp":
                if not phone_number_id:
                    return AdapterResult(False, platform, error_code="MISSING_PHONE_ID", error_message="WhatsApp Phone Number ID is required to verify credentials.")
                r = client.get(
                    f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/{phone_number_id}",
                    headers={"Authorization": f"Bearer {access_token}"},
                )
                body = r.json()
                if r.status_code == 200 and body.get("id"):
                    return AdapterResult(
                        True,
                        platform,
                        data={
                            "account_name": body.get("verified_name") or body.get("display_phone_number") or "WhatsApp Business",
                            "account_handle": body.get("display_phone_number"),
                            "platform_account_id": platform_account_id or str(body["id"]),
                            "metadata": {"phone_number_id": phone_number_id, "display_phone_number": body.get("display_phone_number")},
                        },
                    )
                err = body.get("error", {}).get("message", f"WhatsApp verification failed (HTTP {r.status_code})")
                return AdapterResult(False, platform, error_code="INVALID_TOKEN", error_message=err)

            return AdapterResult(False, platform, error_code="UNSUPPORTED", error_message=f"Direct token verification is for Telegram and WhatsApp; use OAuth 2.0 login for {platform}.")
    except httpx.HTTPError as exc:
        return AdapterResult(False, platform, error_code="NETWORK_ERROR", error_message=str(exc))


def validate_post_for_platform(platform: str, caption: str, media_urls: List[str], post_format: str = "post") -> Optional[str]:
    spec = PLATFORM_SPECS.get(platform)
    if not spec:
        return f"Unsupported platform: {platform}"
    if not caption or not caption.strip():
        return "Post caption/content cannot be empty."
    max_len = spec.get("max_caption_length", 2200)
    if len(caption) > max_len:
        return f"{spec['name']} content exceeds maximum length of {max_len} characters (got {len(caption)})."
    if spec.get("requires_media") and not media_urls:
        return f"{spec['name']} requires at least one valid public media URL (image or video) for publishing."
    return None


def _check_account_token(account: SocialAccount) -> Optional[AdapterResult]:
    if account.status == "disconnected":
        return AdapterResult(
            False,
            account.platform,
            error_code="ACCOUNT_DISCONNECTED",
            error_message=f"Social account '{account.account_name}' is disconnected. Reconnect it before publishing.",
        )
    if account.token_expires_at:
        exp = account.token_expires_at
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp <= datetime.now(timezone.utc):
            return AdapterResult(
                False,
                account.platform,
                error_code="TOKEN_EXPIRED",
                error_message=f"Access token for '{account.account_name}' expired on {exp.isoformat()}. Please reconnect the account.",
            )
    access_token = decrypt_secret(account.encrypted_access_token)
    if not access_token:
        return AdapterResult(
            False,
            account.platform,
            error_code="CREDENTIALS_REQUIRED",
            error_message=f"No valid OAuth access token or API token is stored for '{account.account_name}'. Complete official {PLATFORM_SPECS.get(account.platform, {}).get('name', account.platform)} authentication first.",
        )
    return None


def publish_to_platform(
    db: Session,
    account: SocialAccount,
    caption: str,
    media_urls: Optional[List[str]] = None,
    post_format: str = "post",
) -> AdapterResult:
    """
    Executes a REAL HTTP API call to the official platform endpoint.
    NEVER simulates or fabricates a successful publish.
    """
    media_urls = media_urls or []
    platform = account.platform
    validation_error = validate_post_for_platform(platform, caption, media_urls, post_format)
    if validation_error:
        return AdapterResult(False, platform, error_code="VALIDATION_ERROR", error_message=validation_error)

    token_error = _check_account_token(account)
    if token_error:
        return token_error

    access_token = decrypt_secret(account.encrypted_access_token) or ""
    target_id = account.platform_account_id or ""

    try:
        with httpx.Client(timeout=25.0) as client:
            if platform == "telegram":
                if not target_id:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="Telegram channel/chat ID (e.g. @mychannel or -100123456) is required in account settings.")
                if media_urls:
                    resp = client.post(
                        f"https://api.telegram.org/bot{access_token}/sendPhoto",
                        json={"chat_id": target_id, "photo": media_urls[0], "caption": caption[:1024]},
                    )
                else:
                    resp = client.post(
                        f"https://api.telegram.org/bot{access_token}/sendMessage",
                        json={"chat_id": target_id, "text": caption},
                    )
                body = resp.json()
                if resp.status_code == 200 and body.get("ok"):
                    msg_id = str(body["result"]["message_id"])
                    return AdapterResult(True, platform, data=body, external_id=msg_id)
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("description", f"Telegram API HTTP {resp.status_code}"))

            if platform == "facebook":
                if not target_id:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="Facebook Page ID is required.")
                ver = settings.META_GRAPH_API_VERSION
                payload = {"message": caption, "access_token": access_token}
                endpoint = f"https://graph.facebook.com/{ver}/{target_id}/feed"
                if media_urls:
                    endpoint = f"https://graph.facebook.com/{ver}/{target_id}/photos"
                    payload = {"caption": caption, "url": media_urls[0], "access_token": access_token}
                resp = client.post(endpoint, data=payload)
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("id"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["id"]), external_url=f"https://facebook.com/{body['id']}")
                err = body.get("error", {}).get("message", f"Facebook API HTTP {resp.status_code}")
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=err)

            if platform == "instagram":
                if not target_id:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="Instagram Business Account ID is required.")
                ver = settings.META_GRAPH_API_VERSION
                create_payload = {"caption": caption, "access_token": access_token}
                if post_format == "reel":
                    create_payload["media_type"] = "REELS"
                    create_payload["video_url"] = media_urls[0]
                else:
                    create_payload["image_url"] = media_urls[0]
                create_resp = client.post(f"https://graph.facebook.com/{ver}/{target_id}/media", data=create_payload)
                create_body = create_resp.json()
                if create_resp.status_code not in (200, 201) or not create_body.get("id"):
                    err = create_body.get("error", {}).get("message", f"Instagram container HTTP {create_resp.status_code}")
                    return AdapterResult(False, platform, data=create_body, error_code="API_ERROR", error_message=err)
                pub_resp = client.post(
                    f"https://graph.facebook.com/{ver}/{target_id}/media_publish",
                    data={"creation_id": create_body["id"], "access_token": access_token},
                )
                pub_body = pub_resp.json()
                if pub_resp.status_code in (200, 201) and pub_body.get("id"):
                    return AdapterResult(True, platform, data=pub_body, external_id=str(pub_body["id"]))
                err = pub_body.get("error", {}).get("message", f"Instagram publish HTTP {pub_resp.status_code}")
                return AdapterResult(False, platform, data=pub_body, error_code="API_ERROR", error_message=err)

            if platform == "x":
                resp = client.post(
                    "https://api.twitter.com/2/tweets",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                    json={"text": caption},
                )
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("data", {}).get("id"):
                    tid = str(body["data"]["id"])
                    return AdapterResult(True, platform, data=body, external_id=tid, external_url=f"https://x.com/i/web/status/{tid}")
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("detail") or body.get("title") or f"X API HTTP {resp.status_code}")

            if platform == "linkedin":
                if not target_id:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="LinkedIn author URN (e.g. urn:li:person:... or urn:li:organization:...) is required.")
                resp = client.post(
                    "https://api.linkedin.com/v2/ugcPosts",
                    headers={
                        "Authorization": f"Bearer {access_token}",
                        "X-Restli-Protocol-Version": "2.0.0",
                        "Content-Type": "application/json",
                    },
                    json={
                        "author": target_id,
                        "lifecycleState": "PUBLISHED",
                        "specificContent": {
                            "com.linkedin.ugc.ShareContent": {
                                "shareCommentary": {"text": caption},
                                "shareMediaCategory": "NONE",
                            }
                        },
                        "visibility": {"com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC"},
                    },
                )
                body = resp.json() if resp.content else {}
                if resp.status_code in (200, 201):
                    ext_id = str(body.get("id") or resp.headers.get("x-restli-id", ""))
                    return AdapterResult(True, platform, data=body, external_id=ext_id)
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("message", f"LinkedIn API HTTP {resp.status_code}"))

            if platform == "pinterest":
                board_id = (account.metadata_json or {}).get("board_id") or target_id
                if not board_id:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="Pinterest Board ID is required in account settings.")
                resp = client.post(
                    "https://api.pinterest.com/v5/pins",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                    json={
                        "board_id": board_id,
                        "description": caption,
                        "media_source": {"source_type": "image_url", "url": media_urls[0]},
                    },
                )
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("id"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["id"]), external_url=f"https://www.pinterest.com/pin/{body['id']}/")
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("message", f"Pinterest API HTTP {resp.status_code}"))

            if platform == "whatsapp":
                creds = get_platform_credentials(db, "whatsapp")
                phone_number_id = (account.metadata_json or {}).get("phone_number_id") or creds.get("client_id")
                recipient = target_id
                if not phone_number_id or not recipient:
                    return AdapterResult(False, platform, error_code="MISSING_TARGET_ID", error_message="WhatsApp Phone Number ID and recipient phone number (E.164) are required.")
                resp = client.post(
                    f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/{phone_number_id}/messages",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                    json={
                        "messaging_product": "whatsapp",
                        "to": recipient,
                        "type": "text",
                        "text": {"body": caption},
                    },
                )
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("messages"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["messages"][0]["id"]))
                err = body.get("error", {}).get("message", f"WhatsApp API HTTP {resp.status_code}")
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=err)

            if platform in ("tiktok", "youtube"):
                return AdapterResult(
                    False,
                    platform,
                    error_code="MEDIA_UPLOAD_REQUIRED",
                    error_message=f"{PLATFORM_SPECS[platform]['name']} direct video publishing requires a resumable binary video upload with an approved OAuth token. Configure verified {PLATFORM_SPECS[platform]['api_name']} credentials and provide a hosted video asset.",
                )

            return AdapterResult(False, platform, error_code="UNSUPPORTED_PLATFORM", error_message=f"Unsupported platform: {platform}")
    except httpx.HTTPError as exc:
        return AdapterResult(False, platform, error_code="NETWORK_ERROR", error_message=f"Network error contacting {platform} API: {exc}")


def send_platform_message(
    db: Session,
    account: Optional[SocialAccount],
    platform: str,
    recipient_id: Optional[str],
    text: str,
) -> AdapterResult:
    """Sends a customer reply through the official platform API where supported."""
    spec = PLATFORM_SPECS.get(platform)
    if not spec or not spec.get("supports_messaging"):
        return AdapterResult(
            False,
            platform,
            error_code="MESSAGING_UNSUPPORTED",
            error_message=f"Official automated messaging is not supported or permitted for {platform}.",
        )
    if not account:
        return AdapterResult(
            False,
            platform,
            error_code="NO_CONNECTED_ACCOUNT",
            error_message=f"No connected {spec['name']} account is linked to this conversation.",
        )
    token_error = _check_account_token(account)
    if token_error:
        return token_error
    if not recipient_id:
        return AdapterResult(False, platform, error_code="MISSING_RECIPIENT", error_message="External recipient/thread ID is missing.")

    access_token = decrypt_secret(account.encrypted_access_token) or ""
    try:
        with httpx.Client(timeout=20.0) as client:
            if platform == "telegram":
                resp = client.post(
                    f"https://api.telegram.org/bot{access_token}/sendMessage",
                    json={"chat_id": recipient_id, "text": text},
                )
                body = resp.json()
                if resp.status_code == 200 and body.get("ok"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["result"]["message_id"]))
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("description", "Telegram send failed"))
            if platform == "whatsapp":
                creds = get_platform_credentials(db, "whatsapp")
                phone_id = (account.metadata_json or {}).get("phone_number_id") or creds.get("client_id")
                if not phone_id:
                    return AdapterResult(False, platform, error_code="CREDENTIALS_REQUIRED", error_message="WhatsApp Phone Number ID not configured.")
                resp = client.post(
                    f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/{phone_id}/messages",
                    headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
                    json={"messaging_product": "whatsapp", "to": recipient_id, "type": "text", "text": {"body": text}},
                )
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("messages"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["messages"][0]["id"]))
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("error", {}).get("message", "WhatsApp send failed"))
            if platform in ("facebook", "instagram"):
                resp = client.post(
                    f"https://graph.facebook.com/{settings.META_GRAPH_API_VERSION}/me/messages",
                    params={"access_token": access_token},
                    json={"recipient": {"id": recipient_id}, "message": {"text": text}},
                )
                body = resp.json()
                if resp.status_code in (200, 201) and body.get("message_id"):
                    return AdapterResult(True, platform, data=body, external_id=str(body["message_id"]))
                return AdapterResult(False, platform, data=body, error_code="API_ERROR", error_message=body.get("error", {}).get("message", "Meta messaging API error"))
            return AdapterResult(
                False,
                platform,
                error_code="API_PERMISSION_REQUIRED",
                error_message=f"Direct message dispatch for {spec['name']} requires elevated official API permissions.",
            )
    except httpx.HTTPError as exc:
        return AdapterResult(False, platform, error_code="NETWORK_ERROR", error_message=str(exc))


def test_platform_connection(db: Session, platform: str) -> Dict[str, Any]:
    """Tests whether official credentials are configured and, for Telegram, validates via getMe."""
    spec = PLATFORM_SPECS.get(platform)
    if not spec:
        return {"platform": platform, "configured": False, "status": "unsupported", "message": "Unsupported platform."}
    creds = get_platform_credentials(db, platform)
    configured = is_platform_configured(db, platform)
    if not configured:
        return {
            "platform": platform,
            "configured": False,
            "status": "not_configured",
            "message": f"Missing required credentials: {', '.join(spec['required_env'])}.",
        }
    if platform == "telegram":
        try:
            with httpx.Client(timeout=10.0) as client:
                r = client.get(f"https://api.telegram.org/bot{creds['client_id']}/getMe")
                data = r.json()
                if r.status_code == 200 and data.get("ok"):
                    bot_user = data["result"].get("username")
                    return {"platform": platform, "configured": True, "status": "connected", "message": f"Verified Telegram Bot @{bot_user}."}
                return {"platform": platform, "configured": True, "status": "error", "message": data.get("description", "Invalid Telegram Bot Token.")}
        except httpx.HTTPError as exc:
            return {"platform": platform, "configured": True, "status": "error", "message": f"Network error: {exc}"}

    return {
        "platform": platform,
        "configured": True,
        "status": "ready_for_oauth",
        "message": f"{spec['name']} app credentials are configured. Connect individual accounts via OAuth 2.0 in Social Account Manager.",
    }
