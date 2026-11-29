"""Piece-rate tasks (phase 4): jobs paid by the piece or as a lump sum.

Flow:
    1. The engineer (or a manager) creates a task: who does it, quantity, unit
       rate, optional bill-of-quantities item.
    2. The foreman reports work done (a claim): part of the quantity or "all of it".
    3. The engineer approves or rejects the claim. Approval creates one payable
       invoice for that claim, in the project's finance, so the budget and the
       statement of account see it.
    4. A manager pays the claim, in full or in parts; the invoice turns "paid"
       when nothing is left on it.

Tasks stay outside the monthly payroll on purpose: a job is settled on its own.
"""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll.models import PieceTask, TaskClaim, Worker
from app.modules.variant_payroll.schemas import (
    BoqItemOut,
    ClaimDecision,
    ClaimIn,
    ClaimOut,
    ClaimPayIn,
    TaskIn,
    TaskListOut,
    TaskOut,
    TaskUpdate,
)
from app.modules.variant_payroll.service import MANAGER_ROLES, PayrollService

logger = logging.getLogger(__name__)

ZERO = Decimal("0")
COST_CATEGORY = "أعمال بالقطعة"
DONE = ("approved", "paid")


def money(v: Decimal) -> Decimal:
    return Decimal(v).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def qty(v: Decimal) -> Decimal:
    return Decimal(v).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


def task_code(seq: int) -> str:
    return f"M-{seq:03d}"


