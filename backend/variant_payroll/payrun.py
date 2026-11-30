"""Phase 2: advances, bonuses/deductions, CNSS and closing a payroll month.

Closing a month (approve) freezes one payslip per worker and books it in the
finance module the same way the company already books wages:

* one *payable* invoice per worker, under the worker's own contact, in the
  project - so it counts against the project budget and shows on the worker's
  statement of account;
* one payable invoice to the CNSS contact for the employee + employer shares
  (only when some worker has CNSS turned on);
* advances and expenses of the month are marked as consumed; an over-draw is
  carried to next month as a "carry" advance.

Paying (pay) records the payments on those invoices - first what the worker
already received during the month (daily-sheet cash, advances), then the
balance handed over on pay day - and marks the invoices paid.

Reopening a month is allowed until the first payment: it cancels the invoices,
releases the advances and removes the carried amounts.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import and_, delete, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import Adjustment, Advance, PayLine, PayRun, Worker
from app.modules.variant_payroll.schemas import (
    AdjustmentIn,
    AdvanceIn,
    PayIn,
    PayLineOut,
    PayrollOut,
)
from app.modules.variant_payroll.service import MANAGER_ROLES, PayrollService

logger = logging.getLogger(__name__)

CNSS_CONTACT_NAME = "الضمان الاجتماعي - CNSS"
ZERO = Decimal("0")


def _month_bounds(month: str) -> tuple[date, date]:
    y, m = (int(x) for x in month.split("-"))
    return pm.month_bounds(y, m)


def _next_month(month: str) -> str:
    y, m = (int(x) for x in month.split("-"))
    return f"{y + (m == 12):04d}-{(m % 12) + 1:02d}"


CREDIT_CATEGORY = "مصروفات عامة"


def signed_amount(a: Advance) -> Decimal:
    """A "credit" is money the worker paid for the company: it reduces what he owes."""
    return -a.amount if a.kind in ("credit", "refund") else a.amount


def credit_invoice_number(a: Advance) -> str:
    return f"MSR-{str(a.id)[:8]}"


def _advance_in_month(month: str, start: date, end: date):
    """Advances deducted in ``month``: those moved to it, those dated in it, and earlier carry-overs."""
    return or_(
        Advance.apply_month == month,
        and_(
            Advance.apply_month.is_(None),
            Advance.advance_date <= end,
            or_(Advance.advance_date >= start, Advance.kind == "carry"),
        ),
    )


class PayRunService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.base = PayrollService(session)

    # ── advances ────────────────────────────────────────────────────────────

    async def _closed(self, project_id: uuid.UUID, month: str) -> PayRun | None:
        res = await self.session.execute(
            select(PayRun).where(PayRun.project_id == project_id, PayRun.month == month)
        )
        return res.scalar_one_or_none()

    async def _names(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, str]:
        if not ids:
            return {}
        res = await self.session.execute(select(Worker.id, Worker.name).where(Worker.id.in_(ids)))
        return dict(res.all())

    async def list_advances(self, project_id: uuid.UUID, month: str) -> list[tuple[Advance, str]]:
        start, end = _month_bounds(month)
        res = await self.session.execute(
            select(Advance)
            .where(
                Advance.project_id == project_id,
                or_(
                    Advance.apply_month == month,
                    and_(Advance.advance_date >= start, Advance.advance_date <= end),
                ),
            )
            .order_by(Advance.advance_date.desc(), Advance.created_at.desc())
        )
        rows = list(res.scalars().all())
        names = await self._names({a.worker_id for a in rows})
        return [(a, names.get(a.worker_id, "")) for a in rows]

    async def add_advance(self, project_id: uuid.UUID, data: AdvanceIn, user_id: str) -> Advance:
        # A closed month cannot change, so an advance dated in it is deducted from the next open month.
        apply_month = None
        month = data.advance_date.strftime("%Y-%m")
        while await self._closed(project_id, month):
            month = _next_month(month)
            apply_month = month
        allowed = {w.id for w, _ in await self.base.workers_on(project_id, data.advance_date, data.advance_date)}
        if data.worker_id not in allowed:
            raise HTTPException(422, "العامل لم يكن على هذا المشروع في ذلك التاريخ")
        a = Advance(
            worker_id=data.worker_id,
            project_id=project_id,
            advance_date=data.advance_date,
            amount=pm.money(data.amount),
            kind=data.kind,
            note=data.note,
            created_by=user_id,
            apply_month=apply_month,
        )
        self.session.add(a)
        await self.session.flush()
        if a.kind == "credit":
            await self._credit_invoice(project_id, a, user_id)
        return a

    async def _credit_invoice(self, project_id: uuid.UUID, a: Advance, user_id: str) -> None:
        """Book what the worker paid for the company as a company expense, settled through his account."""
        from app.modules.finance.schemas import InvoiceCreate, InvoiceLineItemCreate, InvoiceUpdate, PaymentCreate
        from app.modules.finance.service import FinanceService

        w = await self.session.get(Worker, a.worker_id)
        settings = await self.base.get_settings(project_id)
        if w is not None and w.contact_id is None:
            w.contact_id = await self.base._ensure_contact(w.name, w.phone, user_id)
        name = w.name if w else ""
        desc = f"مصروفات دفعها {name} عن الشركة" + (f": {a.note}" if a.note else "")
        fin = FinanceService(self.session)
        inv = await fin.create_invoice(
            InvoiceCreate(
                project_id=project_id,
                contact_id=str(w.contact_id) if w and w.contact_id else None,
                invoice_direction="payable",
                invoice_number=credit_invoice_number(a),
                invoice_date=a.advance_date.isoformat(),
                currency_code=settings.currency_code,
                amount_subtotal=str(a.amount),
                tax_amount="0",
                amount_total=str(a.amount),
                notes=desc + "\nسُوّي من حسابه في الرواتب (يُنقص ما عليه من سلف).",
                line_items=[
                    InvoiceLineItemCreate(
                        description=desc[:500],
                        quantity="1",
                        unit="lot",
                        unit_rate=str(a.amount),
                        amount=str(a.amount),
                        cost_category=CREDIT_CATEGORY,
                    )
                ],
                metadata={"variant_payroll": {"advance_id": str(a.id), "credit": True}},
            ),
            user_id=user_id,
        )
        await fin.approve_invoice(inv.id, actor_id=user_id)
        await fin.create_payment(
            PaymentCreate(
                invoice_id=inv.id,
                payment_date=a.advance_date.isoformat(),
                amount=str(a.amount),
                currency_code=settings.currency_code,
                reference=f"مقاصة من حساب {name} في الرواتب",
            ),
            actor_id=user_id,
        )
        await fin.update_invoice(inv.id, InvoiceUpdate(status="paid"))
        await self.session.flush()

    async def delete_advance(self, project_id: uuid.UUID, advance_id: uuid.UUID) -> None:
        a = await self.session.get(Advance, advance_id)
        if a is None or a.project_id != project_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "السلفة غير موجودة")
        if a.payrun_id is not None or a.kind == "carry":
            raise HTTPException(status.HTTP_409_CONFLICT, "خُصم في شهر مقفل")
        if a.kind == "credit":
            from app.modules.finance.models import Invoice
            from app.modules.finance.schemas import InvoiceUpdate
            from app.modules.finance.service import FinanceService

            inv_id = (
                await self.session.execute(
                    select(Invoice.id).where(
                        Invoice.project_id == project_id, Invoice.invoice_number == credit_invoice_number(a)
                    )
                )
            ).scalar_one_or_none()
            if inv_id is not None:
                try:
                    await FinanceService(self.session).update_invoice(inv_id, InvoiceUpdate(status="cancelled"))
                except Exception:  # noqa: BLE001
                    logger.warning("variant_payroll: could not cancel credit invoice %s", inv_id)
        await self.session.delete(a)
        await self.session.flush()

    # ── adjustments ─────────────────────────────────────────────────────────

    async def list_adjustments(self, project_id: uuid.UUID, month: str) -> list[tuple[Adjustment, str]]:
        res = await self.session.execute(
            select(Adjustment)
            .where(Adjustment.project_id == project_id, Adjustment.month == month)
            .order_by(Adjustment.created_at.desc())
        )
        rows = list(res.scalars().all())
        names = await self._names({a.worker_id for a in rows})
        return [(a, names.get(a.worker_id, "")) for a in rows]

    async def add_adjustment(self, project_id: uuid.UUID, data: AdjustmentIn, user_id: str) -> Adjustment:
        if await self._closed(project_id, data.month):
            raise HTTPException(status.HTTP_409_CONFLICT, "رواتب هذا الشهر مقفلة")
        a = Adjustment(
            worker_id=data.worker_id,
            project_id=project_id,
            month=data.month,
            kind=data.kind,
            amount=pm.money(data.amount),
            note=data.note,
            created_by=user_id,
        )
        self.session.add(a)
        await self.session.flush()
        return a

    async def delete_adjustment(self, project_id: uuid.UUID, adjustment_id: uuid.UUID) -> None:
        a = await self.session.get(Adjustment, adjustment_id)
        if a is None or a.project_id != project_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "البند غير موجود")
        if await self._closed(project_id, a.month):
            raise HTTPException(status.HTTP_409_CONFLICT, "رواتب هذا الشهر مقفلة")
        await self.session.delete(a)
        await self.session.flush()

    # ── the month ───────────────────────────────────────────────────────────

    async def _preview_lines(self, project_id: uuid.UUID, month: str) -> tuple[list[PayLineOut], list[date]]:
        settings = await self.base.get_settings(project_id)
        y, m = (int(x) for x in month.split("-"))
        mo = await self.base.month(project_id, y, m)
        start, end = _month_bounds(month)
        adv = (
            await self.session.execute(
                select(Advance).where(
                    Advance.project_id == project_id,
                    Advance.payrun_id.is_(None),
                    _advance_in_month(month, start, end),
                )
            )
        ).scalars().all()
        adv_by: dict[uuid.UUID, Decimal] = {}
        for a in adv:
            adv_by[a.worker_id] = adv_by.get(a.worker_id, ZERO) + signed_amount(a)
        adj = (
            await self.session.execute(
                select(Adjustment).where(Adjustment.project_id == project_id, Adjustment.month == month)
            )
        ).scalars().all()
        adj_by: dict[tuple[uuid.UUID, str], Decimal] = {}
        for a in adj:
            adj_by[(a.worker_id, a.kind)] = adj_by.get((a.worker_id, a.kind), ZERO) + a.amount
        wids = {w.worker_id for w in mo.workers} | set(adv_by) | {k[0] for k in adj_by}
        workers = {}
        if wids:
            res = await self.session.execute(select(Worker).where(Worker.id.in_(wids)))
            workers = {w.id: w for w in res.scalars().all()}
        lines: list[PayLineOut] = []
        seen: set[uuid.UUID] = set()
        for wm in mo.workers:
            w = workers.get(wm.worker_id)
            seen.add(wm.worker_id)
            ps = pm.payslip(
                earned=wm.earned,
                bonus=adj_by.get((wm.worker_id, "bonus"), ZERO),
                allowance=adj_by.get((wm.worker_id, "allowance"), ZERO),
                deduction=adj_by.get((wm.worker_id, "deduction"), ZERO),
                cash_paid=wm.cash_paid,
                advances=adv_by.get(wm.worker_id, ZERO),
                cnss_enabled=bool(w and w.cnss_enabled),
                cnss_employee_rate=settings.cnss_employee_rate,
                cnss_employer_rate=settings.cnss_employer_rate,
            )
            # Monthly workers are paid for unrecorded days, so count them as present on the payslip.
            present = wm.present_days + (wm.unrecorded_days if wm.worker_type != "daily" else 0)
            lines.append(self._line(wm.worker_id, wm.worker_name, wm.worker_type, present, wm.absent_days,
                                    wm.absence_deduction, ps))
        # Workers with only an advance/adjustment this month (e.g. moved away before the month).
        for wid in wids - seen:
            w = workers.get(wid)
            if w is None:
                continue
            ps = pm.payslip(
                earned=ZERO,
                bonus=adj_by.get((wid, "bonus"), ZERO),
                allowance=adj_by.get((wid, "allowance"), ZERO),
                deduction=adj_by.get((wid, "deduction"), ZERO),
                advances=adv_by.get(wid, ZERO),
                cnss_enabled=w.cnss_enabled,
                cnss_employee_rate=settings.cnss_employee_rate,
                cnss_employer_rate=settings.cnss_employer_rate,
            )
            lines.append(self._line(wid, w.name, w.worker_type, ZERO, 0, ZERO, ps))
        # Loan installments: taken from what is still due, never below zero.
        from app.modules.variant_payroll.loans import cap_plan, loan_plan

        plan = await loan_plan(self.session, project_id, month, {ln.worker_id for ln in lines})
        for ln in lines:
            items = cap_plan(plan.get(ln.worker_id, []), ln.due)
            take = pm.money(sum((a for _, a in items), ZERO))
            if take > 0:
                ln.loan_installment = take
                ln.due = pm.money(ln.due - take)
        lines.sort(key=lambda x: (x.worker_type, x.worker_name))
        return lines, mo.missing_sheets

    @staticmethod
    def _line(wid, name, wtype, present, absent, absence_ded, ps: pm.Payslip) -> PayLineOut:
        return PayLineOut(
            worker_id=wid,
            worker_name=name,
            worker_type=wtype,
            days_present=Decimal(present),
            days_absent=absent,
            absence_deduction=absence_ded,
            earned=ps.earned,
            bonus=ps.bonus,
            allowance=ps.allowance,
            deduction=ps.deduction,
            gross=ps.gross,
            cnss_employee=ps.cnss_employee,
            cnss_employer=ps.cnss_employer,
            net_pay=ps.net_pay,
            cash_paid=ZERO,  # split into cash/advances by _fill_paid_parts
            advances=ZERO,
            due=ps.due,
            carry_over=ps.carry_over,
        )

    @staticmethod
    def _totals(lines: list[PayLineOut]) -> dict[str, Decimal]:
        keys = ["earned", "bonus", "allowance", "deduction", "gross", "cnss_employee", "cnss_employer",
                "net_pay", "cash_paid", "advances", "due", "carry_over", "loan_installment"]
        return {k: pm.money(sum((getattr(ln, k) for ln in lines), ZERO)) for k in keys}

    async def payroll(self, project_id: uuid.UUID, month: str, user_id: str, role: str) -> PayrollOut:
        settings = await self.base.get_settings(project_id)
        can_approve = self.base._can_approve(settings, user_id, role)
        run = await self._closed(project_id, month)
        pname = await self.base._project_name(project_id)
        if run is None:
            lines, missing = await self._preview_lines(project_id, month)
            out_lines = await self._fill_paid_parts(project_id, month, lines)
            return PayrollOut(
                project_id=project_id,
                project_name=pname,
                month=month,
                status="preview",
                missing_sheets=missing,
                lines=out_lines,
                totals=self._totals(out_lines),
                can_approve=can_approve,
                cnss_employee_rate=settings.cnss_employee_rate,
                cnss_employer_rate=settings.cnss_employer_rate,
                currency_code=settings.currency_code,
            )
        lines = [PayLineOut.model_validate(ln) for ln in sorted(run.lines, key=lambda x: (x.worker_type, x.worker_name))]
        names = await self.base._user_names({run.approved_by or ""})
        return PayrollOut(
            project_id=project_id,
            project_name=pname,
            month=month,
            status=run.status,
            approved_by_name=names.get(run.approved_by or ""),
            approved_at=run.approved_at,
            lines=lines,
            totals=self._totals(lines),
            can_approve=can_approve,
            can_pay=role in MANAGER_ROLES and run.status != "paid",
            cnss_employee_rate=settings.cnss_employee_rate,
            cnss_employer_rate=settings.cnss_employer_rate,
            currency_code=settings.currency_code,
        )

    async def _fill_paid_parts(self, project_id: uuid.UUID, month: str, lines: list[PayLineOut]) -> list[PayLineOut]:
        """Split 'already paid' into daily-sheet cash and advances for display."""
        y, m = (int(x) for x in month.split("-"))
        mo = await self.base.month(project_id, y, m)
        cash = {w.worker_id: w.cash_paid for w in mo.workers}
        for ln in lines:
            ln.cash_paid = pm.money(cash.get(ln.worker_id, ZERO))
            already = ln.net_pay - ln.due + ln.carry_over
            ln.advances = pm.money(already - ln.cash_paid - ln.loan_installment)
        return lines

    # ── approve (close the month) ───────────────────────────────────────────

    async def approve(self, project_id: uuid.UUID, month: str, user_id: str, role: str) -> PayRun:
        from app.modules.finance.schemas import InvoiceCreate, InvoiceLineItemCreate
        from app.modules.finance.service import FinanceService

        settings = await self.base.get_settings(project_id)
        if not self.base._can_approve(settings, user_id, role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "اعتماد الرواتب للمهندس فقط")
        if await self._closed(project_id, month):
            raise HTTPException(status.HTTP_409_CONFLICT, "هذا الشهر معتمد مسبقاً")
        start, end = _month_bounds(month)
        if start > date.today():
            raise HTTPException(422, "لا يمكن اعتماد شهر لم يبدأ بعد")
        lines, _missing = await self._preview_lines(project_id, month)
        lines = await self._fill_paid_parts(project_id, month, lines)
        if not lines:
            raise HTTPException(422, "لا يوجد عمال في هذا الشهر")
        run = PayRun(project_id=project_id, month=month, status="approved", approved_by=user_id,
                     approved_at=datetime.now(UTC), lines=[])
        self.session.add(run)
        await self.session.flush()
        fin = FinanceService(self.session)
        inv_date = min(end, date.today()).isoformat()
        workers = {
            w.id: w
            for w in (
                await self.session.execute(select(Worker).where(Worker.id.in_([ln.worker_id for ln in lines])))
            ).scalars()
        }
        cnss_total = ZERO
        for idx, ln in enumerate(lines, start=1):
            pl = PayLine(run_id=run.id, **ln.model_dump(exclude={"invoice_id", "paid", "paid_date"}))
            run.lines.append(pl)
            cnss_total += ln.cnss_employee + ln.cnss_employer
            w = workers.get(ln.worker_id)
            if ln.net_pay > 0 and w is not None:
                if w.contact_id is None:
                    w.contact_id = await self.base._ensure_contact(w.name, w.phone, user_id)
                detail = (
                    f"راتب شهر {month} - {ln.worker_name}: المستحق {ln.earned}"
                    + (f" + مكافأة {ln.bonus}" if ln.bonus else "")
                    + (f" + بدل {ln.allowance}" if ln.allowance else "")
                    + (f" - خصم {ln.deduction}" if ln.deduction else "")
                    + (f" - ضمان اجتماعي {ln.cnss_employee}" if ln.cnss_employee else "")
                    + f" = الصافي {ln.net_pay}. أيام الحضور {ln.days_present}، الغياب {ln.days_absent}."
                + (f" منه قسط قرض {ln.loan_installment}." if ln.loan_installment else "")
                )
                inv = await fin.create_invoice(
                    InvoiceCreate(
                        project_id=project_id,
                        contact_id=str(w.contact_id) if w.contact_id else None,
                        invoice_direction="payable",
                        invoice_number=f"RAT-{month}-{idx:03d}-{str(run.id)[:4]}",
                        invoice_date=inv_date,
                        currency_code=settings.currency_code,
                        amount_subtotal=str(ln.net_pay),
                        tax_amount="0",
                        amount_total=str(ln.net_pay),
                        notes=detail,
                        line_items=[
                            InvoiceLineItemCreate(
                                description=f"رواتب وأجور - {month}",
                                quantity="1",
                                unit="شهر",
                                unit_rate=str(ln.net_pay),
                                amount=str(ln.net_pay),
                                cost_category="رواتب وأجور",
                            )
                        ],
                        metadata={"variant_payroll": {"run_id": str(run.id), "worker_id": str(ln.worker_id)}},
                    ),
                    user_id=user_id,
                )
                await fin.approve_invoice(inv.id, actor_id=user_id)
                pl.invoice_id = inv.id
            elif ln.net_pay <= 0:
                pl.paid = True  # nothing owed for the month
            if ln.carry_over > 0:
                nxt_start, _ = _month_bounds(_next_month(month))
                self.session.add(
                    Advance(
                        worker_id=ln.worker_id,
                        project_id=project_id,
                        advance_date=nxt_start,
                        amount=ln.carry_over,
                        kind="carry",
                        note=f"مرحّل من شهر {month} (سلف أكثر من الراتب)",
                        created_by=user_id,
                        source_run_id=run.id,
                    )
                )
        loans = {ln.worker_id: ln.loan_installment for ln in lines if ln.loan_installment > 0}
        if loans:
            from app.modules.variant_payroll.loans import LoanService

            await LoanService(self.session).record_repayments(run.id, project_id, month, loans)
        # Consume this month's advances (and carried ones).
        adv = (
            await self.session.execute(
                select(Advance).where(
                    Advance.project_id == project_id,
                    Advance.payrun_id.is_(None),
                    _advance_in_month(month, start, end),
                    or_(Advance.source_run_id.is_(None), Advance.source_run_id != run.id),
                )
            )
        ).scalars().all()
        for a in adv:
            a.payrun_id = run.id
        if cnss_total > 0:
            cid = await self._cnss_contact(user_id)
            inv = await fin.create_invoice(
                InvoiceCreate(
                    project_id=project_id,
                    contact_id=str(cid) if cid else None,
                    invoice_direction="payable",
                    invoice_number=f"CNSS-{month}-{str(run.id)[:4]}",
                    invoice_date=inv_date,
                    currency_code=settings.currency_code,
                    amount_subtotal=str(pm.money(cnss_total)),
                    tax_amount="0",
                    amount_total=str(pm.money(cnss_total)),
                    notes=f"الضمان الاجتماعي لشهر {month}: حصة العمال + حصة الشركة",
                    line_items=[
                        InvoiceLineItemCreate(
                            description=f"الضمان الاجتماعي CNSS - {month}",
                            quantity="1",
                            unit="شهر",
                            unit_rate=str(pm.money(cnss_total)),
                            amount=str(pm.money(cnss_total)),
                            cost_category="ضمان اجتماعي",
                        )
                    ],
                    metadata={"variant_payroll": {"run_id": str(run.id), "cnss": True}},
                ),
                user_id=user_id,
            )
            await fin.approve_invoice(inv.id, actor_id=user_id)
            run.cnss_invoice_id = inv.id
        if all(pl.paid for pl in run.lines):
            run.status = "paid"
        await self.session.flush()
        return run

    async def _cnss_contact(self, user_id: str) -> uuid.UUID | None:
        try:
            from app.modules.contacts.models import Contact
            from app.modules.contacts.schemas import ContactCreate
            from app.modules.contacts.service import ContactService

            res = await self.session.execute(select(Contact.id).where(Contact.company_name == CNSS_CONTACT_NAME))
            row = res.first()
            if row:
                return row[0]
            c = await ContactService(self.session).create_contact(
                ContactCreate(contact_type="supplier", company_name=CNSS_CONTACT_NAME), user_id=user_id
            )
            return c.id
        except Exception:
            logger.exception("variant_payroll: CNSS contact")
            return None

    # ── pay ─────────────────────────────────────────────────────────────────

    async def pay(self, project_id: uuid.UUID, month: str, data: PayIn, user_id: str, role: str) -> PayRun:
        from app.modules.finance.schemas import InvoiceUpdate, PaymentCreate
        from app.modules.finance.service import FinanceService

        if role not in MANAGER_ROLES:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "تسجيل صرف الرواتب للمدير فقط")
        run = await self._closed(project_id, month)
        if run is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "اعتمد الشهر أولاً")
        if data.payment_date > date.today():
            raise HTTPException(422, "لا يمكن أن يكون تاريخ الصرف في المستقبل")
        settings = await self.base.get_settings(project_id)
        fin = FinanceService(self.session)
        _, end = _month_bounds(month)
        targets = [ln for ln in run.lines if not ln.paid and (data.worker_ids is None or ln.worker_id in data.worker_ids)]
        for ln in targets:
            if ln.invoice_id is not None:
                already = pm.money(ln.net_pay - ln.due)
                if already > 0:
                    await fin.create_payment(
                        PaymentCreate(
                            invoice_id=ln.invoice_id,
                            payment_date=min(end, data.payment_date).isoformat(),
                            amount=str(already),
                            currency_code=settings.currency_code,
                            reference=f"سلف وأقساط قروض ومدفوعات خلال شهر {month}",
                        ),
                        actor_id=user_id,
                    )
                if ln.due > 0:
                    await fin.create_payment(
                        PaymentCreate(
                            invoice_id=ln.invoice_id,
                            payment_date=data.payment_date.isoformat(),
                            amount=str(ln.due),
                            currency_code=settings.currency_code,
                            reference=f"صرف راتب شهر {month}",
                        ),
                        actor_id=user_id,
                    )
                await fin.update_invoice(ln.invoice_id, InvoiceUpdate(status="paid"))
            ln.paid = True
            ln.paid_date = data.payment_date
        if all(ln.paid for ln in run.lines):
            run.status = "paid"
        await self.session.flush()
        return run

    # ── reopen ──────────────────────────────────────────────────────────────

    async def reopen(self, project_id: uuid.UUID, month: str, role: str) -> None:
        from app.modules.finance.schemas import InvoiceUpdate
        from app.modules.finance.service import FinanceService

        if role not in MANAGER_ROLES:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "إعادة فتح الشهر للمدير فقط")
        run = await self._closed(project_id, month)
        if run is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "الشهر غير مقفل")
        if any(ln.paid and ln.invoice_id is not None for ln in run.lines):
            raise HTTPException(status.HTTP_409_CONFLICT, "صُرفت الرواتب، فلا يمكن إعادة فتح هذا الشهر")
        fin = FinanceService(self.session)
        for inv_id in [ln.invoice_id for ln in run.lines if ln.invoice_id] + (
            [run.cnss_invoice_id] if run.cnss_invoice_id else []
        ):
            try:
                await fin.update_invoice(inv_id, InvoiceUpdate(status="cancelled"))
            except HTTPException:
                logger.warning("variant_payroll: could not cancel invoice %s", inv_id)
        await self.session.execute(
            delete(Advance).where(Advance.source_run_id == run.id, Advance.payrun_id.is_(None))
        )
        from app.modules.variant_payroll.models import LoanRepayment

        await self.session.execute(delete(LoanRepayment).where(LoanRepayment.payrun_id == run.id))
        self.session.expire_all()
        run = await self._closed(project_id, month)
        res = await self.session.execute(select(Advance).where(Advance.payrun_id == run.id))
        for a in res.scalars().all():
            a.payrun_id = None
        await self.session.delete(run)
        await self.session.flush()

    async def payslip(self, project_id: uuid.UUID, month: str, worker_id: uuid.UUID, user_id: str, role: str) -> dict:
        data = await self.payroll(project_id, month, user_id, role)
        line = next((ln for ln in data.lines if ln.worker_id == worker_id), None)
        if line is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "العامل غير موجود في هذا الشهر")
        adv = [
            {"date": a.advance_date, "amount": a.amount, "kind": a.kind, "note": a.note}
            for a, _ in await self.list_advances(project_id, month)
            if a.worker_id == worker_id
        ]
        adj = [
            {"kind": a.kind, "amount": a.amount, "note": a.note}
            for a, _ in await self.list_adjustments(project_id, month)
            if a.worker_id == worker_id
        ]
        return {"payroll": data, "line": line, "advances": adv, "adjustments": adj}
