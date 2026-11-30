"""Small helpers over the finance module used by the payroll extensions."""

from __future__ import annotations

import logging
import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


async def reverse_invoice(session: AsyncSession, project_id: uuid.UUID, invoice_number: str, reason: str) -> None:
    """Undo an invoice this module booked.

    A paid invoice cannot be cancelled in finance, so its payment is refunded
    (which takes it back out of the project's actual cost) and it is closed with
    a credit note. An unpaid one is simply cancelled.
    """
    from app.modules.finance.models import Invoice
    from app.modules.finance.schemas import InvoiceUpdate, PaymentCreate
    from app.modules.finance.service import FinanceService

    inv = (
        await session.execute(
            select(Invoice).where(Invoice.project_id == project_id, Invoice.invoice_number == invoice_number)
        )
    ).scalars().first()
    if inv is None or inv.status in ("cancelled", "credit_note_issued"):
        return
    fin = FinanceService(session)
    try:
        if inv.status == "paid":
            await fin.create_payment(
                PaymentCreate(
                    invoice_id=inv.id,
                    payment_date=date.today().isoformat(),
                    amount=str(inv.amount_total),
                    currency_code=inv.currency_code,
                    reference=reason[:255],
                    is_refund=True,
                ),
                actor_id=None,
            )
            await fin.update_invoice(inv.id, InvoiceUpdate(status="credit_note_issued"))
        else:
            await fin.update_invoice(inv.id, InvoiceUpdate(status="cancelled"))
    except Exception:  # noqa: BLE001
        logger.exception("variant_payroll: could not reverse invoice %s", invoice_number)
        raise