class TaskService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.base = PayrollService(session)

    # ── helpers ─────────────────────────────────────────────────────────────

    async def _get(self, project_id: uuid.UUID, task_id: uuid.UUID) -> PieceTask:
        t = await self.session.get(PieceTask, task_id)
        if t is None or t.project_id != project_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Task not found")
        return t

    async def _can_approve(self, project_id: uuid.UUID, user_id: str, role: str) -> bool:
        return self.base._can_approve(await self.base.get_settings(project_id), user_id, role)

    async def _require_approver(self, project_id: uuid.UUID, user_id: str, role: str) -> None:
        if not await self._can_approve(project_id, user_id, role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the engineer or a manager can do this")

    @staticmethod
    def _figures(t: PieceTask) -> dict[str, Decimal]:
        done = sum((c.quantity for c in t.claims if c.status in DONE), ZERO)
        pending = sum((c.quantity for c in t.claims if c.status == "submitted"), ZERO)
        approved = sum((c.amount for c in t.claims if c.status in DONE), ZERO)
        paid = sum((c.paid_amount for c in t.claims if c.status in DONE), ZERO)
        return {
            "done_qty": qty(done),
            "pending_qty": qty(pending),
            "approved_amount": money(approved),
            "paid_amount": money(paid),
            "unpaid_amount": money(approved - paid),
        }

    async def _out(self, tasks: list[PieceTask]) -> list[TaskOut]:
        users: set[str] = set()
        inv_ids: set[uuid.UUID] = set()
        for t in tasks:
            for c in t.claims:
                users.update(u for u in (c.submitted_by, c.approved_by) if u)
                if c.invoice_id:
                    inv_ids.add(c.invoice_id)
        names = await self.base._user_names(users) if users else {}
        numbers: dict[uuid.UUID, str] = {}
        if inv_ids:
            try:
                from app.modules.finance.models import Invoice

                res = await self.session.execute(
                    select(Invoice.id, Invoice.invoice_number).where(Invoice.id.in_(inv_ids))
                )
                numbers = dict(res.all())
            except Exception:
                logger.exception("variant_payroll: invoice numbers")
        out = []
        for t in tasks:
            o = TaskOut.model_validate(t)
            o.code = task_code(t.seq)
            for k, v in self._figures(t).items():
                setattr(o, k, v)
            claims = []
            for c in t.claims:
                co = ClaimOut.model_validate(c)
                co.submitted_by_name = names.get(str(c.submitted_by), "") if c.submitted_by else ""
                co.approved_by_name = names.get(str(c.approved_by), "") if c.approved_by else ""
                co.invoice_number = numbers.get(c.invoice_id) if c.invoice_id else None
                claims.append(co)
            o.claims = claims
            out.append(o)
        return out

    async def _notify(self, user_ids: list, title_key: str, body_key: str, ctx: dict, project_id: uuid.UUID,
                      task_id: uuid.UUID, ntype: str = "submittal_submitted") -> None:
        user_ids = [u for u in user_ids if u]
        if not user_ids:
            return
        try:
            from app.modules.notifications.service import NotificationService

            async with self.session.begin_nested():  # a failed notification must not undo the work
                await NotificationService(self.session).notify_users(
                    user_ids,
                    ntype,
                    title_key,
                    body_key=body_key,
                    body_context=ctx,
                    entity_type="variant_payroll_task",
                    entity_id=str(task_id),
                    action_url=f"/monthly-payroll?project={project_id}&tab=tasks&task={task_id}",
                )
        except Exception:
            logger.exception("variant_payroll: task notification failed")

    # ── tasks ───────────────────────────────────────────────────────────────

    async def list(self, project_id: uuid.UUID, user_id: str, role: str) -> TaskListOut:
        res = await self.session.execute(
            select(PieceTask).where(PieceTask.project_id == project_id).order_by(PieceTask.seq.desc())
        )
        tasks = await self._out(list(res.scalars().all()))
        live = [t for t in tasks if t.status != "cancelled"]
        totals = {
            "total": money(sum((t.total for t in live), ZERO)),
            "approved_amount": money(sum((t.approved_amount for t in live), ZERO)),
            "paid_amount": money(sum((t.paid_amount for t in live), ZERO)),
            "unpaid_amount": money(sum((t.unpaid_amount for t in live), ZERO)),
        }
        return TaskListOut(
            tasks=tasks,
            totals=totals,
            can_approve=await self._can_approve(project_id, user_id, role),
            can_pay=role in MANAGER_ROLES,
        )

    async def one(self, project_id: uuid.UUID, task_id: uuid.UUID) -> TaskOut:
        return (await self._out([await self._get(project_id, task_id)]))[0]

    async def create(self, project_id: uuid.UUID, data: TaskIn, user_id: str, role: str) -> PieceTask:
        await self._require_approver(project_id, user_id, role)
        contact_id = None
        name = (data.assignee_name or "").strip()
        phone = data.assignee_phone
        if data.worker_id:
            w = await self.session.get(Worker, data.worker_id)
            if w is None:
                raise HTTPException(422, "Worker not found")
            name, phone, contact_id = w.name, w.phone, w.contact_id
            if contact_id is None:
                contact_id = w.contact_id = await self.base._ensure_contact(w.name, w.phone, user_id)
        elif not name:
            raise HTTPException(422, "Choose a worker or write the name of the person doing the task")
        else:
            contact_id = await self.base._ensure_contact(name, phone, user_id)
        if data.due_date and data.start_date and data.due_date < data.start_date:
            raise HTTPException(422, "The due date is before the start date")
        seq = (
            await self.session.execute(
                select(func.coalesce(func.max(PieceTask.seq), 0)).where(PieceTask.project_id == project_id)
            )
        ).scalar_one() + 1
        t = PieceTask(
            project_id=project_id,
            seq=seq,
            title=data.title.strip(),
            description=data.description,
            worker_id=data.worker_id,
            assignee_name=name,
            assignee_phone=phone,
            contact_id=contact_id,
            boq_position_id=data.boq_position_id,
            boq_label=data.boq_label,
            unit=data.unit.strip(),
            quantity=qty(data.quantity),
            unit_rate=money(data.unit_rate),
            total=money(data.quantity * data.unit_rate),
            start_date=data.start_date,
            due_date=data.due_date,
            status="open",
            created_by=user_id,
            notes=data.notes,
            claims=[],
        )
        self.session.add(t)
        await self.session.flush()
        settings = await self.base.get_settings(project_id)
        if settings.foreman_user_id and str(settings.foreman_user_id) != str(user_id):
            await self._notify(
                [settings.foreman_user_id],
                "variant_payroll.notify.task_new_title",
                "variant_payroll.notify.task_new_body",
                {"project": await self.base._project_name(project_id), "task": t.title, "who": t.assignee_name},
                project_id,
                t.id,
            )
        return t

    async def update(self, project_id: uuid.UUID, task_id: uuid.UUID, data: TaskUpdate, user_id: str,
                     role: str) -> PieceTask:
        await self._require_approver(project_id, user_id, role)
        t = await self._get(project_id, task_id)
        fields = data.model_dump(exclude_unset=True)
        has_approved = any(c.status in DONE for c in t.claims)
        if ("quantity" in fields or "unit_rate" in fields) and has_approved:
            # Approved claims are invoiced: the rate is fixed, the quantity can only grow.
            if "unit_rate" in fields and money(fields["unit_rate"]) != t.unit_rate:
                raise HTTPException(409, "The rate cannot change after a claim was approved")
            done = self._figures(t)["done_qty"]
            if "quantity" in fields and qty(fields["quantity"]) < done:
                raise HTTPException(409, "The quantity cannot be less than what is already approved")
        new_status = fields.pop("status", None)
        for k, v in fields.items():
            if k == "quantity":
                v = qty(v)
            elif k == "unit_rate":
                v = money(v)
            setattr(t, k, v)
        t.total = money(t.quantity * t.unit_rate)
        if new_status and new_status != t.status:
            if new_status == "cancelled":
                if has_approved:
                    raise HTTPException(409, "Work was already approved on this task: close it instead")
                for c in t.claims:
                    if c.status == "submitted":
                        c.status = "rejected"
                        c.reject_reason = "أُلغيت المهمة"
                t.status = "cancelled"
            elif new_status == "closed":
                # Stop here: what was approved is what the job cost.
                if any(c.status == "submitted" for c in t.claims):
                    raise HTTPException(409, "Approve or reject the waiting claims first")
                t.status = "closed"
            elif new_status == "open":
                t.status = self._progress_status(t)
        elif t.status in ("open", "in_progress", "completed"):
            t.status = self._progress_status(t)
        await self.session.flush()
        return t

    def _progress_status(self, t: PieceTask) -> str:
        f = self._figures(t)
        if f["done_qty"] >= t.quantity:
            return "completed"
        if f["done_qty"] > 0 or f["pending_qty"] > 0:
            return "in_progress"
        return "open"

    async def delete(self, project_id: uuid.UUID, task_id: uuid.UUID, user_id: str, role: str) -> None:
        await self._require_approver(project_id, user_id, role)
        t = await self._get(project_id, task_id)
        if any(c.status in DONE for c in t.claims):
            raise HTTPException(409, "Work was already approved on this task: close it instead")
        await self.session.delete(t)
        await self.session.flush()

    # ── claims ──────────────────────────────────────────────────────────────

    async def add_claim(self, project_id: uuid.UUID, task_id: uuid.UUID, data: ClaimIn, user_id: str) -> TaskClaim:
        t = await self._get(project_id, task_id)
        if t.status in ("closed", "cancelled", "completed"):
            raise HTTPException(409, "This task is finished")
        if data.claim_date > date.today():
            raise HTTPException(422, "The date cannot be in the future")
        f = self._figures(t)
        left = qty(t.quantity - f["done_qty"] - f["pending_qty"])
        if left <= 0:
            raise HTTPException(409, "All the quantity is already reported")
        q = left if data.complete else qty(data.quantity or ZERO)
        if q <= 0:
            raise HTTPException(422, "Write the quantity done")
        if q > left:
            raise HTTPException(422, f"Only {left} {t.unit} are left on this task")
        seq = max((c.seq for c in t.claims), default=0) + 1
        c = TaskClaim(
            task_id=t.id,
            project_id=project_id,
            seq=seq,
            claim_date=data.claim_date,
            quantity=q,
            amount=money(q * t.unit_rate),
            note=data.note,
            status="submitted",
            submitted_by=user_id,
        )
        t.claims.append(c)
        t.status = "in_progress"
        await self.session.flush()
        settings = await self.base.get_settings(project_id)
        if settings.approver_user_id and str(settings.approver_user_id) != str(user_id):
            await self._notify(
                [settings.approver_user_id],
                "variant_payroll.notify.claim_title",
                "variant_payroll.notify.claim_body",
                {
                    "project": await self.base._project_name(project_id),
                    "task": t.title,
                    "who": t.assignee_name,
                    "qty": f"{q.normalize():f} {t.unit}",
                    "amount": f"{c.amount:,.0f}",
                },
                project_id,
                t.id,
            )
        return c

    async def _claim(self, project_id: uuid.UUID, task_id: uuid.UUID, claim_id: uuid.UUID) -> tuple[PieceTask, TaskClaim]:
        t = await self._get(project_id, task_id)
        c = next((c for c in t.claims if c.id == claim_id), None)
        if c is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Claim not found")
        return t, c

    async def delete_claim(self, project_id: uuid.UUID, task_id: uuid.UUID, claim_id: uuid.UUID) -> None:
        t, c = await self._claim(project_id, task_id, claim_id)
        if c.status not in ("submitted", "rejected"):
            raise HTTPException(409, "An approved claim cannot be deleted")
        t.claims.remove(c)
        await self.session.flush()
        if t.status in ("open", "in_progress"):
            t.status = self._progress_status(t)
        await self.session.flush()

    async def decide(self, project_id: uuid.UUID, task_id: uuid.UUID, claim_id: uuid.UUID, data: ClaimDecision,
                     user_id: str, role: str) -> TaskClaim:
        from app.modules.finance.schemas import InvoiceCreate, InvoiceLineItemCreate
        from app.modules.finance.service import FinanceService

        await self._require_approver(project_id, user_id, role)
        t, c = await self._claim(project_id, task_id, claim_id)
        if c.status != "submitted":
            raise HTTPException(409, "This claim was already decided")
        settings = await self.base.get_settings(project_id)
        pname = await self.base._project_name(project_id)
        if not data.approve:
            c.status = "rejected"
            c.reject_reason = (data.reason or "").strip() or None
            c.approved_by = user_id
            c.approved_at = datetime.now(UTC)
            t.status = self._progress_status(t)
            await self.session.flush()
            await self._notify(
                [c.submitted_by] if c.submitted_by and str(c.submitted_by) != str(user_id) else [],
                "variant_payroll.notify.claim_rejected_title",
                "variant_payroll.notify.claim_rejected_body",
                {"project": pname, "task": t.title, "reason": c.reject_reason or "-"},
                project_id,
                t.id,
            )
            return c
        if t.contact_id is None:
            t.contact_id = await self.base._ensure_contact(t.assignee_name, t.assignee_phone, user_id)
        detail = (
            f"مهمة {task_code(t.seq)}: {t.title}\n"
            f"المنفّذ: {t.assignee_name}\n"
            f"الدفعة رقم {c.seq}: {c.quantity.normalize():f} {t.unit} × {t.unit_rate:,.2f} = {c.amount:,.2f}"
            + (f"\nبند جدول الكميات: {t.boq_label}" if t.boq_label else "")
            + (f"\n{c.note}" if c.note else "")
        )
        fin = FinanceService(self.session)
        inv = await fin.create_invoice(
            InvoiceCreate(
                project_id=project_id,
                contact_id=str(t.contact_id) if t.contact_id else None,
                invoice_direction="payable",
                invoice_number=f"MHM-{t.seq:03d}-{c.seq}-{str(t.id)[:4]}",
                invoice_date=c.claim_date.isoformat(),
                currency_code=settings.currency_code,
                amount_subtotal=str(c.amount),
                tax_amount="0",
                amount_total=str(c.amount),
                notes=detail,
                line_items=[
                    InvoiceLineItemCreate(
                        description=f"{t.title} - دفعة {c.seq}",
                        quantity=str(c.quantity),
                        unit=t.unit,
                        unit_rate=str(t.unit_rate),
                        amount=str(c.amount),
                        cost_category=COST_CATEGORY,
                    )
                ],
                metadata={"variant_payroll": {"task_id": str(t.id), "claim_id": str(c.id)}},
            ),
            user_id=user_id,
        )
        await fin.approve_invoice(inv.id, actor_id=user_id)
        c.invoice_id = inv.id
        c.status = "approved"
        c.approved_by = user_id
        c.approved_at = datetime.now(UTC)
        t.status = self._progress_status(t)
        await self.session.flush()
        if settings.foreman_user_id and str(settings.foreman_user_id) != str(user_id):
            await self._notify(
                [settings.foreman_user_id],
                "variant_payroll.notify.claim_approved_title",
                "variant_payroll.notify.claim_approved_body",
                {"project": pname, "task": t.title, "amount": f"{c.amount:,.0f}"},
                project_id,
                t.id,
                ntype="submittal_approved",
            )
        return c

    async def pay(self, project_id: uuid.UUID, task_id: uuid.UUID, claim_id: uuid.UUID, data: ClaimPayIn,
                  user_id: str, role: str) -> TaskClaim:
        from app.modules.finance.schemas import InvoiceUpdate, PaymentCreate
        from app.modules.finance.service import FinanceService

        if role not in MANAGER_ROLES:
            raise HTTPException(status.HTTP_403_FORBIDDEN, "Only a manager can record payments")
        t, c = await self._claim(project_id, task_id, claim_id)
        if c.status != "approved" or c.invoice_id is None:
            raise HTTPException(409, "Only an approved, unpaid claim can be paid")
        if data.payment_date > date.today():
            raise HTTPException(422, "The payment date cannot be in the future")
        left = money(c.amount - c.paid_amount)
        amount = money(data.amount) if data.amount is not None else left
        if amount > left:
            raise HTTPException(422, f"Only {left} is left to pay on this claim")
        settings = await self.base.get_settings(project_id)
        fin = FinanceService(self.session)
        await fin.create_payment(
            PaymentCreate(
                invoice_id=c.invoice_id,
                payment_date=data.payment_date.isoformat(),
                amount=str(amount),
                currency_code=settings.currency_code,
                reference=f"مهمة {task_code(t.seq)} - دفعة {c.seq}",
            ),
            actor_id=user_id,
        )
        c.paid_amount = money(c.paid_amount + amount)
        c.paid_date = data.payment_date
        if c.paid_amount >= c.amount:
            c.status = "paid"
            await fin.update_invoice(c.invoice_id, InvoiceUpdate(status="paid"))
        await self.session.flush()
        return c

    # ── bill of quantities (read-only) ───────────────────────────────────────

    async def boq_items(self, project_id: uuid.UUID, text: str | None, limit: int = 30) -> list[BoqItemOut]:
        try:
            from app.modules.boq.models import BOQ, Position
        except Exception:
            return []
        q = (
            select(Position, BOQ.name)
            .join(BOQ, BOQ.id == Position.boq_id)
            .where(BOQ.project_id == project_id, Position.unit != "")
            .order_by(BOQ.name, Position.ordinal)
            .limit(limit)
        )
        if text:
            like = f"%{text.strip()}%"
            q = q.where(Position.description.ilike(like) | Position.ordinal.ilike(like))
        res = await self.session.execute(q)
        return [
            BoqItemOut(
                id=p.id,
                ordinal=p.ordinal or "",
                description=(p.description or "")[:300],
                unit=p.unit or "",
                quantity=str(p.quantity or "0"),
                boq_name=bname or "",
            )
            for p, bname in res.all()
        ]
