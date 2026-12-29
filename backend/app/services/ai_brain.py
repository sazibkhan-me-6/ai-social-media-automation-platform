from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

from openai import OpenAI
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.security import decrypt_secret
from app.models import AIBrainConfig, AIUsageLog, Client


@dataclass
class AIResponse:
    success: bool
    content: str = ""
    structured: Dict[str, Any] = field(default_factory=dict)
    provider: str = "openai"
    model: str = "gpt-4o-mini"
    total_tokens: int = 0
    error: Optional[str] = None


class AIBrainService:
    """
    Modular AI Automation Brain.
    Supports OpenAI and OpenAI-compatible providers (Anthropic/Gemini/local endpoints via custom base URL).
    Never fabricates AI API calls when credentials are missing.
    """

    def resolve_config(self, db: Session, client_id: Optional[int] = None) -> Dict[str, Any]:
        cfg: Optional[AIBrainConfig] = None
        if client_id is not None:
            cfg = db.query(AIBrainConfig).filter(AIBrainConfig.client_id == client_id).first()
        if not cfg:
            cfg = db.query(AIBrainConfig).filter(AIBrainConfig.client_id.is_(None)).first()

        provider = cfg.provider if cfg else settings.AI_DEFAULT_PROVIDER
        text_model = cfg.text_model if cfg else settings.OPENAI_DEFAULT_MODEL
        image_model = cfg.image_model if cfg else settings.OPENAI_IMAGE_MODEL
        api_key = decrypt_secret(cfg.encrypted_api_key) if cfg and cfg.encrypted_api_key else None
        base_url = cfg.custom_base_url if cfg and cfg.custom_base_url else (settings.AI_CUSTOM_BASE_URL or None)
        temperature = cfg.temperature if cfg else 0.7
        max_tokens = cfg.max_tokens if cfg else 1200
        system_prompt = cfg.system_prompt if cfg and cfg.system_prompt else (
            "You are an expert Social Media Automation AI strategist. Produce accurate, high-converting, platform-compliant social media content and analysis."
        )
        business_knowledge = cfg.business_knowledge if cfg and cfg.business_knowledge else ""

        if not api_key:
            if provider == "openai":
                api_key = settings.OPENAI_API_KEY
            elif provider == "anthropic":
                api_key = settings.ANTHROPIC_API_KEY
            elif provider == "gemini":
                api_key = settings.GEMINI_API_KEY
            else:
                api_key = settings.OPENAI_API_KEY

        if client_id is not None:
            client_obj = db.query(Client).filter(Client.id == client_id).first()
            if client_obj:
                extra_kb = []
                if client_obj.business_info:
                    extra_kb.append(f"Client Business Info: {client_obj.business_info}")
                if client_obj.ai_instructions:
                    extra_kb.append(f"Client AI Instructions: {client_obj.ai_instructions}")
                if client_obj.brand_voice:
                    extra_kb.append(f"Brand Voice: {client_obj.brand_voice}")
                if extra_kb:
                    business_knowledge = (business_knowledge + "\n" + "\n".join(extra_kb)).strip()

        return {
            "provider": provider,
            "text_model": text_model,
            "image_model": image_model,
            "api_key": api_key or "",
            "base_url": base_url,
            "temperature": temperature,
            "max_tokens": max_tokens,
            "system_prompt": system_prompt,
            "business_knowledge": business_knowledge,
            "configured": bool(api_key),
        }

    def _log_usage(
        self,
        db: Session,
        client_id: Optional[int],
        provider: str,
        model: str,
        task_type: str,
        prompt_tokens: int = 0,
        completion_tokens: int = 0,
        status: str = "success",
        error_message: Optional[str] = None,
    ) -> None:
        log = AIUsageLog(
            client_id=client_id,
            provider=provider,
            model=model,
            task_type=task_type,
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
            status=status,
            error_message=error_message,
        )
        db.add(log)
        db.commit()

    def chat_completion(
        self,
        db: Session,
        task_type: str,
        user_prompt: str,
        client_id: Optional[int] = None,
        json_mode: bool = False,
        extra_system: str = "",
    ) -> AIResponse:
        cfg = self.resolve_config(db, client_id)
        if not cfg["configured"]:
            msg = (
                f"AI provider '{cfg['provider']}' is not configured. "
                "Please add your OpenAI (or compatible) API key in AI Brain Settings or .env to run live AI generation."
            )
            self._log_usage(db, client_id, cfg["provider"], cfg["text_model"], task_type, status="unconfigured", error_message=msg)
            return AIResponse(success=False, provider=cfg["provider"], model=cfg["text_model"], error=msg)

        sys_parts = [cfg["system_prompt"]]
        if cfg["business_knowledge"]:
            sys_parts.append(f"Business Knowledge:\n{cfg['business_knowledge']}")
        if extra_system:
            sys_parts.append(extra_system)
        system_message = "\n\n".join(sys_parts)

        try:
            client_kwargs: Dict[str, Any] = {"api_key": cfg["api_key"]}
            if cfg["base_url"]:
                client_kwargs["base_url"] = cfg["base_url"]
            client = OpenAI(**client_kwargs)

            req_kwargs: Dict[str, Any] = {
                "model": cfg["text_model"],
                "messages": [
                    {"role": "system", "content": system_message},
                    {"role": "user", "content": user_prompt},
                ],
                "temperature": cfg["temperature"],
                "max_tokens": cfg["max_tokens"],
            }
            if json_mode:
                req_kwargs["response_format"] = {"type": "json_object"}

            completion = client.chat.completions.create(**req_kwargs)
            content = completion.choices[0].message.content or ""
            usage = completion.usage
            p_tok = usage.prompt_tokens if usage else 0
            c_tok = usage.completion_tokens if usage else 0

            self._log_usage(db, client_id, cfg["provider"], cfg["text_model"], task_type, p_tok, c_tok, status="success")
            structured: Dict[str, Any] = {}
            if json_mode:
                try:
                    structured = json.loads(content)
                except json.JSONDecodeError:
                    structured = {"raw": content}

            return AIResponse(
                success=True,
                content=content,
                structured=structured,
                provider=cfg["provider"],
                model=cfg["text_model"],
                total_tokens=p_tok + c_tok,
            )
        except Exception as exc:
            err_str = str(exc)
            self._log_usage(db, client_id, cfg["provider"], cfg["text_model"], task_type, status="error", error_message=err_str)
            return AIResponse(success=False, provider=cfg["provider"], model=cfg["text_model"], error=err_str)

    def generate_image(
        self,
        db: Session,
        prompt: str,
        size: str = "1024x1024",
        client_id: Optional[int] = None,
    ) -> AIResponse:
        cfg = self.resolve_config(db, client_id)
        if not cfg["configured"]:
            msg = "AI image generation requires an OpenAI API key configured in AI Brain Settings or .env."
            self._log_usage(db, client_id, cfg["provider"], cfg["image_model"], "image_generation", status="unconfigured", error_message=msg)
            return AIResponse(success=False, provider=cfg["provider"], model=cfg["image_model"], error=msg)

        try:
            client_kwargs: Dict[str, Any] = {"api_key": cfg["api_key"]}
            if cfg["base_url"]:
                client_kwargs["base_url"] = cfg["base_url"]
            client = OpenAI(**client_kwargs)
            result = client.images.generate(
                model=cfg["image_model"],
                prompt=prompt,
                size=size,
                n=1,
            )
            image_url = result.data[0].url or ""
            revised = getattr(result.data[0], "revised_prompt", prompt)
            self._log_usage(db, client_id, cfg["provider"], cfg["image_model"], "image_generation", status="success")
            return AIResponse(
                success=True,
                content=image_url,
                structured={"image_url": image_url, "revised_prompt": revised},
                provider=cfg["provider"],
                model=cfg["image_model"],
            )
        except Exception as exc:
            err_str = str(exc)
            self._log_usage(db, client_id, cfg["provider"], cfg["image_model"], "image_generation", status="error", error_message=err_str)
            return AIResponse(success=False, provider=cfg["provider"], model=cfg["image_model"], error=err_str)


ai_brain = AIBrainService()
