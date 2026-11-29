"""Pydantic schemas for the Variant monthly payroll module (money as Decimal)."""

import re
import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

WorkerType = Literal["monthly_fixed", "monthly_attendance", "daily"]
LineStatus = Literal["present", "absent", "half", "paid_leave"]
_HHMM = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


# ── Settings ────────────────────────────────────────────────────────────────


class SettingsIn(BaseModel):
    foreman_user_id: uuid.UUID | None = None
    approver_user_id: uuid.UUID | None = None
    reminder_enabled: bool = True
    reminder_time: str = "17:00"
    morning_reminder_time: str = "08:00"
    timezone: str = "Africa/Djibouti"
    day_divisor: int = Field(default=26, ge=1, le=31)
    weekend_days: str = "4"
    currency_code: str = Field(default="DJF", max_length=10)
    cnss_employee_rate: Decimal = Field(default=Decimal("4"), ge=0, le=100)
    cnss_employer_rate: Decimal = Field(default=Decimal("10.7"), ge=0, le=100)

    @field_validator("reminder_time", "morning_reminder_time")
    @classmethod
    def _hhmm(cls, v: str) -> str:
        if not _HHMM.match(v):
            raise ValueError("time must be HH:MM")
        return v

    @field_validator("timezone")
    @classmethod
    def _tz(cls, v: str) -> str:
        from zoneinfo import ZoneInfo

        ZoneInfo(v)  # raises on an unknown zone
        return v


class SettingsOut(SettingsIn):
    project_id: uuid.UUID
    saved: bool = False


# ── Workers ─────────────────────────────────────────────────────────────────


class WorkerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    worker_type: WorkerType = "daily"
    monthly_salary: Decimal = Field(default=Decimal("0"), ge=0)
    daily_rate: Decimal = Field(default=Decimal("0"), ge=0)
    phone: str | None = Field(default=None, max_length=50)
    trade: str | None = Field(default=None, max_length=120)
    cnss_enabled: bool = False
    start_date: date | None = None
    notes: str | None = None
    # Link an existing finance contact instead of creating one.
    contact_id: uuid.UUID | None = None


class WorkerUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=255)
    worker_type: WorkerType | None = None
    monthly_salary: Decimal | None = Field(default=None, ge=0)
    daily_rate: Decimal | None = Field(default=None, ge=0)
    phone: str | None = None
    trade: str | None = None
    cnss_enabled: bool | None = None
    active: bool | None = None
    end_date: date | None = None
    notes: str | None = None


class WorkerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    contact_id: uuid.UUID | None
    phone: str | None
    trade: str | None
    worker_type: str
    monthly_salary: Decimal
    daily_rate: Decimal
    cnss_enabled: bool
    project_id: uuid.UUID | None
    active: bool
    start_date: date | None
    end_date: date | None
    notes: str | None
    created_at: datetime


class TransferIn(BaseModel):
    to_project_id: uuid.UUID
    transfer_date: date
    note: str | None = None


class AssignmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    worker_id: uuid.UUID
    project_id: uuid.UUID
    project_name: str = ""
    from_date: date
    to_date: date | None
    note: str | None


# ── Attendance ──────────────────────────────────────────────────────────────


class LineIn(BaseModel):
    worker_id: uuid.UUID
    status: LineStatus = "present"
    day_wage: Decimal = Field(default=Decimal("0"), ge=0)
    paid_amount: Decimal = Field(default=Decimal("0"), ge=0)
    notes: str | None = None


class SheetIn(BaseModel):
    lines: list[LineIn] = Field(default_factory=list)
    notes: str | None = None
    submit: bool = False


class LineOut(BaseModel):
    worker_id: uuid.UUID
    worker_name: str
    worker_type: str
    trade: str | None = None
    status: str
    day_wage: Decimal
    paid_amount: Decimal
    notes: str | None = None
    recorded: bool


class SheetOut(BaseModel):
    project_id: uuid.UUID
    work_date: date
    is_working_day: bool
    saved: bool
    status: str
    notes: str | None = None
    submitted_by_name: str | None = None
    submitted_at: datetime | None = None
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    lines: list[LineOut]
    present: Decimal = Decimal("0")
    absent: int = 0
    day_wages: Decimal = Decimal("0")
    paid_total: Decimal = Decimal("0")
    can_edit: bool = True
    can_approve: bool = False


