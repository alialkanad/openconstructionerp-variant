"""Worker profile: everything about one worker on one page.

Salary month by month (with what was taken and what is still owed), the daily
attendance, advances, bonuses and deductions, loans, floats he holds, piece-rate
tasks, leave balance and the projects he worked on.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import (
    Adjustment,
    Advance,
    AttendanceLine,
    AttendanceSheet,
    Custody,
    Loan,
    PieceTask,
    Worker,
)
from app.modules.variant_payroll.schemas import AdjustmentOut, AdvanceOut, AssignmentOut, WorkerOut
from app.modules.variant_payroll.service import PayrollService

ZERO = Decimal("0")


def _months(start: date, end: date) -> list[str]:
    out = []
    y, m = start.year, start.month
    while (y, m) <= (end.year, end.month):
        out.append(f"{y:04d}-{m:02d}")
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return out


def _bounds(month: str) -> tuple[date, date]:
    y, m = (int(x) for x in month.split("-"))
    nxt = date(y + 1, 1, 1) if m == 12 else date(y, m + 1, 1)
    return date(y, m, 1), date.fromordinal(nxt.toordinal() - 1)


class ProfileService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.base = PayrollService(session)

    async def profile(self, worker: Worker, user_id: str, role: str) -> dict:
        from app.modules.variant_payroll.custody import CustodyService
        from app.modules.variant_payroll.loans import LoanService
        from app.modules.variant_payroll.payrun import PayRunService
        from app.modules.variant_payroll.tasks import TaskService

        today = date.today()
        assigns = await self.base.assignments(worker.id)
        pnames: dict[uuid.UUID, str] = {a.project_id: n for a, n in assigns}
        if worker.project_id and worker.project_id not in pnames:
            pnames[worker.project_id] = await self.base._project_name(worker.project_id)
        start = min([a.from_date for a, _ in assigns] + [worker.start_date or today]) if assigns else (worker.start_date or today)
        start = min(start, today)

        # ── salary month by month ───────────────────────────────────────────
        # Up to this month, or later when an advance was moved to a later month.
        last = (
            await self.session.execute(
                select(Advance.apply_month).where(Advance.worker_id == worker.id, Advance.apply_month.is_not(None))
            )
        ).scalars().all()
        end = today
        if last:
            lm = max(last)
            end = max(end, _bounds(lm)[0])
        prs = PayRunService(self.session)
        months = []
        for month in _months(start, end):
            ms, me = _bounds(month)
            projects = [a.project_id for a, _ in assigns if a.from_date <= me and (a.to_date is None or a.to_date >= ms)]
            if not projects and worker.project_id and ms > today:
                projects = [worker.project_id]
            for pid in dict.fromkeys(projects):
                pr = await prs.payroll(pid, month, user_id, role)
                ln = next((x for x in pr.lines if x.worker_id == worker.id), None)
                if ln is None:
                    continue
                months.append({
                    "month": month,
                    "project_id": str(pid),
                    "project_name": pnames.get(pid, ""),
                    "status": pr.status,
                    "line": ln.model_dump(mode="json"),
                })
        owed = pm.money(sum(
            (Decimal(str(m["line"]["due"])) for m in months if not m["line"].get("paid")),
            ZERO,
        ))
        earned_total = pm.money(sum((Decimal(str(m["line"]["net_pay"])) for m in months), ZERO))

        # ── attendance (last 62 days, newest first) ─────────────────────────
        since = date.fromordinal(today.toordinal() - 62)
        att = (
            await self.session.execute(
                select(AttendanceSheet.work_date, AttendanceSheet.project_id, AttendanceSheet.status,
                       AttendanceLine.status, AttendanceLine.paid_amount, AttendanceLine.notes)
                .join(AttendanceLine, AttendanceLine.sheet_id == AttendanceSheet.id)
                .where(AttendanceLine.worker_id == worker.id, AttendanceSheet.work_date >= since)
                .order_by(AttendanceSheet.work_date.desc())
            )
        ).all()
        attendance = [
            {"date": d.isoformat(), "project_name": pnames.get(p, ""), "sheet_status": ss, "status": st,
             "paid_amount": str(pa or 0), "notes": n}
            for d, p, ss, st, pa, n in att
        ]

        # ── advances, adjustments ───────────────────────────────────────────
        advs = (
            await self.session.execute(
                select(Advance).where(Advance.worker_id == worker.id).order_by(Advance.advance_date.desc(), Advance.created_at.desc())
            )
        ).scalars().all()
        advances = []
        for a in advs:
            o = AdvanceOut.model_validate(a).model_dump(mode="json")
            o["worker_name"] = worker.name
            o["project_name"] = pnames.get(a.project_id, "")
            advances.append(o)
        adjs = (
            await self.session.execute(
                select(Adjustment).where(Adjustment.worker_id == worker.id).order_by(Adjustment.month.desc())
            )
        ).scalars().all()
        adjustments = []
        for a in adjs:
            o = AdjustmentOut.model_validate(a).model_dump(mode="json")
            o["worker_name"] = worker.name
            o["project_name"] = pnames.get(a.project_id, "")
            adjustments.append(o)

        # ── loans, floats, tasks, leave ─────────────────────────────────────
        loans_rows = (await self.session.execute(select(Loan).where(Loan.worker_id == worker.id))).scalars().all()
        loans = [x.model_dump(mode="json") for x in await LoanService(self.session)._out(list(loans_rows))]
        cust_rows = (
            await self.session.execute(
                select(Custody).where(Custody.worker_id == worker.id).order_by(Custody.issue_date.desc())
            )
        ).scalars().all()
        custody = [x.model_dump(mode="json") for x in await CustodyService(self.session)._out(list(cust_rows))]
        task_rows = (
            await self.session.execute(
                select(PieceTask).where(PieceTask.worker_id == worker.id).order_by(PieceTask.created_at.desc())
            )
        ).scalars().all()
        tasks = [x.model_dump(mode="json") for x in await TaskService(self.session)._out(list(task_rows))]
        leave = None
        if worker.project_id and worker.worker_type != "daily":
            rows = await LoanService(self.session).leave(worker.project_id)
            row = next((r for r in rows if r.worker_id == worker.id), None)
            leave = row.model_dump(mode="json") if row else None

        assignments = []
        for a, n in assigns:
            o = AssignmentOut.model_validate(a)
            o.project_name = n
            assignments.append(o.model_dump(mode="json"))

        held = pm.money(sum((Decimal(str(c["balance"])) for c in custody if c["status"] == "open"), ZERO))
        loans_left = pm.money(sum((Decimal(str(x["remaining"])) for x in loans), ZERO))
        return {
            "worker": WorkerOut.model_validate(worker).model_dump(mode="json"),
            "project_name": pnames.get(worker.project_id, "") if worker.project_id else "",
            "assignments": assignments,
            "months": months,
            "attendance": attendance,
            "advances": advances,
            "adjustments": adjustments,
            "loans": loans,
            "custody": custody,
            "tasks": tasks,
            "leave": leave,
            "summary": {
                "earned_total": str(earned_total),
                "owed": str(owed),
                "float_held": str(held),
                "loans_left": str(loans_left),
                "open_tasks": sum(1 for t in tasks if t.get("status") in ("open", "in_progress")),
                "leave_balance": leave["balance"] if leave else None,
            },
        }
