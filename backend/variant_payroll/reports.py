"""Labor-cost reports (phase 5): what the site workforce costs, month by month.

For a project and a range of months it adds up:
    * salaries - gross pay of the month (closed months as frozen, open months as preview)
    * CNSS employer share - an extra company cost on top of gross
    * piece-rate tasks - claims approved by the engineer (dated in the month)
and sets them against the project budget (the whole budget, and the labor
budget lines if the project has budget categories for salaries/tasks/CNSS).

It also shows what is still owed: unpaid salaries, approved tasks not yet
paid, open loans and the advances handed out in the period.
"""

from __future__ import annotations

import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.loans import loan_remaining
from app.modules.variant_payroll.models import Advance, Loan, PieceTask, TaskClaim, Worker
from app.modules.variant_payroll.payrun import PayRunService, _month_bounds, _next_month

ZERO = Decimal("0")
LABOR_CATEGORIES = ("رواتب وأجور", "أعمال بالقطعة", "ضمان اجتماعي")


def month_range(start: str, end: str, limit: int = 24) -> list[str]:
    out, m = [], start
    while m <= end and len(out) < limit:
        out.append(m)
        m = _next_month(m)
    return out


class ReportService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.payrun = PayRunService(session)

    async def _budget(self, project_id: uuid.UUID) -> tuple[Decimal, Decimal]:
        """(whole project budget, labor budget lines)."""
        try:
            from app.modules.finance.models import ProjectBudget
        except Exception:
            return ZERO, ZERO
        rows = (
            await self.session.execute(
                select(ProjectBudget.category, ProjectBudget.original_budget, ProjectBudget.revised_budget).where(
                    ProjectBudget.project_id == project_id
                )
            )
        ).all()
        total = labor = ZERO
        for cat, orig, rev in rows:
            amount = Decimal(rev or 0) or Decimal(orig or 0)
            total += amount
            if (cat or "").strip() in LABOR_CATEGORIES:
                labor += amount
        return pm.money(total), pm.money(labor)

    async def project(self, project_id: uuid.UUID, start: str, end: str, user_id: str, role: str) -> dict:
        months = month_range(start, end)
        first, _ = _month_bounds(months[0])
        _, last = _month_bounds(months[-1])
        rows = []
        per_worker: dict[str, dict] = {}

        claims = (
            await self.session.execute(
                select(TaskClaim, PieceTask)
                .join(PieceTask, PieceTask.id == TaskClaim.task_id)
                .where(
                    TaskClaim.project_id == project_id,
                    TaskClaim.status.in_(("approved", "paid")),
                    TaskClaim.claim_date >= first,
                    TaskClaim.claim_date <= last,
                )
            )
        ).all()
        advances = (
            await self.session.execute(
                select(Advance).where(
                    Advance.project_id == project_id,
                    Advance.kind.in_(("advance", "expense")),
                    Advance.advance_date >= first,
                    Advance.advance_date <= last,
                )
            )
        ).scalars().all()
        loans_given = (
            await self.session.execute(
                select(Loan).where(Loan.project_id == project_id, Loan.loan_date >= first, Loan.loan_date <= last)
            )
        ).scalars().all()

        today_month = date.today().strftime("%Y-%m")
        for m in months:
            ms, me = _month_bounds(m)
            if m > today_month:
                pr = None
            else:
                pr = await self.payrun.payroll(project_id, m, user_id, role)
            lines = pr.lines if pr else []
            gross = pm.money(sum((ln.gross for ln in lines), ZERO))
            cnss_er = pm.money(sum((ln.cnss_employer for ln in lines), ZERO))
            net = pm.money(sum((ln.net_pay for ln in lines), ZERO))
            unpaid = pm.money(sum((ln.due for ln in lines if not ln.paid), ZERO)) if pr and pr.status != "preview" else ZERO
            t_month = [(c, t) for c, t in claims if ms <= c.claim_date <= me]
            tasks = pm.money(sum((c.amount for c, _ in t_month), ZERO))
            adv = pm.money(sum((a.amount for a in advances if ms <= a.advance_date <= me and a.kind not in ("credit", "refund")), ZERO))
            lent = pm.money(sum((ln.amount for ln in loans_given if ms <= ln.loan_date <= me), ZERO))
            rows.append(
                {
                    "month": m,
                    "status": pr.status if pr else "future",
                    "workers": len(lines),
                    "gross": gross,
                    "cnss_employer": cnss_er,
                    "net": net,
                    "tasks": tasks,
                    "total": pm.money(gross + cnss_er + tasks),
                    "advances_given": adv,
                    "loans_given": lent,
                    "salaries_unpaid": unpaid,
                }
            )
            for ln in lines:
                key = str(ln.worker_id)
                pw = per_worker.setdefault(
                    key,
                    {"worker_id": key, "name": ln.worker_name, "type": ln.worker_type, "months": 0,
                     "days": ZERO, "absent": 0, "gross": ZERO, "net": ZERO, "advances": ZERO,
                     "loan_installments": ZERO, "tasks": ZERO},
                )
                pw["months"] += 1
                pw["days"] += Decimal(ln.days_present)
                pw["absent"] += ln.days_absent
                pw["gross"] += ln.gross
                pw["net"] += ln.net_pay
                pw["advances"] += ln.advances + ln.cash_paid
                pw["loan_installments"] += ln.loan_installment
            for c, t in t_month:
                key = str(t.worker_id) if t.worker_id else f"task:{t.assignee_name}"
                pw = per_worker.setdefault(
                    key,
                    {"worker_id": key, "name": t.assignee_name, "type": "task" if not t.worker_id else "", "months": 0,
                     "days": ZERO, "absent": 0, "gross": ZERO, "net": ZERO, "advances": ZERO,
                     "loan_installments": ZERO, "tasks": ZERO},
                )
                pw["tasks"] += c.amount

        budget, labor_budget = await self._budget(project_id)
        total = pm.money(sum((r["total"] for r in rows), ZERO))

        # What is still owed today (not limited to the period).
        tasks_unpaid = (
            await self.session.execute(
                select(func.coalesce(func.sum(TaskClaim.amount - TaskClaim.paid_amount), 0)).where(
                    TaskClaim.project_id == project_id, TaskClaim.status == "approved"
                )
            )
        ).scalar_one()
        open_loans = (
            await self.session.execute(
                select(Loan).join(Worker, Worker.id == Loan.worker_id).where(Worker.project_id == project_id)
            )
        ).scalars().all()
        loans_open = pm.money(sum((loan_remaining(ln) for ln in open_loans), ZERO))

        for pw in per_worker.values():
            pw["total"] = pm.money(pw["gross"] + pw["tasks"])
            for k in ("gross", "net", "advances", "loan_installments", "tasks", "days"):
                pw[k] = pm.money(pw[k]) if k != "days" else pw[k]

        return {
            "project_id": str(project_id),
            "project_name": await self.payrun.base._project_name(project_id),
            "from": months[0],
            "to": months[-1],
            "months": rows,
            "workers": sorted(per_worker.values(), key=lambda x: -x["total"]),
            "totals": {
                "gross": pm.money(sum((r["gross"] for r in rows), ZERO)),
                "cnss_employer": pm.money(sum((r["cnss_employer"] for r in rows), ZERO)),
                "tasks": pm.money(sum((r["tasks"] for r in rows), ZERO)),
                "total": total,
                "advances_given": pm.money(sum((r["advances_given"] for r in rows), ZERO)),
                "loans_given": pm.money(sum((r["loans_given"] for r in rows), ZERO)),
                "salaries_unpaid": pm.money(sum((r["salaries_unpaid"] for r in rows), ZERO)),
                "tasks_unpaid": pm.money(Decimal(tasks_unpaid or 0)),
                "loans_open": loans_open,
            },
            "budget": budget,
            "labor_budget": labor_budget,
            "share_of_budget": (pm.money(total * 100 / budget) if budget > 0 else None),
            "share_of_labor_budget": (pm.money(total * 100 / labor_budget) if labor_budget > 0 else None),
        }
