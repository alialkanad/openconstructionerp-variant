"""Floats (عهد): company money held by a person until he accounts for it.

A float is given to one person on the project (a foreman, a supervisor). It is
not his money: it is not taken from his salary and it is not a cost yet. He
then reports how he used it, line by line:

* ``worker``  - paid to a worker: recorded as an advance on that worker, so it
  is taken from that worker's salary when his month is closed;
* ``expense`` - a purchase or other spending: booked at once as a paid company
  expense in the project's finance, under the chosen category;
* ``return``  - cash handed back.

What is left is always shown. Closing settles it: a positive remainder is
returned, carried into a new float, or turned into an advance on the holder's
salary; an overspend is paid back to him in cash or credited to his salary.
Reopening removes what the closing created.
"""

from __future__ import annotations

import logging
import uuid
from datetime import date
from decimal import Decimal

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.variant_payroll import payroll_math as pm
from app.modules.variant_payroll.models import Advance, Custody, CustodyItem, Worker
from app.modules.variant_payroll.schemas import (
    AdvanceIn,
    CustodyCloseIn,
    CustodyIn,
    CustodyItemIn,
    CustodyItemOut,
    CustodyOut,
)
from app.modules.variant_payroll.service import PayrollService

logger = logging.getLogger(__name__)
ZERO = Decimal("0")
OUT_KINDS = ("worker", "expense", "return", "carry", "to_salary")
IN_KINDS = ("payback", "from_salary")
DEFAULT_CATEGORY = "مصروفات عامة"


def custody_balance(c: Custody) -> Decimal:
    out = sum((i.amount for i in c.items if i.kind in OUT_KINDS), ZERO)
    back = sum((i.amount for i in c.items if i.kind in IN_KINDS), ZERO)
    return pm.money(c.amount - out + back)


def item_invoice_number(c: Custody, it: CustodyItem) -> str:
    return f"AHD-{c.seq:03d}-{str(it.id)[:6]}"


