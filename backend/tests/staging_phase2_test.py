"""Phase-2 end-to-end check inside a staging container (needs PW env and workers on the project)."""
import json, os, urllib.request
B = "http://localhost:8080/api/v1"; TOK = None
def call(m, p, body=None):
    r = urllib.request.Request(B + p, method=m, data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"})
    if TOK: r.add_header("Authorization", "Bearer " + TOK)
    try:
        with urllib.request.urlopen(r, timeout=120) as x:
            t = x.read().decode(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:300]
s, d = call("POST", "/users/auth/login/", {"email": "alialkanad@gmail.com", "password": os.environ["PW"]}); TOK = d["access_token"]
P = "60b03b9f-24ad-41a4-b656-60f42de5bc2f"; V = "/variant-payroll"; M = "2026-11"
def show(n, r, f=None):
    s, b = r; print(n, s, json.dumps(f(b) if (f and s < 300) else b, ensure_ascii=False, default=str)[:400], flush=True); return b
st = show("settings", call("GET", f"{V}/projects/{P}/settings"), lambda b: {k: b[k] for k in ("cnss_employee_rate", "cnss_employer_rate", "day_divisor")})
ws = call("GET", f"{V}/projects/{P}/workers")[1]
print("WORKERS", [(w["name"], w["worker_type"], w["monthly_salary"], w["cnss_enabled"]) for w in ws])
mw = next(w for w in ws if w["worker_type"] == "monthly_attendance")
fx = next(w for w in ws if w["worker_type"] == "monthly_fixed")
show("adv1", call("POST", f"{V}/projects/{P}/advances", {"worker_id": mw["id"], "advance_date": "2026-11-15", "amount": "10000", "kind": "advance", "note": "سلفة اختبار"}), lambda b: b["amount"])
show("adv2", call("POST", f"{V}/projects/{P}/advances", {"worker_id": mw["id"], "advance_date": "2026-11-20", "amount": "1500", "kind": "expense", "note": "مصروف"}), lambda b: b["kind"])
show("adv_bad_date", call("POST", f"{V}/projects/{P}/advances", {"worker_id": mw["id"], "advance_date": "2026-10-15", "amount": "100"}))
show("bonus", call("POST", f"{V}/projects/{P}/adjustments", {"worker_id": mw["id"], "month": M, "kind": "bonus", "amount": "5000", "note": "اجتهاد"}), lambda b: b["kind"])
show("deduct", call("POST", f"{V}/projects/{P}/adjustments", {"worker_id": fx["id"], "month": M, "kind": "deduction", "amount": "1000", "note": "اختبار"}), lambda b: b["kind"])
lines = lambda b: [{k: l[k] for k in ("worker_name", "earned", "bonus", "deduction", "gross", "cnss_employee", "cnss_employer", "net_pay", "cash_paid", "advances", "due", "carry_over", "paid")} for l in b["lines"]] + [b["status"], b["totals"].get("net_pay")]
show("preview", call("GET", f"{V}/projects/{P}/payroll/{M}"), lines)
show("approve", call("POST", f"{V}/projects/{P}/payroll/{M}/approve"), lines)
show("approve_again", call("POST", f"{V}/projects/{P}/payroll/{M}/approve"))
show("sheet_locked", call("PUT", f"{V}/projects/{P}/sheets/2026-11-24", {"lines": [], "submit": False}))
show("adv_locked", call("POST", f"{V}/projects/{P}/advances", {"worker_id": mw["id"], "advance_date": "2026-11-21", "amount": "100"}))
inv = call("GET", f"/finance/?project_id={P}&direction=payable&limit=100")[1]; inv = inv if isinstance(inv, list) else inv.get("items", [])
print("INVOICES", [(i["invoice_number"], i["status"], i["amount_total"]) for i in inv if i["invoice_number"].startswith(("RAT-", "CNSS-"))])
show("reopen", call("POST", f"{V}/projects/{P}/payroll/{M}/reopen"), lambda b: b["status"])
inv = call("GET", f"/finance/?project_id={P}&direction=payable&limit=100")[1]; inv = inv if isinstance(inv, list) else inv.get("items", [])
print("INVOICES_AFTER_REOPEN", [(i["invoice_number"], i["status"]) for i in inv if i["invoice_number"].startswith(("RAT-", "CNSS-"))])
show("approve2", call("POST", f"{V}/projects/{P}/payroll/{M}/approve"), lambda b: b["status"])
show("pay_all", call("POST", f"{V}/projects/{P}/payroll/{M}/pay", {"payment_date": "2026-11-30"}), lines)
show("reopen_after_pay", call("POST", f"{V}/projects/{P}/payroll/{M}/reopen"))
inv = call("GET", f"/finance/?project_id={P}&direction=payable&limit=100")[1]; inv = inv if isinstance(inv, list) else inv.get("items", [])
print("INVOICES_PAID", [(i["invoice_number"], i["status"], i["amount_total"]) for i in inv if i["invoice_number"].startswith(("RAT-", "CNSS-"))])
if mw.get("contact_id"):
    show("statement", call("GET", f"/finance/statement-of-account/?contact_id={mw['contact_id']}&currency=DJF&direction=payable"), lambda b: {k: b.get(k) for k in ("total_charged", "total_credited", "closing_balance", "balance")} if isinstance(b, dict) else b)
show("payslip", call("GET", f"{V}/projects/{P}/payroll/{M}/payslip/{mw['id']}"), lambda b: [b["line"]["net_pay"], b["line"]["due"], len(b["advances"]), len(b["adjustments"])])
show("dash", call("GET", f"/finance/dashboard/?project_id={P}"), lambda b: {k: b[k] for k in ("total_actual", "total_paid", "total_payable", "budget_consumed_pct")})
show("next_month_carry", call("GET", f"{V}/projects/{P}/advances?month=2026-12"), lambda b: [(a["kind"], a["amount"]) for a in b])
