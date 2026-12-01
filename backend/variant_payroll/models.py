"""ORM models for the Variant monthly payroll module.

Tables (all prefixed ``oe_vpay_``):
    oe_vpay_settings     - per-project payroll settings (foreman, approver, reminder time)
    oe_vpay_worker       - one worker profile (monthly fixed / monthly with attendance / daily)
    oe_vpay_assignment   - which project a worker was on, from / to (transfers)
    oe_vpay_sheet        - one daily attendance sheet per project per date
    oe_vpay_line         - one worker's line on a daily sheet
    oe_vpay_reminder     - log of reminders sent, so a restart never sends twice

Money is ``NUMERIC(18, 2)`` and always handled as :class:`decimal.Decimal`.
"""

import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database import GUID, Base

WORKER_TYPES = ("monthly_fixed", "monthly_attendance", "daily")
LINE_STATUSES = ("present", "absent", "half", "paid_leave")
SHEET_STATUSES = ("draft", "submitted", "approved")


class PayrollSettings(Base):
    """Per-project settings. One row per project, created on first save."""

    __tablename__ = "oe_vpay_settings"
    __table_args__ = (UniqueConstraint("project_id", name="uq_vpay_settings_project"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Site foreman who keeps the daily sheet and receives the reminder.
    foreman_user_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("oe_users_user.id", ondelete="SET NULL"), nullable=True
    )
    # Engineer who approves sheets, months and task payments.
    approver_user_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("oe_users_user.id", ondelete="SET NULL"), nullable=True
    )
    reminder_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    # Local wall-clock time "HH:MM" in ``timezone``.
    reminder_time: Mapped[str] = mapped_column(String(5), nullable=False, default="17:00", server_default="17:00")
    morning_reminder_time: Mapped[str] = mapped_column(
        String(5), nullable=False, default="08:00", server_default="08:00"
    )
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="Africa/Djibouti", server_default="Africa/Djibouti"
    )
    # Working days per month used to price one day of a monthly salary.
    day_divisor: Mapped[int] = mapped_column(nullable=False, default=26, server_default="26")
    # Comma separated Python weekday numbers that are rest days (Mon=0 .. Sun=6). Friday = 4.
    weekend_days: Mapped[str] = mapped_column(String(20), nullable=False, default="4", server_default="4")
    currency_code: Mapped[str] = mapped_column(String(10), nullable=False, default="DJF", server_default="DJF")
    # CNSS rates in percent of gross; only applied to workers with cnss_enabled.
    cnss_employee_rate: Mapped[Decimal] = mapped_column(
        Numeric(6, 3), nullable=False, default=Decimal("4"), server_default="4"
    )
    cnss_employer_rate: Mapped[Decimal] = mapped_column(
        Numeric(6, 3), nullable=False, default=Decimal("10.7"), server_default="10.7"
    )
    # Paid leave earned per month worked (Djibouti practice: 2.5 days = 30 days a year).
    leave_days_per_month: Mapped[Decimal] = mapped_column(
        Numeric(5, 2), nullable=False, default=Decimal("2.5"), server_default="2.5"
    )


class Worker(Base):
    """A person paid by the company: monthly staff or day labour."""

    __tablename__ = "oe_vpay_worker"
    __table_args__ = (Index("ix_vpay_worker_project_active", "project_id", "active"),)

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    # Linked finance contact (statement of account). Created automatically when missing.
    contact_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("oe_contacts_contact.id", ondelete="SET NULL"), nullable=True, index=True
    )
    phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    trade: Mapped[str | None] = mapped_column(String(120), nullable=True)
    # monthly_fixed | monthly_attendance | daily
    worker_type: Mapped[str] = mapped_column(String(30), nullable=False, default="daily", server_default="daily")
    monthly_salary: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    daily_rate: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0")
    cnss_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    # Current project. History lives in oe_vpay_assignment.
    project_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="SET NULL"), nullable=True, index=True
    )
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Leave days carried in from before the worker was entered here (or a correction).
    leave_opening: Mapped[Decimal] = mapped_column(
        Numeric(6, 1), nullable=False, default=Decimal("0"), server_default="0"
    )


