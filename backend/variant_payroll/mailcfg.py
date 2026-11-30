"""Outbound email (password recovery, notifications) configured from the app.

The upstream app reads its SMTP settings from environment variables only, so
an office without server access cannot switch email on. This keeps the same
settings in our own table, entered by an admin on a page, and applies them to
the running app's settings object (one process) at startup and on save.
"""

from __future__ import annotations

import base64
import hashlib
import logging

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll.models import MailConfig

logger = logging.getLogger(__name__)


def _fernet():
    from cryptography.fernet import Fernet

    from app.config import get_settings

    key = hashlib.sha256(("variant-mail:" + get_settings().jwt_secret).encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(plain: str) -> str:
    return _fernet().encrypt(plain.encode()).decode()


def decrypt(token: str | None) -> str:
    if not token:
        return ""
    try:
        return _fernet().decrypt(token.encode()).decode()
    except Exception:  # noqa: BLE001 - key changed or data damaged
        logger.warning("variant_payroll: stored mail password could not be decrypted")
        return ""


def apply(cfg: MailConfig | None) -> None:
    """Point the running app's email at these settings (or leave env settings alone)."""
    from app.config import get_settings
    from app.core.email.service import reset_email_service_cache

    if cfg is None or not cfg.enabled or not cfg.host:
        return
    s = get_settings()
    try:
        object.__setattr__(s, "email_backend", "smtp")
        object.__setattr__(s, "smtp_host", cfg.host.strip())
        object.__setattr__(s, "smtp_port", int(cfg.port or 587))
        object.__setattr__(s, "smtp_user", (cfg.username or "").strip())
        object.__setattr__(s, "smtp_password", decrypt(cfg.password_enc))
        object.__setattr__(s, "smtp_from", (cfg.from_addr or cfg.username or "").strip())
        object.__setattr__(s, "smtp_tls", True)
        if cfg.frontend_url:
            object.__setattr__(s, "frontend_url", cfg.frontend_url.strip().rstrip("/"))
    finally:
        reset_email_service_cache()
    logger.info("variant_payroll: outbound email set to %s:%s as %s", cfg.host, cfg.port, cfg.from_addr)


async def load(session: AsyncSession) -> MailConfig | None:
    return (await session.execute(select(MailConfig).limit(1))).scalars().first()


async def apply_from_db() -> None:
    from app.database import async_session_factory

    try:
        async with async_session_factory() as session:
            apply(await load(session))
    except Exception:  # noqa: BLE001 - table may not exist on the very first start
        logger.info("variant_payroll: no stored mail settings applied")


async def save(session: AsyncSession, data: dict, user_id: str) -> MailConfig:
    cfg = await load(session)
    if cfg is None:
        cfg = MailConfig()
        session.add(cfg)
    cfg.host = (data.get("host") or "").strip()
    cfg.port = int(data.get("port") or 587)
    cfg.username = (data.get("username") or "").strip()
    cfg.from_addr = (data.get("from_addr") or "").strip()
    cfg.frontend_url = (data.get("frontend_url") or "").strip() or None
    cfg.enabled = bool(data.get("enabled", True))
    pw = data.get("password")
    if pw:  # empty = keep the stored one
        cfg.password_enc = encrypt(pw)
    cfg.updated_by = user_id
    await session.flush()
    return cfg


def public(cfg: MailConfig | None) -> dict:
    from app.config import get_settings

    s = get_settings()
    return {
        "host": cfg.host if cfg else "",
        "port": cfg.port if cfg else 587,
        "username": cfg.username if cfg else "",
        "from_addr": cfg.from_addr if cfg else "",
        "frontend_url": (cfg.frontend_url if cfg else None) or "",
        "enabled": cfg.enabled if cfg else False,
        "has_password": bool(cfg and cfg.password_enc),
        "active_backend": s.email_backend,
        "active_host": s.smtp_host,
        "reset_link_base": s.resolved_frontend_url,
    }
