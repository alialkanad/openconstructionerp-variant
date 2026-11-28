"""Pure payroll arithmetic - no database, no framework, unit-testable anywhere.

Rules agreed with Variant Architecture Studio (Djibouti):
* A monthly salary is priced per day as ``salary / day_divisor`` (26 working days).
* Friday is a rest day: never recorded, never deducted.
* ``monthly_fixed`` workers count as present every working day unless the
  foreman explicitly marks them absent.
* ``monthly_attendance`` workers lose one day value per absent day and half a
  day value per half day. Paid leave is not deducted.
* ``daily`` workers earn the ``day_wage`` written on each day's line
  (half a day earns half). Absent earns nothing.
* A working day the foreman did not record is flagged as "unrecorded": it is
  never deducted from a monthly worker and never paid to a day worker.
"""

from __future__ import annotations

import calendar
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal

TWO = Decimal("0.01")


def money(value: Decimal | int | float | str) -> Decimal:
    return Decimal(str(value)).quantize(TWO, rounding=ROUND_HALF_UP)


def parse_weekend(weekend_days: str) -> set[int]:
    out: set[int] = set()
    for part in (weekend_days or "").split(","):
        part = part.strip()
        if part.isdigit() and 0 <= int(part) <= 6:
            out.add(int(part))
    return out


def is_working_day(day: date, weekend: set[int]) -> bool:
    return day.weekday() not in weekend


def month_bounds(year: int, month: int) -> tuple[date, date]:
    last = calendar.monthrange(year, month)[1]
    return date(year, month, 1), date(year, month, last)


def working_days(start: date, end: date, weekend: set[int]) -> list[date]:
    days: list[date] = []
    d = start
    while d <= end:
        if is_working_day(d, weekend):
            days.append(d)
        d += timedelta(days=1)
    return days


def day_value(monthly_salary: Decimal, divisor: int) -> Decimal:
    if divisor <= 0:
        return Decimal("0")
    return money(Decimal(monthly_salary) / Decimal(divisor))


STATUS_WEIGHT = {"present": Decimal("1"), "half": Decimal("0.5"), "absent": Decimal("0"), "paid_leave": Decimal("1")}


@dataclass
class WorkerMonth:
    """One worker's attendance roll-up for a period."""

    worker_id: str
    worker_type: str
    present_days: Decimal = Decimal("0")
    half_days: int = 0
    absent_days: int = 0
    paid_leave_days: int = 0
    unrecorded_days: int = 0
    day_wages: Decimal = Decimal("0")
    cash_paid: Decimal = Decimal("0")
    absence_deduction: Decimal = Decimal("0")
    earned: Decimal = Decimal("0")
    by_day: dict[str, str] = field(default_factory=dict)


def roll_up_worker(
    *,
    worker_id: str,
    worker_type: str,
    monthly_salary: Decimal,
    divisor: int,
    expected_days: list[date],
    lines: dict[date, tuple[str, Decimal, Decimal]],
    full_period: bool = True,
) -> WorkerMonth:
    """Roll one worker's daily lines up over ``expected_days``.

    ``lines`` maps a date to ``(status, day_wage, paid_amount)`` for the days the
    foreman recorded. ``expected_days`` are the working days the worker was on
    the project. A day with no line counts as present for ``monthly_fixed``,
    and as unrecorded otherwise (nothing deducted, nothing earned, flagged).

    ``full_period`` is False when the worker joined, left or was transferred in
    the middle of the month: a monthly worker is then paid day value x paid days
    instead of the full salary minus deductions.
    """
    wm = WorkerMonth(worker_id=worker_id, worker_type=worker_type)
    dv = day_value(monthly_salary, divisor)
    for d in expected_days:
        rec = lines.get(d)
        if rec is None:
            if worker_type == "monthly_fixed":
                wm.present_days += 1
                wm.by_day[d.isoformat()] = "present"
            else:
                wm.unrecorded_days += 1
                wm.by_day[d.isoformat()] = "unrecorded"
            continue
        status, wage, paid = rec
        wm.by_day[d.isoformat()] = status
        wm.cash_paid += Decimal(paid)
        weight = STATUS_WEIGHT.get(status, Decimal("0"))
        if status == "present":
            wm.present_days += 1
        elif status == "half":
            wm.half_days += 1
            wm.present_days += Decimal("0.5")
        elif status == "absent":
            wm.absent_days += 1
        elif status == "paid_leave":
            wm.paid_leave_days += 1
        if worker_type == "daily":
            wm.day_wages += money(Decimal(wage) * weight)
        else:
            missing = Decimal("1") - weight
            if missing > 0:
                wm.absence_deduction += money(dv * missing)
    # Cash paid on recorded days that are not "expected" (e.g. a Friday advance) still counts.
    expected = set(expected_days)
    for d, (status, wage, paid) in lines.items():
        if d not in expected:
            wm.cash_paid += Decimal(paid)
    if worker_type == "daily":
        wm.earned = money(wm.day_wages)
    elif full_period:
        wm.earned = money(Decimal(monthly_salary) - wm.absence_deduction)
    else:
        # Unrecorded days are flagged, not deducted - same rule as a full month.
        paid_days = wm.present_days + wm.paid_leave_days + wm.unrecorded_days
        wm.earned = money(dv * paid_days)
    wm.cash_paid = money(wm.cash_paid)
    wm.absence_deduction = money(wm.absence_deduction)
    return wm


@dataclass
class Payslip:
    earned: Decimal
    bonus: Decimal
    allowance: Decimal
    deduction: Decimal
    gross: Decimal
    cnss_employee: Decimal
    cnss_employer: Decimal
    net_pay: Decimal
    already_paid: Decimal
    due: Decimal
    carry_over: Decimal


def payslip(
    *,
    earned: Decimal,
    bonus: Decimal = Decimal("0"),
    allowance: Decimal = Decimal("0"),
    deduction: Decimal = Decimal("0"),
    cash_paid: Decimal = Decimal("0"),
    advances: Decimal = Decimal("0"),
    cnss_enabled: bool = False,
    cnss_employee_rate: Decimal = Decimal("0"),
    cnss_employer_rate: Decimal = Decimal("0"),
) -> Payslip:
    """One worker's month: gross -> CNSS -> net -> minus cash already handed over.

    * gross = earned + bonus + allowance - deduction (never below 0)
    * CNSS (when enabled) is a percentage of gross: the employee share is
      withheld from the worker, the employer share is an extra company cost
    * net_pay = gross - employee CNSS  (what the worker is owed for the month)
    * already_paid = cash handed over on the daily sheets + advances/expenses
    * due = net_pay - already_paid; if negative, nothing is due and the excess
      is carried to next month as an advance (carry_over)
    """
    gross = money(max(Decimal("0"), Decimal(earned) + Decimal(bonus) + Decimal(allowance) - Decimal(deduction)))
    emp = money(gross * Decimal(cnss_employee_rate) / 100) if cnss_enabled else Decimal("0.00")
    er = money(gross * Decimal(cnss_employer_rate) / 100) if cnss_enabled else Decimal("0.00")
    net = money(gross - emp)
    paid = money(Decimal(cash_paid) + Decimal(advances))
    diff = net - paid
    return Payslip(
        earned=money(earned),
        bonus=money(bonus),
        allowance=money(allowance),
        deduction=money(deduction),
        gross=gross,
        cnss_employee=emp,
        cnss_employer=er,
        net_pay=net,
        already_paid=paid,
        due=money(max(Decimal("0"), diff)),
        carry_over=money(max(Decimal("0"), -diff)),
    )