class SheetSummary(BaseModel):
    work_date: date
    status: str
    present: Decimal
    absent: int
    day_wages: Decimal
    paid_total: Decimal


class WorkerMonthOut(BaseModel):
    worker_id: uuid.UUID
    worker_name: str
    worker_type: str
    monthly_salary: Decimal
    daily_rate: Decimal
    expected_days: int
    present_days: Decimal
    half_days: int
    absent_days: int
    paid_leave_days: int
    unrecorded_days: int
    absence_deduction: Decimal
    day_wages: Decimal
    earned: Decimal
    cash_paid: Decimal
    full_period: bool


class MonthOut(BaseModel):
    project_id: uuid.UUID
    month: str
    working_days: int
    day_divisor: int
    missing_sheets: list[date]
    workers: list[WorkerMonthOut]
    total_earned: Decimal
    total_cash_paid: Decimal


class PendingOut(BaseModel):
    project_id: uuid.UUID
    project_name: str
    missing_dates: list[date]
    awaiting_approval: list[date]


class UserOption(BaseModel):
    id: uuid.UUID
    full_name: str
    email: str
    role: str


# ── Worker templates ────────────────────────────────────────────────────────


class TemplateIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    worker_type: WorkerType = "daily"
    trade: str | None = Field(default=None, max_length=120)
    monthly_salary: Decimal = Field(default=Decimal("0"), ge=0)
    daily_rate: Decimal = Field(default=Decimal("0"), ge=0)
    cnss_enabled: bool = False
    sort_order: int = 0
    active: bool = True


class TemplateOut(TemplateIn):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID


# ── Advances & adjustments ──────────────────────────────────────────────────

AdvanceKind = Literal["advance", "expense"]
AdjustmentKind = Literal["bonus", "allowance", "deduction"]


class AdvanceIn(BaseModel):
    worker_id: uuid.UUID
    advance_date: date
    amount: Decimal = Field(gt=0)
    kind: AdvanceKind = "advance"
    note: str | None = Field(default=None, max_length=1000)


class AdvanceOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    worker_id: uuid.UUID
    worker_name: str = ""
    advance_date: date
    amount: Decimal
    kind: str
    note: str | None
    payrun_id: uuid.UUID | None
    apply_month: str | None = None
    created_at: datetime


class AdjustmentIn(BaseModel):
    worker_id: uuid.UUID
    month: str = Field(pattern=r"^\d{4}-\d{2}$")
    kind: AdjustmentKind
    amount: Decimal = Field(gt=0)
    note: str | None = Field(default=None, max_length=1000)


class AdjustmentOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    worker_id: uuid.UUID
    worker_name: str = ""
    month: str
    kind: str
    amount: Decimal
    note: str | None


# ── Payroll month ───────────────────────────────────────────────────────────


class PayLineOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    worker_id: uuid.UUID
    worker_name: str
    worker_type: str
    days_present: Decimal
    days_absent: int
    absence_deduction: Decimal
    earned: Decimal
    bonus: Decimal
    allowance: Decimal
    deduction: Decimal
    gross: Decimal
    cnss_employee: Decimal
    cnss_employer: Decimal
    net_pay: Decimal
    cash_paid: Decimal
    advances: Decimal
    due: Decimal
    carry_over: Decimal
    invoice_id: uuid.UUID | None = None
    paid: bool = False
    paid_date: date | None = None


class PayrollOut(BaseModel):
    project_id: uuid.UUID
    project_name: str = ""
    month: str
    status: str  # preview | approved | paid
    approved_by_name: str | None = None
    approved_at: datetime | None = None
    missing_sheets: list[date] = Field(default_factory=list)
    lines: list[PayLineOut]
    totals: dict[str, Decimal]
    can_approve: bool = False
    can_pay: bool = False
    cnss_employee_rate: Decimal = Decimal("0")
    cnss_employer_rate: Decimal = Decimal("0")
    currency_code: str = "DJF"


class PayIn(BaseModel):
    payment_date: date
    worker_ids: list[uuid.UUID] | None = None  # None = everyone still unpaid