class Assignment(Base):
    """A worker's stay on one project. ``to_date`` is NULL while current."""

    __tablename__ = "oe_vpay_assignment"
    __table_args__ = (Index("ix_vpay_assignment_project_dates", "project_id", "from_date", "to_date"),)

    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False
    )
    from_date: Mapped[date] = mapped_column(Date, nullable=False)
    to_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)


class AttendanceSheet(Base):
    """The foreman's sheet for one project and one calendar day."""

    __tablename__ = "oe_vpay_sheet"
    __table_args__ = (UniqueConstraint("project_id", "work_date", name="uq_vpay_sheet_project_date"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False, index=True
    )
    work_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    # draft | submitted | approved
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="draft", server_default="draft")
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    submitted_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    lines: Mapped[list["AttendanceLine"]] = relationship(
        back_populates="sheet", cascade="all, delete-orphan", lazy="selectin"
    )


class AttendanceLine(Base):
    """One worker on one daily sheet."""

    __tablename__ = "oe_vpay_line"
    __table_args__ = (UniqueConstraint("sheet_id", "worker_id", name="uq_vpay_line_sheet_worker"),)

    sheet_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_sheet.id", ondelete="CASCADE"), nullable=False, index=True
    )
    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # present | absent | half | paid_leave
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="present", server_default="present")
    # For day labour: the wage earned that day (snapshot of the rate, editable per day).
    day_wage: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0")
    # Cash the foreman handed the worker that day (day labour pay or an advance).
    paid_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    sheet: Mapped[AttendanceSheet] = relationship(back_populates="lines")


class ReminderLog(Base):
    """One reminder actually sent (kind = evening | morning) for a project and day."""

    __tablename__ = "oe_vpay_reminder"
    __table_args__ = (
        UniqueConstraint("project_id", "reminder_date", "kind", name="uq_vpay_reminder_project_date_kind"),
    )

    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False
    )
    reminder_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)


class WorkerTemplate(Base):
    """A ready-made worker profile to pick from (trade, pay type, default pay).

    Company-wide (not per project). Seeded with a default set the first time
    the list is read; management edits the pay figures once and the foreman
    then picks a template instead of typing everything for each new worker.
    """

    __tablename__ = "oe_vpay_template"

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    worker_type: Mapped[str] = mapped_column(String(30), nullable=False, default="daily", server_default="daily")
    trade: Mapped[str | None] = mapped_column(String(120), nullable=True)
    monthly_salary: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    daily_rate: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0")
    cnss_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    sort_order: Mapped[int] = mapped_column(nullable=False, default=0, server_default="0")
    active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")


class Advance(Base):
    """Cash handed to a worker outside the daily sheet: an advance (سلفة) or an
    expense on his account. Deducted from his pay when the month is closed."""

    __tablename__ = "oe_vpay_advance"
    __table_args__ = (Index("ix_vpay_advance_project_date", "project_id", "advance_date"),)

    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False
    )
    advance_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    # advance | expense | carry  (carry = an over-draw brought forward from last month)
    kind: Mapped[str] = mapped_column(String(20), nullable=False, default="advance", server_default="advance")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Set when a closed month consumed it.
    payrun_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True, index=True)
    # For kind="carry": the closed month that created it (removed if that month is reopened).
    source_run_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    # "YYYY-MM": given after its own month was closed, so it is deducted from this later month.
    apply_month: Mapped[str | None] = mapped_column(String(7), nullable=True)


class Adjustment(Base):
    """A bonus, allowance or deduction for one worker in one month."""

    __tablename__ = "oe_vpay_adjustment"
    __table_args__ = (Index("ix_vpay_adjustment_project_month", "project_id", "month"),)

    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False
    )
    month: Mapped[str] = mapped_column(String(7), nullable=False)  # YYYY-MM
    # bonus | allowance | deduction
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)


