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