class CustodyService:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.base = PayrollService(session)

    # ── helpers ─────────────────────────────────────────────────────────────

    async def _require_approver(self, project_id: uuid.UUID, user_id: str, role: str) -> None:
        if not self.base._can_approve(await self.base.get_settings(project_id), user_id, role):
            raise HTTPException(status.HTTP_403_FORBIDDEN, "إعطاء العهد وإقفالها للمهندس أو المدير فقط")

    async def _get(self, project_id: uuid.UUID, custody_id: uuid.UUID) -> Custody:
        c = await self.session.get(Custody, custody_id)
        if c is None or c.project_id != project_id:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "العهدة غير موجودة")
        return c

    async def _out(self, rows: list[Custody]) -> list[CustodyOut]:
        wids = {c.worker_id for c in rows} | {i.worker_id for c in rows for i in c.items if i.worker_id}
        info: dict[uuid.UUID, tuple[str, str | None]] = {}
        if wids:
            res = await self.session.execute(select(Worker.id, Worker.name, Worker.phone).where(Worker.id.in_(wids)))
            info = {r[0]: (r[1], r[2]) for r in res.all()}
        today = date.today()
        out = []
        for c in rows:
            o = CustodyOut.model_validate(c)
            o.worker_name, o.worker_phone = info.get(c.worker_id, ("", None))
            o.spent = pm.money(sum((i.amount for i in c.items if i.kind in ("worker", "expense")), ZERO))
            o.returned = pm.money(sum((i.amount for i in c.items if i.kind == "return"), ZERO))
            o.balance = custody_balance(c)
            o.age_days = ((c.closed_date or today) - c.issue_date).days
            items = []
            for i in c.items:
                io = CustodyItemOut.model_validate(i)
                io.worker_name = info.get(i.worker_id, ("", None))[0] if i.worker_id else ""
                items.append(io)
            o.items = items
            out.append(o)
        return out

    async def _expense_invoice(self, c: Custody, it: CustodyItem, user_id: str) -> None:
        from app.modules.finance.schemas import InvoiceCreate, InvoiceLineItemCreate, InvoiceUpdate, PaymentCreate
        from app.modules.finance.service import FinanceService

        holder = await self.session.get(Worker, c.worker_id)
        settings = await self.base.get_settings(c.project_id)
        if holder is not None and holder.contact_id is None:
            holder.contact_id = await self.base._ensure_contact(holder.name, holder.phone, user_id)
        name = holder.name if holder else ""
        desc = f"عهدة {c.seq} ({name})" + (f": {it.note}" if it.note else "")
        fin = FinanceService(self.session)
        inv = await fin.create_invoice(
            InvoiceCreate(
                project_id=c.project_id,
                contact_id=str(holder.contact_id) if holder and holder.contact_id else None,
                invoice_direction="payable",
                invoice_number=item_invoice_number(c, it),
                invoice_date=it.item_date.isoformat(),
                currency_code=settings.currency_code,
                amount_subtotal=str(it.amount),
                tax_amount="0",
                amount_total=str(it.amount),
                notes=desc + "\nصُرف من عهدة نقدية.",
                line_items=[
                    InvoiceLineItemCreate(
                        description=desc[:500],
                        quantity="1",
                        unit="lot",
                        unit_rate=str(it.amount),
                        amount=str(it.amount),
                        cost_category=it.category or DEFAULT_CATEGORY,
                    )
                ],
                metadata={"variant_payroll": {"custody_id": str(c.id), "custody_item_id": str(it.id)}},
            ),
            user_id=user_id,
        )
        await fin.approve_invoice(inv.id, actor_id=user_id)
        await fin.create_payment(
            PaymentCreate(
                invoice_id=inv.id,
                payment_date=it.item_date.isoformat(),
                amount=str(it.amount),
                currency_code=settings.currency_code,
                reference=f"من عهدة {c.seq} مع {name}",
            ),
            actor_id=user_id,
        )
        await fin.update_invoice(inv.id, InvoiceUpdate(status="paid"))

    async def _cancel_invoice(self, c: Custody, it: CustodyItem) -> None:
        from app.modules.finance.models import Invoice
        from app.modules.finance.schemas import InvoiceUpdate
        from app.modules.finance.service import FinanceService

        inv_id = (
            await self.session.execute(
                select(Invoice.id).where(
                    Invoice.project_id == c.project_id, Invoice.invoice_number == item_invoice_number(c, it)
                )
            )
        ).scalar_one_or_none()
        if inv_id is not None:
            try:
                await FinanceService(self.session).update_invoice(inv_id, InvoiceUpdate(status="cancelled"))
            except Exception:  # noqa: BLE001
                logger.warning("variant_payroll: could not cancel float invoice %s", inv_id)

    async def _advance(self, c: Custody, worker_id: uuid.UUID, day: date, amount: Decimal, kind: str,
                       note: str, user_id: str) -> uuid.UUID:
        from app.modules.variant_payroll.payrun import PayRunService

        a = await PayRunService(self.session).add_advance(
            c.project_id, AdvanceIn(worker_id=worker_id, advance_date=day, amount=amount, kind=kind, note=note), user_id
        )
        return a.id

    async def _drop_advance(self, c: Custody, advance_id: uuid.UUID | None) -> None:
        from app.modules.variant_payroll.payrun import PayRunService

        if advance_id is None or await self.session.get(Advance, advance_id) is None:
            return
        await PayRunService(self.session).delete_advance(c.project_id, advance_id)

    # ── floats ──────────────────────────────────────────────────────────────

    async def list(self, project_id: uuid.UUID, worker_id: uuid.UUID | None = None) -> list[CustodyOut]:
        q = select(Custody).where(Custody.project_id == project_id)
        if worker_id is not None:
            q = q.where(Custody.worker_id == worker_id)
        res = await self.session.execute(q.order_by(Custody.status.desc(), Custody.issue_date.desc(), Custody.seq.desc()))
        return await self._out(list(res.scalars().all()))

    async def one(self, project_id: uuid.UUID, custody_id: uuid.UUID) -> CustodyOut:
        return (await self._out([await self._get(project_id, custody_id)]))[0]

    async def create(self, project_id: uuid.UUID, data: CustodyIn, user_id: str, role: str,
                     carried_from: uuid.UUID | None = None) -> Custody:
        if carried_from is None:
            await self._require_approver(project_id, user_id, role)
        if data.issue_date > date.today():
            raise HTTPException(422, "لا يمكن أن يكون تاريخ العهدة في المستقبل")
        w = await self.session.get(Worker, data.worker_id)
        if w is None or w.project_id != project_id:
            raise HTTPException(422, "العامل ليس على هذا المشروع")
        seq = (
            await self.session.execute(select(func.coalesce(func.max(Custody.seq), 0)).where(Custody.project_id == project_id))
        ).scalar_one() + 1
        c = Custody(
            project_id=project_id,
            worker_id=w.id,
            seq=seq,
            issue_date=data.issue_date,
            amount=pm.money(data.amount),
            purpose=(data.purpose or "").strip() or None,
            status="open",
            carried_from_id=carried_from,
            created_by=user_id,
            items=[],
        )
        self.session.add(c)
        await self.session.flush()
        return c

    async def delete(self, project_id: uuid.UUID, custody_id: uuid.UUID, user_id: str, role: str) -> None:
        await self._require_approver(project_id, user_id, role)
        c = await self._get(project_id, custody_id)
        if c.items:
            raise HTTPException(409, "احذف سطور الصرف أولاً")
        await self.session.delete(c)
        await self.session.flush()

    # ── lines ───────────────────────────────────────────────────────────────

    async def add_item(self, project_id: uuid.UUID, custody_id: uuid.UUID, data: CustodyItemIn, user_id: str) -> Custody:
        c = await self._get(project_id, custody_id)
        if c.status != "open":
            raise HTTPException(409, "العهدة مقفلة")
        if data.item_date > date.today():
            raise HTTPException(422, "لا يمكن أن يكون التاريخ في المستقبل")
        if data.item_date < c.issue_date:
            raise HTTPException(422, "التاريخ قبل تاريخ العهدة")
        amount = pm.money(data.amount)
        it = CustodyItem(
            custody_id=c.id,
            item_date=data.item_date,
            kind=data.kind,
            amount=amount,
            note=(data.note or "").strip() or None,
            created_by=user_id,
            closing=False,
        )
        if data.kind == "worker":
            if data.worker_id is None:
                raise HTTPException(422, "اختر العامل")
            if data.worker_id == c.worker_id:
                raise HTTPException(422, "لا يُدفع لصاحب العهدة من عهدته. سجّلها سلفة عليه عند الإقفال")
            w = await self.session.get(Worker, data.worker_id)
            name = w.name if w else ""
            it.worker_id = data.worker_id
            it.advance_id = await self._advance(
                c, data.worker_id, data.item_date, amount, "advance",
                f"من عهدة {c.seq}" + (f": {it.note}" if it.note else ""), user_id,
            )
            it.note = it.note or name
        elif data.kind == "expense":
            it.category = (data.category or "").strip() or DEFAULT_CATEGORY
        c.items.append(it)
        await self.session.flush()
        if data.kind == "expense":
            await self._expense_invoice(c, it, user_id)
        await self.session.flush()
        return c

    async def delete_item(self, project_id: uuid.UUID, custody_id: uuid.UUID, item_id: uuid.UUID) -> None:
        c = await self._get(project_id, custody_id)
        it = next((i for i in c.items if i.id == item_id), None)
        if it is None:
            raise HTTPException(404, "السطر غير موجود")
        if c.status != "open" or it.closing:
            raise HTTPException(409, "العهدة مقفلة")
        if it.kind == "worker":
            await self._drop_advance(c, it.advance_id)
        elif it.kind == "expense":
            await self._cancel_invoice(c, it)
        c.items.remove(it)
        await self.session.flush()

    # ── closing ─────────────────────────────────────────────────────────────

    async def close(self, project_id: uuid.UUID, custody_id: uuid.UUID, data: CustodyCloseIn,
                    user_id: str, role: str) -> Custody:
        await self._require_approver(project_id, user_id, role)
        c = await self._get(project_id, custody_id)
        if c.status != "open":
            raise HTTPException(409, "العهدة مقفلة")
        if data.close_date > date.today():
            raise HTTPException(422, "لا يمكن أن يكون التاريخ في المستقبل")
        bal = custody_balance(c)
        mode = data.mode
        if bal > 0 and mode not in ("return", "carry", "advance"):
            raise HTTPException(422, "اختر ماذا يحدث للمتبقي: يُرجع، يُنقل لعهدة جديدة، أو سلفة على راتبه")
        if bal < 0 and mode not in ("cash", "salary"):
            raise HTTPException(422, "صرف أكثر من العهدة: اختر هل يُدفع له الفرق نقداً أو يُضاف لحسابه في الرواتب")
        if bal == 0:
            mode = "none"
        amt = abs(bal)
        it: CustodyItem | None = None
        if mode == "return":
            it = CustodyItem(kind="return", note="إرجاع المتبقي عند الإقفال")
        elif mode == "carry":
            nxt = await self.create(
                project_id,
                CustodyIn(worker_id=c.worker_id, issue_date=data.close_date, amount=amt,
                          purpose=f"مرحّل من عهدة {c.seq}" + (f" - {c.purpose}" if c.purpose else "")),
                user_id, role, carried_from=c.id,
            )
            it = CustodyItem(kind="carry", note=f"نُقل إلى عهدة {nxt.seq}")
        elif mode == "advance":
            it = CustodyItem(kind="to_salary", note="المتبقي سلفة على راتبه")
            it.advance_id = await self._advance(c, c.worker_id, data.close_date, amt, "advance",
                                                f"متبقي عهدة {c.seq} لم يُرجع", user_id)
        elif mode == "cash":
            it = CustodyItem(kind="payback", note="دُفع له الفرق نقداً")
        elif mode == "salary":
            it = CustodyItem(kind="from_salary", note="الفرق أُضيف لحسابه في الرواتب")
            it.advance_id = await self._advance(c, c.worker_id, data.close_date, amt, "refund",
                                                f"صرف من جيبه زيادة على عهدة {c.seq}", user_id)
        if it is not None:
            it.item_date = data.close_date
            it.amount = amt
            it.closing = True
            it.created_by = user_id
            c.items.append(it)
        c.status = "closed"
        c.closed_date = data.close_date
        c.close_mode = mode
        await self.session.flush()
        return c

    async def reopen(self, project_id: uuid.UUID, custody_id: uuid.UUID, user_id: str, role: str) -> Custody:
        await self._require_approver(project_id, user_id, role)
        c = await self._get(project_id, custody_id)
        if c.status != "closed":
            raise HTTPException(409, "العهدة مفتوحة")
        for it in [i for i in c.items if i.closing]:
            if it.kind == "carry":
                nxt = (
                    await self.session.execute(select(Custody).where(Custody.carried_from_id == c.id))
                ).scalars().first()
                if nxt is not None:
                    if nxt.items:
                        raise HTTPException(409, f"العهدة {nxt.seq} المنقول إليها فيها سطور صرف")
                    await self.session.delete(nxt)
            await self._drop_advance(c, it.advance_id)
            c.items.remove(it)
        c.status = "open"
        c.closed_date = None
        c.close_mode = None
        await self.session.flush()
        return c
