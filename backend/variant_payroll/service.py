"""Business logic for the Variant monthly payroll module."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import and_, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import (
    Assignment,
    AttendanceLine,
    AttendanceSheet,
    PayrollSettings,
    Worker,
    WorkerTemplate,
)
from app.modules.variant_payroll.schemas import (
    LineOut,
    MonthOut,
    SettingsIn,
    SettingsOut,
    SheetIn,
    SheetOut,
    SheetSummary,
    TemplateIn,
    TransferIn,
    WorkerCreate,
    WorkerMonthOut,
    WorkerUpdate,
)

logger = logging.getLogger(__name__)

MANAGER_ROLES = {"admin", "manager"}


def _now() -> datetime:
    return datetime.now(UTC)


class PayrollService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # ── settings ────────────────────────────────────────────────────────────

    async def _settings_row(self, project_id: uuid.UUID) -> PayrollSettings | None:
        res = await self.session.execute(select(PayrollSettings).where(PayrollSettings.project_id == project_id))
        return res.scalar_one_or_none()

    async def get_settings(self, project_id: uuid.UUID) -> SettingsOut:
        row = await self._settings_row(project_id)
        if row is None:
            return SettingsOut(project_id=project_id, saved=False)
        return SettingsOut(
            project_id=project_id,
            saved=True,
            foreman_user_id=row.foreman_user_id,
            approver_user_id=row.approver_user_id,
            reminder_enabled=row.reminder_enabled,
            reminder_time=row.reminder_time,
            morning_reminder_time=row.morning_reminder_time,
            timezone=row.timezone,
            day_divisor=row.day_divisor,
            weekend_days=row.weekend_days,
            currency_code=row.currency_code,
            cnss_employee_rate=row.cnss_employee_rate,
            cnss_employer_rate=row.cnss_employer_rate,
            leave_days_per_month=row.leave_days_per_month,
        )

    async def save_settings(self, project_id: uuid.UUID, data: SettingsIn) -> SettingsOut:
        row = await self._settings_row(project_id)
        if row is None:
            row = PayrollSettings(project_id=project_id)
            self.session.add(row)
        for k, v in data.model_dump().items():
            setattr(row, k, v)
        await self.session.flush()
        return await self.get_settings(project_id)

    async def effective_settings(self, project_id: uuid.UUID) -> SettingsOut:
        return await self.get_settings(project_id)

    # ── workers ─────────────────────────────────────────────────────────────

    async def get_worker(self, worker_id: uuid.UUID) -> Worker:
        w = await self.session.get(Worker, worker_id)
        if w is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "العامل غير موجود")
        return w

    async def list_workers(self, project_id: uuid.UUID, include_inactive: bool = False) -> list[Worker]:
        q = select(Worker).where(Worker.project_id == project_id)
        if not include_inactive:
            q = q.where(Worker.active.is_(True))
        q = q.order_by(Worker.worker_type, Worker.name)
        return list((await self.session.execute(q)).scalars().all())

    async def search_workers(self, text: str, limit: int = 20) -> list[Worker]:
        q = select(Worker).where(Worker.name.ilike(f"%{text}%")).order_by(Worker.name).limit(limit)
        return list((await self.session.execute(q)).scalars().all())

    async def _ensure_contact(self, name: str, phone: str | None, user_id: str) -> uuid.UUID | None:
        try:
            from app.modules.contacts.schemas import ContactCreate
            from app.modules.contacts.service import ContactService

            contact = await ContactService(self.session).create_contact(
                ContactCreate(contact_type="internal", company_name=name, primary_phone=phone or None),
                user_id=user_id,
            )
            return contact.id
        except Exception:  # contacts must never block saving a worker
            logger.exception("variant_payroll: could not create contact for worker %s", name)
            return None

    async def create_worker(
        self, project_id: uuid.UUID, data: WorkerCreate, user_id: str, role: str
    ) -> Worker:
        if role not in MANAGER_ROLES and data.worker_type != "daily":
            # The foreman may add day labour on the spot; monthly staff and salaries are set by management.
            raise HTTPException(status.HTTP_403_FORBIDDEN, "إضافة عمال شهريين للمدير فقط")
        contact_id = data.contact_id or await self._ensure_contact(data.name, data.phone, user_id)
        start = data.start_date or date.today()
        w = Worker(
            name=data.name.strip(),
            worker_type=data.worker_type,
            monthly_salary=data.monthly_salary,
            daily_rate=data.daily_rate,
            phone=data.phone,
            trade=data.trade,
            cnss_enabled=data.cnss_enabled,
            start_date=start,
            notes=data.notes,
            leave_opening=data.leave_opening,
            contact_id=contact_id,
            project_id=project_id,
            active=True,
            created_by=user_id,
        )
        self.session.add(w)
        await self.session.flush()
        self.session.add(Assignment(worker_id=w.id, project_id=project_id, from_date=start))
        await self.session.flush()
        return w

    async def update_worker(self, worker: Worker, data: WorkerUpdate, role: str) -> Worker:
        patch = data.model_dump(exclude_unset=True)
        if patch.get("start_date", 1) is None:
            patch.pop("start_date")  # never clear the start date
        if patch.get("leave_opening", 1) is None:
            patch.pop("leave_opening")
        money_fields = {"monthly_salary", "worker_type", "cnss_enabled", "active", "end_date", "start_date",
                        "leave_opening"}
        if role not in MANAGER_ROLES and money_fields & set(patch):
            if not (set(patch) <= {"daily_rate", "phone", "trade", "notes", "name"} and worker.worker_type == "daily"):
                raise HTTPException(status.HTTP_403_FORBIDDEN, "تعديل الراتب للمدير فقط")
        for k, v in patch.items():
            setattr(worker, k, v)
        if patch.get("start_date"):
            # The first assignment on the books starts on the start date.
            first = (
                await self.session.execute(
                    select(Assignment).where(Assignment.worker_id == worker.id).order_by(Assignment.from_date).limit(1)
                )
            ).scalar_one_or_none()
            if first is not None:
                if first.to_date and patch["start_date"] > first.to_date:
                    raise HTTPException(422, "تاريخ البدء بعد نهاية أول تعيين للعامل")
                first.from_date = patch["start_date"]
        if patch.get("active") is False and worker.end_date is None:
            worker.end_date = date.today()
        if patch.get("active") is False or "end_date" in patch:
            # Close the open assignment at the end date.
            res = await self.session.execute(
                select(Assignment).where(Assignment.worker_id == worker.id, Assignment.to_date.is_(None))
            )
            for a in res.scalars().all():
                if worker.end_date:
                    a.to_date = worker.end_date
        if patch.get("active") is True:
            worker.end_date = None
            res = await self.session.execute(
                select(Assignment)
                .where(Assignment.worker_id == worker.id, Assignment.project_id == worker.project_id)
                .order_by(Assignment.from_date.desc())
            )
            last = res.scalars().first()
            if last is not None:
                last.to_date = None
        await self.session.flush()
        return worker

    async def transfer(self, worker: Worker, data: TransferIn) -> Worker:
        if worker.project_id == data.to_project_id:
            raise HTTPException(status.HTTP_409_CONFLICT, "العامل موجود في هذا المشروع أصلاً")
        res = await self.session.execute(
            select(Assignment).where(Assignment.worker_id == worker.id, Assignment.to_date.is_(None))
        )
        for a in res.scalars().all():
            if a.from_date >= data.transfer_date:
                raise HTTPException(
                    status.HTTP_409_CONFLICT, "Transfer date must be after the current assignment start"
                )
            a.to_date = data.transfer_date - timedelta(days=1)
        self.session.add(
            Assignment(
                worker_id=worker.id, project_id=data.to_project_id, from_date=data.transfer_date, note=data.note
            )
        )
        worker.project_id = data.to_project_id
        await self.session.flush()
        return worker

    async def assignments(self, worker_id: uuid.UUID) -> list[tuple[Assignment, str]]:
        from app.modules.projects.models import Project

        res = await self.session.execute(
            select(Assignment, Project.name)
            .join(Project, Project.id == Assignment.project_id)
            .where(Assignment.worker_id == worker_id)
            .order_by(Assignment.from_date)
        )
        return [(a, n) for a, n in res.all()]

    async def workers_on(self, project_id: uuid.UUID, start: date, end: date) -> list[tuple[Worker, Assignment]]:
        """Worker/assignment pairs overlapping [start, end] on a project."""
        res = await self.session.execute(
            select(Worker, Assignment)
            .join(Assignment, Assignment.worker_id == Worker.id)
            .where(
                Assignment.project_id == project_id,
                Assignment.from_date <= end,
                or_(Assignment.to_date.is_(None), Assignment.to_date >= start),
            )
            .order_by(Worker.worker_type, Worker.name)
        )
        return [(w, a) for w, a in res.all()]

    # ── attendance ──────────────────────────────────────────────────────────

    async def _sheet(self, project_id: uuid.UUID, day: date) -> AttendanceSheet | None:
        res = await self.session.execute(
            select(AttendanceSheet).where(AttendanceSheet.project_id == project_id, AttendanceSheet.work_date == day)
        )
        return res.scalar_one_or_none()

    async def _user_names(self, ids: set[str]) -> dict[str, str]:
        ids = {i for i in ids if i}
        if not ids:
            return {}
        from app.modules.users.models import User

        uuids = []
        for i in ids:
            try:
                uuids.append(uuid.UUID(str(i)))
            except ValueError:
                continue
        res = await self.session.execute(select(User.id, User.full_name, User.email).where(User.id.in_(uuids)))
        return {str(i): (n or e) for i, n, e in res.all()}

    def _can_approve(self, settings: SettingsOut, user_id: str, role: str) -> bool:
        return role in MANAGER_ROLES or (
            settings.approver_user_id is not None and str(settings.approver_user_id) == str(user_id)
        )

    async def get_sheet(self, project_id: uuid.UUID, day: date, user_id: str, role: str) -> SheetOut:
        settings = await self.effective_settings(project_id)
        weekend = pm.parse_weekend(settings.weekend_days)
        sheet = await self._sheet(project_id, day)
        on_site = [
            (w, a)
            for w, a in await self.workers_on(project_id, day, day)
            if w.active or (w.end_date is not None and w.end_date >= day)
        ]
        recorded = {ln.worker_id: ln for ln in (sheet.lines if sheet else [])}
        workers = {w.id: w for w, _ in on_site}
        # Workers recorded on the sheet but since moved away still show.
        missing_ids = [wid for wid in recorded if wid not in workers]
        if missing_ids:
            res = await self.session.execute(select(Worker).where(Worker.id.in_(missing_ids)))
            for w in res.scalars().all():
                workers[w.id] = w
        lines: list[LineOut] = []
        for w in sorted(workers.values(), key=lambda x: (x.worker_type != "monthly_fixed", x.worker_type, x.name)):
            ln = recorded.get(w.id)
            if ln is not None:
                lines.append(
                    LineOut(
                        worker_id=w.id,
                        worker_name=w.name,
                        worker_type=w.worker_type,
                        trade=w.trade,
                        status=ln.status,
                        day_wage=ln.day_wage,
                        paid_amount=ln.paid_amount,
                        notes=ln.notes,
                        recorded=True,
                    )
                )
            else:
                lines.append(
                    LineOut(
                        worker_id=w.id,
                        worker_name=w.name,
                        worker_type=w.worker_type,
                        trade=w.trade,
                        status="present",
                        day_wage=w.daily_rate if w.worker_type == "daily" else Decimal("0"),
                        paid_amount=Decimal("0"),
                        recorded=False,
                    )
                )
        names = await self._user_names({sheet.submitted_by or "", sheet.approved_by or ""} if sheet else set())
        out = SheetOut(
            project_id=project_id,
            work_date=day,
            is_working_day=pm.is_working_day(day, weekend),
            saved=sheet is not None,
            status=sheet.status if sheet else "draft",
            notes=sheet.notes if sheet else None,
            submitted_by_name=names.get(sheet.submitted_by or "") if sheet else None,
            submitted_at=sheet.submitted_at if sheet else None,
            approved_by_name=names.get(sheet.approved_by or "") if sheet else None,
            approved_at=sheet.approved_at if sheet else None,
            lines=lines,
            can_edit=not (sheet and sheet.status == "approved") or role in MANAGER_ROLES,
            can_approve=self._can_approve(settings, user_id, role) and bool(sheet) and sheet.status != "approved",
        )
        self._totals(out, [ln for ln in lines if ln.recorded] if sheet else [])
        return out

    @staticmethod
    def _totals(out: SheetOut | SheetSummary, lines: list) -> None:
        present = Decimal("0")
        absent = 0
        wages = Decimal("0")
        paid = Decimal("0")
        for ln in lines:
            w = pm.STATUS_WEIGHT.get(ln.status, Decimal("0"))
            if ln.status in ("present", "half"):
                present += w
            if ln.status == "absent":
                absent += 1
            if getattr(ln, "worker_type", "") == "daily":
                wages += pm.money(Decimal(ln.day_wage) * w)
            paid += Decimal(ln.paid_amount)
        out.present = present
        out.absent = absent
        out.day_wages = pm.money(wages)
        out.paid_total = pm.money(paid)

    async def save_sheet(
        self, project_id: uuid.UUID, day: date, data: SheetIn, user_id: str, role: str
    ) -> AttendanceSheet:
        settings = await self.effective_settings(project_id)
        if day > date.today() + timedelta(days=1):
            raise HTTPException(422, "لا يمكن تسجيل حضور لتاريخ في المستقبل")
        from app.modules.variant_payroll.models import PayRun

        closed = (
            await self.session.execute(
                select(PayRun.id).where(PayRun.project_id == project_id, PayRun.month == day.strftime("%Y-%m"))
            )
        ).first()
        if closed:
            raise HTTPException(status.HTTP_409_CONFLICT, "رواتب هذا الشهر مقفلة، أعد فتحها أولاً")
        sheet = await self._sheet(project_id, day)
        if sheet is not None and sheet.status == "approved" and role not in MANAGER_ROLES:
            raise HTTPException(status.HTTP_409_CONFLICT, "كشف هذا اليوم معتمد، اطلب من المهندس إعادة فتحه")
        allowed = {w.id for w, _ in await self.workers_on(project_id, day, day)}
        bad = [ln.worker_id for ln in data.lines if ln.worker_id not in allowed]
        if bad:
            raise HTTPException(422, "بعض العمال لم يكونوا على هذا المشروع في ذلك اليوم")
        if sheet is None:
            sheet = AttendanceSheet(project_id=project_id, work_date=day, status="draft", lines=[])
            self.session.add(sheet)
            await self.session.flush()
        by_worker = {ln.worker_id: ln for ln in sheet.lines}
        workers = {}
        if data.lines:
            res = await self.session.execute(select(Worker).where(Worker.id.in_([ln.worker_id for ln in data.lines])))
            workers = {w.id: w for w in res.scalars().all()}
        for item in data.lines:
            w = workers.get(item.worker_id)
            wage = item.day_wage if (w and w.worker_type == "daily") else Decimal("0")
            ln = by_worker.get(item.worker_id)
            if ln is None:
                ln = AttendanceLine(sheet_id=sheet.id, worker_id=item.worker_id)
                sheet.lines.append(ln)
            ln.status = item.status
            ln.day_wage = pm.money(wage)
            ln.paid_amount = pm.money(item.paid_amount)
            ln.notes = item.notes
            # Remember a day worker's latest agreed rate for next time.
            if w and w.worker_type == "daily" and item.day_wage > 0 and w.daily_rate != item.day_wage:
                w.daily_rate = item.day_wage
        sheet.notes = data.notes
        if data.submit:
            sheet.status = "submitted" if sheet.status != "approved" else "approved"
            sheet.submitted_by = user_id
            sheet.submitted_at = _now()
        await self.session.flush()
        if data.submit and sheet.status == "submitted":
            await self._notify_approver(settings, project_id, day, user_id)
        return sheet

    async def _notify_approver(self, settings: SettingsOut, project_id: uuid.UUID, day: date, by: str) -> None:
        if settings.approver_user_id is None or str(settings.approver_user_id) == str(by):
            return
        try:
            from app.modules.notifications.service import NotificationService

            name = await self._project_name(project_id)
            async with self.session.begin_nested():  # a failed notification must not undo the sheet
                await NotificationService(self.session).notify_users(
                    [settings.approver_user_id],
                    "submittal_submitted",
                    "variant_payroll.notify.sheet_submitted_title",
                    body_key="variant_payroll.notify.sheet_submitted_body",
                    body_context={"project": name, "date": day.isoformat()},
                    entity_type="variant_payroll_sheet",
                    entity_id=str(project_id),
                    metadata={"date": day.isoformat()},
                    action_url=f"/monthly-payroll?project={project_id}&date={day.isoformat()}",
                )
        except Exception:
            logger.exception("variant_payroll: approver notification failed")

    async def _project_name(self, project_id: uuid.UUID) -> str:
        from app.modules.projects.models import Project

        p = await self.session.get(Project, project_id)
        return p.name if p else ""

    async def set_sheet_status(
        self, project_id: uuid.UUID, day: date, new_status: str, user_id: str, role: str
    ) -> AttendanceSheet:
        settings = await self.effective_settings(project_id)
        if not self._can_approve(settings, user_id, role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "الاعتماد وإعادة الفتح للمهندس فقط")
        sheet = await self._sheet(project_id, day)
        if sheet is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "لا يوجد كشف لهذا اليوم")
        if new_status == "approved":
            sheet.status = "approved"
            sheet.approved_by = user_id
            sheet.approved_at = _now()
        else:
            sheet.status = "submitted" if sheet.submitted_at else "draft"
            sheet.approved_by = None
            sheet.approved_at = None
        await self.session.flush()
        return sheet

    async def list_sheets(self, project_id: uuid.UUID, start: date, end: date) -> list[SheetSummary]:
        res = await self.session.execute(
            select(AttendanceSheet)
            .where(
                AttendanceSheet.project_id == project_id,
                AttendanceSheet.work_date >= start,
                AttendanceSheet.work_date <= end,
            )
            .order_by(AttendanceSheet.work_date.desc())
        )
        sheets = list(res.scalars().all())
        wids = {ln.worker_id for s in sheets for ln in s.lines}
        types: dict[uuid.UUID, str] = {}
        if wids:
            r2 = await self.session.execute(select(Worker.id, Worker.worker_type).where(Worker.id.in_(wids)))
            types = dict(r2.all())
        out = []
        for s in sheets:
            summ = SheetSummary(
                work_date=s.work_date,
                status=s.status,
                present=Decimal("0"),
                absent=0,
                day_wages=Decimal("0"),
                paid_total=Decimal("0"),
            )

            class _L:  # light adapter so _totals can read worker_type
                def __init__(self, ln: AttendanceLine) -> None:
                    self.status = ln.status
                    self.day_wage = ln.day_wage
                    self.paid_amount = ln.paid_amount
                    self.worker_type = types.get(ln.worker_id, "")

            self._totals(summ, [_L(ln) for ln in s.lines])
            out.append(summ)
        return out

    async def month(self, project_id: uuid.UUID, year: int, month: int) -> MonthOut:
        settings = await self.effective_settings(project_id)
        weekend = pm.parse_weekend(settings.weekend_days)
        m_start, m_end = pm.month_bounds(year, month)
        today = date.today()
        period_end = min(m_end, today) if m_start <= today else m_end
        month_working = pm.working_days(m_start, m_end, weekend)
        res = await self.session.execute(
            select(AttendanceSheet).where(
                AttendanceSheet.project_id == project_id,
                AttendanceSheet.work_date >= m_start,
                AttendanceSheet.work_date <= m_end,
            )
        )
        sheets = list(res.scalars().all())
        sheet_days = {s.work_date for s in sheets}
        per_worker: dict[uuid.UUID, dict[date, tuple[str, Decimal, Decimal]]] = {}
        for s in sheets:
            for ln in s.lines:
                per_worker.setdefault(ln.worker_id, {})[s.work_date] = (ln.status, ln.day_wage, ln.paid_amount)
        pairs = await self.workers_on(project_id, m_start, m_end)
        grouped: dict[uuid.UUID, tuple[Worker, list[Assignment]]] = {}
        for w, a in pairs:
            grouped.setdefault(w.id, (w, []))[1].append(a)
        workers_out: list[WorkerMonthOut] = []
        any_attendance_worker = False
        for w, assigns in grouped.values():
            expected: list[date] = []
            for a in assigns:
                s = max(a.from_date, m_start)
                e = min(a.to_date or m_end, m_end)
                if w.end_date:
                    e = min(e, w.end_date)
                expected += [d for d in pm.working_days(s, e, weekend) if d <= period_end]
            expected = sorted(set(expected))
            full_expected = []
            for a in assigns:
                s = max(a.from_date, m_start)
                e = min(a.to_date or m_end, m_end)
                if w.end_date:
                    e = min(e, w.end_date)
                full_expected += pm.working_days(s, e, weekend)
            full_period = len(set(full_expected)) >= len(month_working)
            if w.worker_type != "monthly_fixed":
                any_attendance_worker = True
            wm = pm.roll_up_worker(
                worker_id=str(w.id),
                worker_type=w.worker_type,
                monthly_salary=w.monthly_salary,
                divisor=settings.day_divisor,
                expected_days=expected,
                lines=per_worker.get(w.id, {}),
                full_period=full_period,
            )
            workers_out.append(
                WorkerMonthOut(
                    worker_id=w.id,
                    worker_name=w.name,
                    worker_type=w.worker_type,
                    monthly_salary=w.monthly_salary,
                    daily_rate=w.daily_rate,
                    expected_days=len(expected),
                    present_days=wm.present_days,
                    half_days=wm.half_days,
                    absent_days=wm.absent_days,
                    paid_leave_days=wm.paid_leave_days,
                    unrecorded_days=wm.unrecorded_days,
                    absence_deduction=wm.absence_deduction,
                    day_wages=wm.day_wages,
                    earned=wm.earned,
                    cash_paid=wm.cash_paid,
                    full_period=full_period,
                )
            )
        missing = (
            [d for d in pm.working_days(m_start, period_end, weekend) if d not in sheet_days]
            if any_attendance_worker and m_start <= today
            else []
        )
        workers_out.sort(key=lambda x: (x.worker_type, x.worker_name))
        return MonthOut(
            project_id=project_id,
            month=f"{year:04d}-{month:02d}",
            working_days=len(month_working),
            day_divisor=settings.day_divisor,
            missing_sheets=missing,
            workers=workers_out,
            total_earned=pm.money(sum((x.earned for x in workers_out), Decimal("0"))),
            total_cash_paid=pm.money(sum((x.cash_paid for x in workers_out), Decimal("0"))),
        )

    # ── reminders / pending ─────────────────────────────────────────────────

    async def missing_days(self, project_id: uuid.UUID, settings: SettingsOut, upto: date, lookback: int = 7) -> list[date]:
        weekend = pm.parse_weekend(settings.weekend_days)
        start = upto - timedelta(days=lookback - 1)
        pairs = await self.workers_on(project_id, start, upto)
        if not any(w.worker_type != "monthly_fixed" for w, _ in pairs):
            return []
        earliest = min(a.from_date for _, a in pairs)
        res = await self.session.execute(
            select(AttendanceSheet.work_date, AttendanceSheet.status).where(
                AttendanceSheet.project_id == project_id,
                AttendanceSheet.work_date >= start,
                AttendanceSheet.work_date <= upto,
            )
        )
        done = {d for d, st in res.all() if st in ("submitted", "approved")}
        return [d for d in pm.working_days(max(start, earliest), upto, weekend) if d not in done]

    async def pending_for(self, user_id: str, role: str) -> list[dict]:
        from app.modules.projects.models import Project

        res = await self.session.execute(
            select(PayrollSettings, Project.name)
            .join(Project, Project.id == PayrollSettings.project_id)
            .where(
                or_(
                    PayrollSettings.foreman_user_id == uuid.UUID(str(user_id)),
                    PayrollSettings.approver_user_id == uuid.UUID(str(user_id)),
                )
            )
        )
        out = []
        for st, pname in res.all():
            settings = await self.get_settings(st.project_id)
            missing: list[date] = []
            awaiting: list[date] = []
            if st.foreman_user_id and str(st.foreman_user_id) == str(user_id):
                missing = await self.missing_days(st.project_id, settings, date.today())
            if st.approver_user_id and str(st.approver_user_id) == str(user_id):
                r2 = await self.session.execute(
                    select(AttendanceSheet.work_date).where(
                        and_(AttendanceSheet.project_id == st.project_id, AttendanceSheet.status == "submitted")
                    )
                )
                awaiting = sorted(d for (d,) in r2.all())
            if missing or awaiting:
                out.append(
                    {
                        "project_id": st.project_id,
                        "project_name": pname,
                        "missing_dates": missing,
                        "awaiting_approval": awaiting,
                    }
                )
        return out


# Default worker templates (pay left at 0: management sets the company's rates once).
DEFAULT_TEMPLATES: list[tuple[str, str, str]] = [
    ("مشرف موقع", "monthly_fixed", "مشرف"),
    ("فورمن", "monthly_fixed", "فورمن"),
    ("سائق", "monthly_fixed", "سائق"),
    ("حارس", "monthly_fixed", "حارس"),
    ("نجار مسلح - شهري", "monthly_attendance", "نجار مسلح"),
    ("حداد مسلح - شهري", "monthly_attendance", "حداد مسلح"),
    ("بنّاء - شهري", "monthly_attendance", "بنّاء"),
    ("عامل عادي - يومية", "daily", "عامل"),
    ("نجار مسلح - يومية", "daily", "نجار مسلح"),
    ("حداد مسلح - يومية", "daily", "حداد مسلح"),
    ("بنّاء - يومية", "daily", "بنّاء"),
    ("لياسة - يومية", "daily", "لياسة"),
    ("كهربائي - يومية", "daily", "كهربائي"),
    ("سباك - يومية", "daily", "سباك"),
    ("دهان - يومية", "daily", "دهان"),
]


class TemplateService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list(self, include_inactive: bool = False) -> list[WorkerTemplate]:
        q = select(WorkerTemplate)
        res = await self.session.execute(q.limit(1))
        if res.first() is None:
            for i, (name, wtype, trade) in enumerate(DEFAULT_TEMPLATES):
                self.session.add(WorkerTemplate(name=name, worker_type=wtype, trade=trade, sort_order=i))
            await self.session.flush()
        if not include_inactive:
            q = q.where(WorkerTemplate.active.is_(True))
        q = q.order_by(WorkerTemplate.sort_order, WorkerTemplate.name)
        return list((await self.session.execute(q)).scalars().all())

    async def create(self, data: TemplateIn) -> WorkerTemplate:
        t = WorkerTemplate(**data.model_dump())
        self.session.add(t)
        await self.session.flush()
        return t

    async def update(self, template_id: uuid.UUID, data: TemplateIn) -> WorkerTemplate:
        t = await self.session.get(WorkerTemplate, template_id)
        if t is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "القالب غير موجود")
        for k, v in data.model_dump().items():
            setattr(t, k, v)
        await self.session.flush()
        return t

    async def delete(self, template_id: uuid.UUID) -> None:
        t = await self.session.get(WorkerTemplate, template_id)
        if t is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "القالب غير موجود")
        await self.session.delete(t)
        await self.session.flush()
