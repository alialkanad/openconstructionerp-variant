"""Loans repaid by monthly installments, and paid-leave balances (phase 5).

Loans
    A loan is lent once and taken back from the salary a fixed installment per
    month, starting from a chosen month. The installment is deducted in the
    payroll of the worker's current project and never pushes the month below
    zero: whatever the month cannot cover waits for the next month. Closing
    (approving) a month records the installments taken; reopening the month
    removes them again.

Leave
    Monthly staff earn ``leave_days_per_month`` (default 2.5) for each full
    month worked since their start date. Days marked "paid leave" on the daily
    sheets are taken from the balance. ``leave_opening`` carries in days from
    before the worker was entered here.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import AttendanceLine, Loan, LoanRepayment, Worker
from app.modules.variant_payroll.schemas import LeaveOut, LoanIn, LoanOut, LoanRepaymentOut
from app.modules.variant_payroll.service import PayrollService

ZERO = Decimal("0")


def loan_repaid(loan: Loan) -> Decimal:
    return pm.money(sum((r.amount for r in loan.repayments), ZERO))


def loan_remaining(loan: Loan) -> Decimal:
    return pm.money(max(ZERO, loan.amount - loan_repaid(loan)))


def months_between(since: date, today: date) -> int:
    """Full months from ``since`` up to ``today``."""
    n = (today.year - since.year) * 12 + (today.month - since.month)
    if today.day < since.day:
        n -= 1
    return max(0, n)


async def loan_plan(
    session: AsyncSession, project_id: uuid.UUID, month: str, worker_ids: set[uuid.UUID]
) -> dict[uuid.UUID, list[tuple[Loan, Decimal]]]:
    """Installments due in ``month`` for workers whose current project is ``project_id`` (uncapped)."""
    if not worker_ids:
        return {}
    res = await session.execute(
        select(Loan)
        .join(Worker, Worker.id == Loan.worker_id)
        .where(Loan.worker_id.in_(worker_ids), Worker.project_id == project_id, Loan.start_month <= month)
        .order_by(Loan.loan_date, Loan.created_at)
    )
    plan: dict[uuid.UUID, list[tuple[Loan, Decimal]]] = {}
    for loan in res.scalars().all():
        if any(r.month == month for r in loan.repayments):
            continue  # already taken this month (closed in another run)
        left = loan_remaining(loan)
        if left <= 0:
            continue
        plan.setdefault(loan.worker_id, []).append((loan, pm.money(min(loan.installment, left))))
    return plan


def cap_plan(items: list[tuple[Loan, Decimal]], cap: Decimal) -> list[tuple[Loan, Decimal]]:
    """Take the installments in order until ``cap`` (what the month can pay) runs out."""
    out = []
    room = max(ZERO, cap)
    for loan, amt in items:
        take = pm.money(min(amt, room))
        if take > 0:
            out.append((loan, take))
            room -= take
    return out


class LoanService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.base = PayrollService(session)

    async def _require_approver(self, project_id: uuid.UUID, user_id: str, role: str) -> None:
        if not self.base._can_approve(await self.base.get_settings(project_id), user_id, role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "القروض للمهندس أو المدير فقط")

    async def _out(self, loans: list[Loan]) -> list[LoanOut]:
        wids = {ln.worker_id for ln in loans}
        names = {}
        if wids:
            res = await self.session.execute(select(Worker.id, Worker.name).where(Worker.id.in_(wids)))
            names = dict(res.all())
        out = []
        for ln in loans:
            o = LoanOut.model_validate(ln)
            o.worker_name = names.get(ln.worker_id, "")
            o.repaid = loan_repaid(ln)
            o.remaining = loan_remaining(ln)
            o.months_left = int((o.remaining / ln.installment).to_integral_value(rounding="ROUND_CEILING")) if o.remaining > 0 else 0
            o.repayments = [LoanRepaymentOut.model_validate(r) for r in ln.repayments]
            out.append(o)
        return out

    async def list(self, project_id: uuid.UUID) -> list[LoanOut]:
        res = await self.session.execute(
            select(Loan)
            .join(Worker, Worker.id == Loan.worker_id)
            .where(or_(Loan.project_id == project_id, Worker.project_id == project_id))
            .order_by(Loan.loan_date.desc())
        )
        return await self._out(list(res.scalars().all()))

    async def create(self, project_id: uuid.UUID, data: LoanIn, user_id: str, role: str) -> LoanOut:
        await self._require_approver(project_id, user_id, role)
        w = await self.session.get(Worker, data.worker_id)
        if w is None or w.project_id != project_id:
            raise HTTPException(422, "العامل ليس على هذا المشروع")
        if w.worker_type == "daily":
            raise HTTPException(422, "القروض بالأقساط للعمال الشهريين فقط. لعامل اليومية سجّل سلفة")
        if data.installment > data.amount:
            raise HTTPException(422, "القسط أكبر من مبلغ القرض")
        if data.start_month < data.loan_date.strftime("%Y-%m"):
            raise HTTPException(422, "أول قسط قبل تاريخ القرض")
        loan = Loan(
            worker_id=w.id,
            project_id=project_id,
            loan_date=data.loan_date,
            amount=pm.money(data.amount),
            installment=pm.money(data.installment),
            start_month=data.start_month,
            note=data.note,
            created_by=user_id,
            repayments=[],
        )
        self.session.add(loan)
        await self.session.flush()
        return (await self._out([loan]))[0]

    async def delete(self, project_id: uuid.UUID, loan_id: uuid.UUID, user_id: str, role: str) -> None:
        await self._require_approver(project_id, user_id, role)
        loan = await self.session.get(Loan, loan_id)
        if loan is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "القرض غير موجود")
        if loan.repayments:
            raise HTTPException(409, "خُصمت أقساط من هذا القرض، فلا يمكن حذفه")
        await self.session.delete(loan)
        await self.session.flush()

    async def record_repayments(self, run_id: uuid.UUID, project_id: uuid.UUID, month: str,
                                loans_by_worker: dict[uuid.UUID, Decimal]) -> None:
        """On closing a month: store the installments the payroll took."""
        plan = await loan_plan(self.session, project_id, month, set(loans_by_worker))
        for wid, cap in loans_by_worker.items():
            for loan, amt in cap_plan(plan.get(wid, []), cap):
                r = LoanRepayment(loan_id=loan.id, worker_id=wid, month=month, amount=amt, payrun_id=run_id)
                loan.repayments.append(r)
        await self.session.flush()

    async def leave(self, project_id: uuid.UUID) -> list[LeaveOut]:
        settings = await self.base.get_settings(project_id)
        rate = Decimal(settings.leave_days_per_month)
        workers = [w for w in await self.base.list_workers(project_id) if w.worker_type != "daily"]
        taken: dict[uuid.UUID, int] = {}
        if workers:
            res = await self.session.execute(
                select(AttendanceLine.worker_id, func.count())
                .where(AttendanceLine.worker_id.in_([w.id for w in workers]), AttendanceLine.status == "paid_leave")
                .group_by(AttendanceLine.worker_id)
            )
            taken = dict(res.all())
        today = date.today()
        out = []
        for w in workers:
            months = months_between(w.start_date, today) if w.start_date else 0
            earned = (rate * months).quantize(Decimal("0.1"))
            t = Decimal(taken.get(w.id, 0))
            opening = Decimal(w.leave_opening or 0)
            out.append(
                LeaveOut(
                    worker_id=w.id,
                    worker_name=w.name,
                    worker_type=w.worker_type,
                    since=w.start_date,
                    months_worked=months,
                    earned=earned,
                    opening=opening,
                    taken=t,
                    balance=opening + earned - t,
                )
            )
        return out
