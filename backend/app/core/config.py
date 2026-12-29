from __future__ import annotations

import base64
import hashlib
import os
from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT_DIR = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=[str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")],
        env_file_encoding="utf-8",
        extra="ignore",
    )

    APP_NAME: str = "AI Social Media Automation Platform"
    APP_ENV: str = "development"
    DEBUG: bool = True
    SECRET_KEY: str = "dev-secret-key-change-in-production-64-chars-minimum-entropy"
    ENCRYPTION_KEY: str = ""
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 720
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,app://."

    DEFAULT_ADMIN_EMAIL: str = "admin@socialauto.local"
    DEFAULT_ADMIN_PASSWORD: str = "Admin@123456"
    DEFAULT_ADMIN_NAME: str = "Super Administrator"

    DATABASE_URL: str = (
        "sqlite:////tmp/social_automation.db"
        if os.environ.get("VERCEL")
        else f"sqlite:///{(BACKEND_DIR / 'data' / 'social_automation.db').as_posix()}"
    )

    REDIS_URL: str = "redis://localhost:6379/0"
    CELERY_BROKER_URL: str = "redis://localhost:6379/0"
    CELERY_RESULT_BACKEND: str = "redis://localhost:6379/1"
    ENABLE_LOCAL_SCHEDULER: bool = not bool(os.environ.get("VERCEL"))

    # AI Brain
    AI_DEFAULT_PROVIDER: str = "openai"
    OPENAI_API_KEY: str = ""
    OPENAI_DEFAULT_MODEL: str = "gpt-4o-mini"
    OPENAI_IMAGE_MODEL: str = "dall-e-3"
    ANTHROPIC_API_KEY: str = ""
    GEMINI_API_KEY: str = ""
    AI_CUSTOM_BASE_URL: str = ""

    # OAuth & Official Platform APIs
    OAUTH_REDIRECT_BASE_URL: str = "http://localhost:8000/api/v1/social-accounts/oauth/callback"

    META_APP_ID: str = ""
    META_APP_SECRET: str = ""
    META_GRAPH_API_VERSION: str = "v21.0"

    TIKTOK_CLIENT_KEY: str = ""
    TIKTOK_CLIENT_SECRET: str = ""

    YOUTUBE_CLIENT_ID: str = ""
    YOUTUBE_CLIENT_SECRET: str = ""

    LINKEDIN_CLIENT_ID: str = ""
    LINKEDIN_CLIENT_SECRET: str = ""

    X_CLIENT_ID: str = ""
    X_CLIENT_SECRET: str = ""

    PINTEREST_APP_ID: str = ""
    PINTEREST_APP_SECRET: str = ""

    TELEGRAM_BOT_TOKEN: str = ""

    WHATSAPP_ACCESS_TOKEN: str = ""
    WHATSAPP_PHONE_NUMBER_ID: str = ""
    WHATSAPP_BUSINESS_ACCOUNT_ID: str = ""
    WHATSAPP_VERIFY_TOKEN: str = ""

    @property
    def cors_origins_list(self) -> List[str]:
        return [o.strip() for o in self.CORS_ORIGINS.split(",") if o.strip()]

    @property
    def fernet_key(self) -> bytes:
        if self.ENCRYPTION_KEY:
            raw = self.ENCRYPTION_KEY.encode("utf-8")
            try:
                if len(base64.urlsafe_b64decode(raw)) == 32:
                    return raw
            except Exception:
                pass
        digest = hashlib.sha256(self.SECRET_KEY.encode("utf-8")).digest()
        return base64.urlsafe_b64encode(digest)


@lru_cache()
def get_settings() -> Settings:
    if not os.environ.get("VERCEL"):
        data_dir = BACKEND_DIR / "data"
        os.makedirs(data_dir, exist_ok=True)
    return Settings()


settings = get_settings()