class PayRun(Base):
    """A closed (approved) payroll month for one project."""

    __tablename__ = "oe_vpay_payrun"
    __table_args__ = (UniqueConstraint("project_id", "month", name="uq_vpay_payrun_project_month"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False, index=True
    )
    month: Mapped[str] = mapped_column(String(7), nullable=False)
    # approved | paid
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="approved", server_default="approved")
    approved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    cnss_invoice_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    lines: Mapped[list["PayLine"]] = relationship(
        back_populates="run", cascade="all, delete-orphan", lazy="selectin"
    )


class PayLine(Base):
    """One worker on a closed month (a frozen payslip)."""

    __tablename__ = "oe_vpay_payline"

    run_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_payrun.id", ondelete="CASCADE"), nullable=False, index=True
    )
    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False
    )
    worker_name: Mapped[str] = mapped_column(String(255), nullable=False)
    worker_type: Mapped[str] = mapped_column(String(30), nullable=False)
    days_present: Mapped[Decimal] = mapped_column(Numeric(6, 1), nullable=False, default=Decimal("0"))
    days_absent: Mapped[int] = mapped_column(nullable=False, default=0)
    absence_deduction: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    earned: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    bonus: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    allowance: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    deduction: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    gross: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    cnss_employee: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    cnss_employer: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    net_pay: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    cash_paid: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    advances: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    due: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    carry_over: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"))
    loan_installment: Mapped[Decimal] = mapped_column(
        Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0"
    )
    invoice_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    paid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    paid_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    run: Mapped[PayRun] = relationship(back_populates="lines")


# ── phase 4: piece-rate tasks ───────────────────────────────────────────────

TASK_STATUSES = ("open", "in_progress", "completed", "closed", "cancelled")
CLAIM_STATUSES = ("submitted", "approved", "rejected", "paid")


class PieceTask(Base):
    """A job paid by the piece or as a lump sum, outside the monthly payroll.

    It can go to a worker already on the payroll or to someone hired only for
    this job. The foreman reports what was done (a claim), the engineer approves
    it, and each approved claim becomes its own payable invoice.
    """

    __tablename__ = "oe_vpay_task"
    __table_args__ = (UniqueConstraint("project_id", "seq", name="uq_vpay_task_project_seq"),)

    project_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_projects_project.id", ondelete="CASCADE"), nullable=False, index=True
    )
    seq: Mapped[int] = mapped_column(nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Either a payroll worker or a person hired only for this task.
    worker_id: Mapped[uuid.UUID | None] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="SET NULL"), nullable=True, index=True
    )
    assignee_name: Mapped[str] = mapped_column(String(255), nullable=False)
    assignee_phone: Mapped[str | None] = mapped_column(String(50), nullable=True)
    contact_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    # Optional link to a bill-of-quantities item (read-only reference).
    boq_position_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    boq_label: Mapped[str | None] = mapped_column(String(500), nullable=True)
    unit: Mapped[str] = mapped_column(String(30), nullable=False, default="مقطوعية", server_default="مقطوعية")
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False)
    unit_rate: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    total: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open", server_default="open")
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    claims: Mapped[list["TaskClaim"]] = relationship(
        back_populates="task", cascade="all, delete-orphan", lazy="selectin", order_by="TaskClaim.seq"
    )


class TaskClaim(Base):
    """Work reported done on a task: submitted by the foreman, approved by the engineer, then paid."""

    __tablename__ = "oe_vpay_task_claim"
    __table_args__ = (UniqueConstraint("task_id", "seq", name="uq_vpay_claim_task_seq"),)

    task_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_task.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False, index=True)
    seq: Mapped[int] = mapped_column(nullable=False)
    claim_date: Mapped[date] = mapped_column(Date, nullable=False)
    quantity: Mapped[Decimal] = mapped_column(Numeric(18, 3), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="submitted", server_default="submitted")
    submitted_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    invoice_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    paid_amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False, default=Decimal("0"), server_default="0")
    paid_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    task: Mapped[PieceTask] = relationship(back_populates="claims")


