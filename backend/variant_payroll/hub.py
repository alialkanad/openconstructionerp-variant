"""Project page (لوحة المشروع): everything about one project in one answer.

Workers with this month's pay and what each holds, payroll status, floats,
piece-rate tasks, money (expenses by category, sales and collection, budget),
schedule progress, and a list of what needs attention now.
"""

from __future__ import annotations

import logging
import uuid
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import AttendanceSheet, Custody, PieceTask, TaskClaim, Worker

logger = logging.getLogger(__name__)
ZERO = Decimal("0")
SKIP_STATUSES = ("draft", "cancelled", "credit_note_issued")


def _d(v) -> Decimal:
    try:
        return Decimal(str(v or 0))
    except Exception:  # noqa: BLE001
        return ZERO


class HubService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def _project(self, project_id: uuid.UUID) -> dict:
        from app.modules.projects.models import Project

        p = await self.session.get(Project, project_id)
        if p is None:
            return {"id": str(project_id), "name": "", "description": "", "status": "", "currency": ""}
        return {
            "id": str(p.id),
            "name": p.name,
            "description": p.description or "",
            "status": p.status or "",
            "currency": p.currency or "",
        }

    async def _money(self, project_id: uuid.UUID) -> dict:
        try:
            from app.modules.finance.models import Invoice, InvoiceLineItem, Payment, ProjectBudget
        except Exception:  # noqa: BLE001
            return {}
        cats = (
            await self.session.execute(
                select(InvoiceLineItem.cost_category, func.sum(InvoiceLineItem.amount))
                .join(Invoice, Invoice.id == InvoiceLineItem.invoice_id)
                .where(
                    Invoice.project_id == project_id,
                    Invoice.invoice_direction == "payable",
                    Invoice.status.notin_(SKIP_STATUSES),
                )
                .group_by(InvoiceLineItem.cost_category)
            )
        ).all()
        by_cat = sorted(
            ({"category": c or "", "amount": str(pm.money(_d(a)))} for c, a in cats if _d(a) != 0),
            key=lambda r: -_d(r["amount"]),
        )
        expenses = pm.money(sum((_d(a) for _, a in cats), ZERO))

        async def paid(direction: str) -> Decimal:
            rows = (
                await self.session.execute(
                    select(Payment.is_refund, func.sum(Payment.amount))
                    .join(Invoice, Invoice.id == Payment.invoice_id)
                    .where(Invoice.project_id == project_id, Invoice.invoice_direction == direction)
                    .group_by(Payment.is_refund)
                )
            ).all()
            return pm.money(sum(((-_d(a) if r else _d(a)) for r, a in rows), ZERO))

        sales = (
            await self.session.execute(
                select(func.count(), func.sum(Invoice.amount_total)).where(
                    Invoice.project_id == project_id,
                    Invoice.invoice_direction == "receivable",
                    Invoice.status.notin_(SKIP_STATUSES),
                )
            )
        ).one()
        sales_total = pm.money(_d(sales[1]))
        received = await paid("receivable")
        spent = await paid("payable")
        budget_rows = (
            await self.session.execute(
                select(ProjectBudget.original_budget, ProjectBudget.revised_budget).where(
                    ProjectBudget.project_id == project_id
                )
            )
        ).all()
        budget = pm.money(sum(((_d(r) or _d(o)) for o, r in budget_rows), ZERO))
        return {
            "expenses": str(expenses),
            "expenses_paid": str(spent),
            "by_category": by_cat,
            "sales_count": int(sales[0] or 0),
            "sales": str(sales_total),
            "received": str(received),
            "to_collect": str(pm.money(sales_total - received)),
            "budget": str(budget),
            "budget_used_pct": str(pm.money(expenses * 100 / budget)) if budget > 0 else None,
        }

    async def _schedule(self, project_id: uuid.UUID) -> dict | None:
        try:
            from app.modules.schedule.models import Activity, Schedule
        except Exception:  # noqa: BLE001
            return None
        acts = (
            await self.session.execute(
                select(Activity).join(Schedule, Schedule.id == Activity.schedule_id).where(Schedule.project_id == project_id)
            )
        ).scalars().all()
        if not acts:
            return None
        parents = {a.parent_id for a in acts if a.parent_id}
        work = [a for a in acts if a.id not in parents and a.activity_type != "milestone"]
        today = date.today().isoformat()

        def w(a) -> int:
            return max(1, a.duration_days or 1)

        def pct(a) -> float:
            try:
                return float(a.progress_pct or 0)
            except ValueError:
                return 0.0

        total = sum(w(a) for a in work) or 1
        overall = sum(w(a) * pct(a) for a in work) / total
        late = [a for a in work if a.end_date[:10] < today and pct(a) < 100]
        running = [a for a in work if a.start_date[:10] <= today <= a.end_date[:10] and pct(a) < 100]
        nxt = sorted((a for a in work if a.start_date[:10] > today), key=lambda a: a.start_date)[:3]
        return {
            "activities": len(work),
            "progress": round(overall, 1),
            "done": sum(1 for a in work if pct(a) >= 100),
            "running": [{"name": a.name, "progress": pct(a), "end": a.end_date[:10]} for a in running[:5]],
            "late": [{"name": a.name, "progress": pct(a), "end": a.end_date[:10]} for a in late[:5]],
            "late_count": len(late),
            "next": [{"name": a.name, "start": a.start_date[:10]} for a in nxt],
            "start": min(a.start_date[:10] for a in acts),
            "end": max(a.end_date[:10] for a in acts),
        }

    async def hub(self, project_id: uuid.UUID, user_id: str, role: str) -> dict:
        from app.modules.variant_payroll.custody import CustodyService
        from app.modules.variant_payroll.payrun import PayRunService
        from app.modules.variant_payroll.service import PayrollService

        base = PayrollService(self.session)
        today = date.today()
        month = today.strftime("%Y-%m")
        out: dict = {"project": await self._project(project_id), "month": month}

        # ── workers and this month's pay ────────────────────────────────────
        workers = await base.list_workers(project_id, False)
        pr = await PayRunService(self.session).payroll(project_id, month, user_id, role)
        lines = {ln.worker_id: ln for ln in pr.lines}
        floats = await CustodyService(self.session).list(project_id)
        held: dict[uuid.UUID, Decimal] = {}
        for c in floats:
            if c.status == "open":
                held[c.worker_id] = held.get(c.worker_id, ZERO) + c.balance
        out["workers"] = [
            {
                "id": str(w.id),
                "name": w.name,
                "trade": w.trade,
                "phone": w.phone,
                "worker_type": w.worker_type,
                "salary": str(w.monthly_salary if w.worker_type != "daily" else w.daily_rate),
                "days_present": str(lines[w.id].days_present) if w.id in lines else "0",
                "earned": str(lines[w.id].net_pay) if w.id in lines else "0",
                "due": str(lines[w.id].due) if w.id in lines else "0",
                "float_held": str(pm.money(held.get(w.id, ZERO))),
            }
            for w in workers
        ]
        out["payroll"] = {
            "status": pr.status,
            "gross": str(pr.totals.get("gross", ZERO)),
            "net": str(pr.totals.get("net_pay", ZERO)),
            "due": str(pr.totals.get("due", ZERO)),
            "missing_sheets": [d.isoformat() for d in pr.missing_sheets],
        }

        # ── floats ──────────────────────────────────────────────────────────
        open_f = [c for c in floats if c.status == "open"]
        out["custody"] = {
            "open": len(open_f),
            "outstanding": str(pm.money(sum((c.balance for c in open_f), ZERO))),
            "old": [{"id": str(c.id), "seq": c.seq, "holder": c.worker_name, "days": c.age_days, "balance": str(c.balance)}
                    for c in open_f if c.age_days > 14],
        }

        # ── piece-rate tasks ────────────────────────────────────────────────
        tasks = (await self.session.execute(select(PieceTask).where(PieceTask.project_id == project_id))).scalars().all()
        pending_claims = (
            await self.session.execute(
                select(func.count()).select_from(TaskClaim).where(
                    TaskClaim.project_id == project_id, TaskClaim.status == "submitted"
                )
            )
        ).scalar_one()
        unpaid = (
            await self.session.execute(
                select(func.coalesce(func.sum(TaskClaim.amount - TaskClaim.paid_amount), 0)).where(
                    TaskClaim.project_id == project_id, TaskClaim.status == "approved"
                )
            )
        ).scalar_one()
        out["tasks"] = {
            "open": sum(1 for t in tasks if t.status in ("open", "in_progress")),
            "total": len(tasks),
            "pending_claims": int(pending_claims or 0),
            "unpaid": str(pm.money(_d(unpaid))),
        }

        # ── sheets waiting for approval ─────────────────────────────────────
        waiting = (
            await self.session.execute(
                select(AttendanceSheet.work_date).where(
                    AttendanceSheet.project_id == project_id, AttendanceSheet.status == "submitted"
                ).order_by(AttendanceSheet.work_date)
            )
        ).scalars().all()

        # ── money and schedule ──────────────────────────────────────────────
        try:
            out["money"] = await self._money(project_id)
        except Exception:  # noqa: BLE001
            logger.exception("variant_payroll: hub money")
            out["money"] = {}
        try:
            out["schedule"] = await self._schedule(project_id)
        except Exception:  # noqa: BLE001
            logger.exception("variant_payroll: hub schedule")
            out["schedule"] = None

        # ── what needs attention ────────────────────────────────────────────
        alerts = []
        if pr.missing_sheets:
            alerts.append({"kind": "missing_sheets", "count": len(pr.missing_sheets),
                           "last": pr.missing_sheets[-1].isoformat()})
        if waiting:
            alerts.append({"kind": "sheets_waiting", "count": len(waiting), "first": waiting[0].isoformat()})
        if out["tasks"]["pending_claims"]:
            alerts.append({"kind": "claims_waiting", "count": out["tasks"]["pending_claims"]})
        for c in out["custody"]["old"]:
            alerts.append({"kind": "old_float", "holder": c["holder"], "days": c["days"], "balance": c["balance"],
                           "seq": c["seq"]})
        if out["schedule"] and out["schedule"]["late_count"]:
            alerts.append({"kind": "late_activities", "count": out["schedule"]["late_count"]})
        # Closed months not paid yet.
        from app.modules.variant_payroll.models import PayRun

        unpaid_runs = (
            await self.session.execute(
                select(PayRun.month).where(PayRun.project_id == project_id, PayRun.status == "approved").order_by(PayRun.month)
            )
        ).scalars().all()
        for m in unpaid_runs:
            alerts.append({"kind": "payroll_unpaid", "month": m})
        out["alerts"] = alerts
        return out
