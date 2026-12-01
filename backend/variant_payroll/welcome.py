"""Welcome email for users an admin creates in the app.

The upstream "Invite user" only creates the account. This sends the new user
the app's address and a "set your password" link (a normal password-reset
token, valid for three days), so the admin never has to pass a password on.
"""

from __future__ import annotations

import asyncio
import logging
import uuid
from datetime import UTC, datetime, timedelta

logger = logging.getLogger(__name__)
WELCOME_TOKEN_HOURS = 72
_TASKS: set = set()


def _token(user, settings) -> str:
    from app.core.jwt_keys import encode_jwt

    now = datetime.now(UTC)
    payload = {
        "iss": "openconstructionerp",
        "sub": str(user.id),
        "email": user.email,
        "iat": now,
        "exp": now + timedelta(hours=WELCOME_TOKEN_HOURS),
        "type": "reset",
        "jti": uuid.uuid4().hex,
    }
    return encode_jwt(payload, settings)


def _html(name: str, email: str, base: str, link: str, role: str) -> str:
    role_ar = {"admin": "مدير النظام", "manager": "مدير", "editor": "محرّر", "viewer": "مشاهد"}.get(role, role)
    btn = (
        "display:inline-block;background:#2563eb;color:#fff;padding:12px 22px;border-radius:8px;"
        "text-decoration:none;font-weight:bold"
    )
    return f"""
<div dir="rtl" style="font-family:Tahoma,Arial,sans-serif;font-size:15px;color:#111;max-width:560px">
  <h2 style="margin:0 0 12px">أهلاً {name}</h2>
  <p>أُنشئ لك حساب في نظام إدارة المشاريع لدى Variant بصلاحية <b>{role_ar}</b>.</p>
  <p>بريدك للدخول: <b dir="ltr">{email}</b></p>
  <p>اضغط الزر لتختار كلمة المرور الخاصة بك (الرابط صالح لمدة 3 أيام):</p>
  <p><a href="{link}" style="{btn}">اختر كلمة المرور</a></p>
  <p>بعدها ادخل دائماً من: <a href="{base}" dir="ltr">{base}</a></p>
  <hr style="border:none;border-top:1px solid #ddd;margin:20px 0">
  <div dir="ltr" style="text-align:left">
    <p>Hello {name}, an account was created for you on the Variant project system ({role}).</p>
    <p>Sign-in email: <b>{email}</b></p>
    <p><a href="{link}" style="{btn}">Choose your password</a> (link valid for 3 days)</p>
    <p>Then sign in at <a href="{base}">{base}</a></p>
  </div>
</div>"""


async def send_welcome(user_id: str, *, delay: float = 3, any_user: bool = False) -> str:
    # Let the creating request commit, and keep the token's issue time after
    # the account's password timestamp so the link is accepted.
    if delay:
        await asyncio.sleep(delay)
    from app.config import get_settings
    from app.core.email import EmailMessage, get_email_service
    from app.database import async_session_factory
    from app.modules.users.models import User

    s = get_settings()
    if s.email_backend != "smtp" or not s.smtp_host:
        logger.info("variant_payroll: welcome email skipped (email not set up)")
        return "email not set up"
    async with async_session_factory() as session:
        user = await session.get(User, uuid.UUID(user_id))
        if user is None or not user.is_active:
            return "user not found"
        reg = ((user.metadata_ or {}).get("registration") or {}) if hasattr(user, "metadata_") else {}
        if not any_user and reg.get("created_by") != "admin":
            return "not created by admin"
        base = s.resolved_frontend_url.rstrip("/")
        if not base.startswith("http"):
            logger.warning("variant_payroll: welcome email skipped - app address not set")
            return "app address not set"
        link = f"{base}/auth/reset?token={_token(user, s)}"
        name = user.full_name or user.email.split("@", 1)[0]
        result = await get_email_service().send(
            EmailMessage(
                to=user.email,
                subject="حسابك في نظام Variant / Your Variant account",
                html_body=_html(name, user.email, base, link, user.role),
                tags=["variant_welcome"],
            )
        )
        logger.info("variant_payroll: welcome email to %s: %s", user.email, getattr(result, "reason", ""))
        return "sent" if getattr(result, "ok", False) else (getattr(result, "reason", "") or "failed")


async def on_user_created(event) -> None:
    data = getattr(event, "data", None) or {}
    if data.get("registration_mode") != "admin_create" or not data.get("user_id"):
        return
    async def run() -> None:
        try:
            await send_welcome(data["user_id"])
        except Exception:  # noqa: BLE001 - never break account creation
            logger.exception("variant_payroll: welcome email failed")

    task = asyncio.create_task(run())
    _TASKS.add(task)
    task.add_done_callback(_TASKS.discard)


def register() -> None:
    from app.core.events import event_bus

    event_bus.subscribe("users.user.created", on_user_created)