# ── phase 5: loans repaid by monthly installments ────────────────────────────


class Loan(Base):
    """Money lent to a worker, taken back from the salary a set amount each month."""

    __tablename__ = "oe_vpay_loan"

    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    project_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False, index=True)
    loan_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    installment: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    start_month: Mapped[str] = mapped_column(String(7), nullable=False)  # first month deducted, YYYY-MM
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)

    repayments: Mapped[list["LoanRepayment"]] = relationship(
        back_populates="loan", cascade="all, delete-orphan", lazy="selectin", order_by="LoanRepayment.month"
    )


class LoanRepayment(Base):
    """One installment taken from a closed month's salary."""

    __tablename__ = "oe_vpay_loan_repayment"
    __table_args__ = (UniqueConstraint("loan_id", "month", name="uq_vpay_loan_month"),)

    loan_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_loan.id", ondelete="CASCADE"), nullable=False, index=True
    )
    worker_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False, index=True)
    month: Mapped[str] = mapped_column(String(7), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    payrun_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_payrun.id", ondelete="CASCADE"), nullable=False, index=True
    )

    loan: Mapped[Loan] = relationship(back_populates="repayments")


class Custody(Base):
    """Company money held by a person (a float) until he accounts for how it was spent."""

    __tablename__ = "oe_vpay_custody"
    __table_args__ = (Index("ix_vpay_custody_project_status", "project_id", "status"),)

    project_id: Mapped[uuid.UUID] = mapped_column(GUID(), nullable=False, index=True)
    worker_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_worker.id", ondelete="CASCADE"), nullable=False, index=True
    )
    seq: Mapped[int] = mapped_column(nullable=False, default=1)
    issue_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    purpose: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="open", server_default="open")
    closed_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    close_mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    carried_from_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)

    items: Mapped[list["CustodyItem"]] = relationship(
        back_populates="custody", cascade="all, delete-orphan", lazy="selectin",
        order_by="CustodyItem.item_date",
    )


class CustodyItem(Base):
    """One line of how a float was used: paid to a worker, spent, returned, or settled at closing."""

    __tablename__ = "oe_vpay_custody_item"

    custody_id: Mapped[uuid.UUID] = mapped_column(
        GUID(), ForeignKey("oe_vpay_custody.id", ondelete="CASCADE"), nullable=False, index=True
    )
    item_date: Mapped[date] = mapped_column(Date, nullable=False)
    # worker | expense | return | payback | carry | to_salary | from_salary
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(18, 2), nullable=False)
    worker_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    advance_id: Mapped[uuid.UUID | None] = mapped_column(GUID(), nullable=True)
    category: Mapped[str | None] = mapped_column(String(100), nullable=True)
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    closing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    created_by: Mapped[str | None] = mapped_column(String(64), nullable=True)

    custody: Mapped[Custody] = relationship(back_populates="items")


class MailConfig(Base):
    """Outbound email settings entered by an admin in the app (one row).

    The password is stored encrypted with a key derived from the app's JWT
    secret; it is never sent back to the browser.
    """

    __tablename__ = "oe_vpay_mail_config"

    host: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    port: Mapped[int] = mapped_column(nullable=False, default=587)
    username: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    password_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    from_addr: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    frontend_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    updated_by: Mapped[str | None] = mapped_column(String(64), nullable=True)


class SsoConfig(Base):
    """Google sign-in settings entered by an admin in the app (one row)."""

    __tablename__ = "oe_vpay_sso_config"

    client_id: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    client_secret_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default="false")
    allow_signup: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default="true")
    default_role: Mapped[str] = mapped_column(String(20), nullable=False, default="viewer", server_default="viewer")
    updated_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
