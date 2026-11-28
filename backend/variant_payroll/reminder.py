"""Daily attendance reminder for site foremen.

A light in-process loop (started from ``on_startup``) wakes every few minutes and,
for each project with payroll settings and a foreman:

* evening: once the local time passes ``reminder_time`` on a working day and the
  day's sheet is not submitted, notify the foreman;
* morning: once the local time passes ``morning_reminder_time``, if the previous
  working day's sheet is still missing, notify the foreman again.

Each reminder is written to ``oe_vpay_reminder`` before it is sent, under a
unique constraint, so restarts or a second process never send it twice.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

logger = logging.getLogger(__name__)

CHECK_EVERY_SECONDS = 300
_task: asyncio.Task | None = None


def _hhmm(value: str) -> tuple[int, int]:
    h, m = value.split(":")
    return int(h), int(m)


async def run_once(now_utc: datetime | None = None) -> int:
    """One pass over all projects. Returns the number of reminders sent."""
    import app.modules.contacts.models  # noqa: F401  - make sure FK targets are registered
    import app.modules.projects.models  # noqa: F401
    import app.modules.users.models  # noqa: F401
    from app.database import async_session_factory
    from app.modules.variant_payroll import payroll_math as pm
    from app.modules.variant_payroll.models import PayrollSettings, ReminderLog
    from app.modules.variant_payroll.service import PayrollService

    sent = 0
    now_utc = now_utc or datetime.now(ZoneInfo("UTC"))
    async with async_session_factory() as session:
        rows = (
            await session.execute(
                select(PayrollSettings).where(
                    PayrollSettings.reminder_enabled.is_(True), PayrollSettings.foreman_user_id.is_not(None)
                )
            )
        ).scalars().all()
        from types import SimpleNamespace

        targets = [
            (
                st.project_id,
                SimpleNamespace(
                    project_id=st.project_id,
                    foreman_user_id=st.foreman_user_id,
                    timezone=st.timezone,
                    weekend_days=st.weekend_days,
                    reminder_time=st.reminder_time,
                    morning_reminder_time=st.morning_reminder_time,
                ),
            )
            for st in rows
        ]
        for project_id, st in targets:
            try:
                tz = ZoneInfo(st.timezone or "Africa/Djibouti")
                local = now_utc.astimezone(tz)
                today = local.date()
                weekend = pm.parse_weekend(st.weekend_days)
                svc = PayrollService(session)
                settings = await svc.get_settings(st.project_id)
                due: list[tuple[str, date]] = []
                if pm.is_working_day(today, weekend) and (local.hour, local.minute) >= _hhmm(st.reminder_time):
                    due.append(("evening", today))
                if (local.hour, local.minute) >= _hhmm(st.morning_reminder_time):
                    prev = today - timedelta(days=1)
                    while not pm.is_working_day(prev, weekend):
                        prev -= timedelta(days=1)
                    due.append(("morning", prev))
                for kind, day in due:
                    missing = await svc.missing_days(st.project_id, settings, day, lookback=1)
                    if day not in missing:
                        continue
                    exists = (
                        await session.execute(
                            select(ReminderLog.id).where(
                                ReminderLog.project_id == st.project_id,
                                ReminderLog.reminder_date == day,
                                ReminderLog.kind == kind,
                            )
                        )
                    ).first()
                    if exists:
                        continue
                    try:
                        async with session.begin_nested():
                            session.add(ReminderLog(project_id=st.project_id, reminder_date=day, kind=kind))
                    except IntegrityError:
                        continue
                    await _notify(session, st.foreman_user_id, st.project_id, day, kind)
                    sent += 1
                await session.commit()
            except Exception:
                await session.rollback()
                logger.exception("variant_payroll reminder failed for project %s", project_id)
    return sent


async def _notify(session, user_id, project_id, day: date, kind: str) -> None:
    from app.modules.notifications.service import NotificationService
    from app.modules.projects.models import Project

    project = await session.get(Project, project_id)
    await NotificationService(session).notify_users(
        [user_id],
        "task_assigned",
        "variant_payroll.notify.attendance_title",
        body_key="variant_payroll.notify.attendance_body"
        if kind == "evening"
        else "variant_payroll.notify.attendance_late_body",
        body_context={"project": project.name if project else "", "date": day.isoformat()},
        entity_type="variant_payroll_sheet",
        entity_id=str(project_id),
            metadata={"date": day.isoformat()},
        action_url=f"/monthly-payroll?project={project_id}&date={day.isoformat()}&tab=attendance",
    )


async def _loop() -> None:
    await asyncio.sleep(60)  # let the app finish booting
    while True:
        try:
            n = await run_once()
            if n:
                logger.info("variant_payroll: sent %d attendance reminder(s)", n)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("variant_payroll reminder loop error")
        await asyncio.sleep(CHECK_EVERY_SECONDS)


def start() -> None:
    global _task
    if _task is not None and not _task.done():
        return
    try:
        _task = asyncio.get_running_loop().create_task(_loop(), name="variant_payroll_reminders")
    except RuntimeError:
        logger.warning("variant_payroll: no running loop, reminders not started")
