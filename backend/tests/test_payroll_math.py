"""Dependency-free tests for the payroll arithmetic (run: python backend/tests/test_payroll_math.py)."""
import pathlib
import sys
from datetime import date
from decimal import Decimal as D

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "variant_payroll"))
import payroll_math as pm  # noqa: E402

WE = pm.parse_weekend("4")  # Friday


def test_day_value():
    assert pm.day_value(D(52000), 26) == D("2000.00")


def test_december_2026_working_days():
    s, e = pm.month_bounds(2026, 12)
    assert len(pm.working_days(s, e, WE)) == 27


def test_monthly_attendance_deductions():
    days = pm.working_days(date(2026, 12, 1), date(2026, 12, 31), WE)
    lines = {days[0]: ("absent", D(0), D(0)), days[1]: ("half", D(0), D(500)), days[2]: ("paid_leave", D(0), D(0))}
    lines.update({d: ("present", D(0), D(0)) for d in days[3:]})
    r = pm.roll_up_worker(worker_id="a", worker_type="monthly_attendance", monthly_salary=D(52000), divisor=26,
                          expected_days=days, lines=lines)
    assert r.absence_deduction == D("3000.00")
    assert r.earned == D("49000.00")
    assert r.cash_paid == D("500.00")
    assert r.unrecorded_days == 0


def test_monthly_fixed_counts_unrecorded_as_present():
    days = pm.working_days(date(2026, 12, 1), date(2026, 12, 31), WE)
    r = pm.roll_up_worker(worker_id="b", worker_type="monthly_fixed", monthly_salary=D(80000), divisor=26,
                          expected_days=days, lines={})
    assert r.earned == D("80000.00") and r.unrecorded_days == 0


def test_partial_month_paid_by_day():
    days = pm.working_days(date(2026, 12, 1), date(2026, 12, 12), WE)
    r = pm.roll_up_worker(worker_id="c", worker_type="monthly_fixed", monthly_salary=D(52000), divisor=26,
                          expected_days=days, lines={}, full_period=False)
    assert r.earned == D(2000) * len(days)


def test_partial_month_unrecorded_not_deducted():
    days = pm.working_days(date(2026, 12, 1), date(2026, 12, 12), WE)
    lines = {days[0]: ("absent", D(0), D(0))}
    r = pm.roll_up_worker(worker_id="e", worker_type="monthly_attendance", monthly_salary=D(52000), divisor=26,
                          expected_days=days, lines=lines, full_period=False)
    assert r.earned == D(2000) * (len(days) - 1)


def test_daily_worker_wages():
    days = pm.working_days(date(2026, 12, 1), date(2026, 12, 3), WE)
    lines = {days[0]: ("present", D(1500), D(1500)), days[1]: ("half", D(1600), D(0))}
    r = pm.roll_up_worker(worker_id="d", worker_type="daily", monthly_salary=D(0), divisor=26,
                          expected_days=days, lines=lines)
    assert r.earned == D("2300.00") and r.cash_paid == D("1500.00") and r.unrecorded_days == 1


def test_payslip_with_cnss_and_advances():
    p = pm.payslip(earned=D(50000), bonus=D(5000), deduction=D(1000), cash_paid=D(2000), advances=D(10000),
                   cnss_enabled=True, cnss_employee_rate=D(4), cnss_employer_rate=D("10.7"))
    assert p.gross == D("54000.00")
    assert p.cnss_employee == D("2160.00") and p.cnss_employer == D("5778.00")
    assert p.net_pay == D("51840.00")
    assert p.due == D("39840.00") and p.carry_over == D("0.00")


def test_payslip_overdrawn_carries_over():
    p = pm.payslip(earned=D(3000), advances=D(5000))
    assert p.due == D("0.00") and p.carry_over == D("2000.00")


def test_payslip_no_cnss_when_disabled():
    p = pm.payslip(earned=D(80000), cnss_enabled=False, cnss_employee_rate=D(4), cnss_employer_rate=D(10))
    assert p.cnss_employee == 0 and p.net_pay == D("80000.00")


if __name__ == "__main__":
    n = 0
    for name, fn in list(globals().items()):
        if name.startswith("test_") and callable(fn):
            fn()
            n += 1
    print(f"{n} tests passed")
