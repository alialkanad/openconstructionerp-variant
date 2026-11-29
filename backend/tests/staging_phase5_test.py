"""Phase-5 (loans, leave, labor-cost reports, start-date edit) check inside a staging container (needs PW env)."""
import json, os, urllib.request

B = "http://localhost:8080/api/v1"; TOK = None
def call(m, p, body=None):
    r = urllib.request.Request(B + p, method=m, data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"})
    if TOK: r.add_header("Authorization", "Bearer " + TOK)
    try:
        with urllib.request.urlopen(r, timeout=180) as x:
            t = x.read().decode(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:250]
def show(n, r, f=None):
    s, b = r; print(n, s, json.dumps(f(b) if (f and s < 300) else b, ensure_ascii=False, default=str)[:450], flush=True); return b
s, d = call("POST", "/users/auth/login/", {"email": "alialkanad@gmail.com", "password": os.environ["PW"]}); TOK = d["access_token"]
P = "60b03b9f-24ad-41a4-b656-60f42de5bc2f"; V = "/variant-payroll"
ws = call("GET", f"{V}/projects/{P}/workers")[1]
sup = next(w for w in ws if w["worker_type"] == "monthly_fixed")
carp = next((w for w in ws if w["worker_type"] == "monthly_attendance"), None)
print("WORKERS", [(w["name"], w["worker_type"], w["start_date"], w["monthly_salary"]) for w in ws])

show("settings_leave", call("GET", f"{V}/projects/{P}/settings"), lambda b: b.get("leave_days_per_month"))
show("start_date_to_oct", call("PATCH", f"{V}/workers/{sup['id']}", {"start_date": "2026-10-01"}), lambda b: b["start_date"])
show("start_date_null_ignored", call("PATCH", f"{V}/workers/{sup['id']}", {"start_date": None, "phone": "77112233"}), lambda b: [b["start_date"], b["phone"]])
show("leave_opening", call("PATCH", f"{V}/workers/{sup['id']}", {"leave_opening": "3"}), lambda b: b["leave_opening"])
show("leave", call("GET", f"{V}/projects/{P}/leave"), lambda b: [(x["worker_name"], x["months_worked"], x["earned"], x["opening"], x["taken"], x["balance"]) for x in b])

show("loan_bad_installment", call("POST", f"{V}/projects/{P}/loans", {"worker_id": sup["id"], "loan_date": "2026-10-05", "amount": "1000", "installment": "5000", "start_month": "2026-10"}))
show("loan_start_before", call("POST", f"{V}/projects/{P}/loans", {"worker_id": sup["id"], "loan_date": "2026-10-05", "amount": "100000", "installment": "30000", "start_month": "2026-09"}))
loan = show("loan_create", call("POST", f"{V}/projects/{P}/loans", {"worker_id": sup["id"], "loan_date": "2026-10-05", "amount": "100000", "installment": "30000", "start_month": "2026-10", "note": "تجربة قرض"}),
            lambda b: [b["remaining"], b["months_left"]])
pre = show("oct_preview", call("GET", f"{V}/projects/{P}/payroll/2026-10"),
           lambda b: [b["status"], [(l["worker_name"], l["net_pay"], l["loan_installment"], l["due"]) for l in b["lines"]], b["totals"].get("loan_installment")])
show("approve_oct", call("POST", f"{V}/projects/{P}/payroll/2026-10/approve"),
     lambda b: [b["status"], [(l["worker_name"], l["loan_installment"], l["due"]) for l in b["lines"]]])
show("loans_after_approve", call("GET", f"{V}/projects/{P}/loans"), lambda b: [(x["worker_name"], x["repaid"], x["remaining"], x["months_left"], x["repayments"]) for x in b])
show("delete_loan_with_repayment", call("DELETE", f"{V}/projects/{P}/loans/{loan['id']}"))
show("dec_preview_loan", call("GET", f"{V}/projects/{P}/payroll/2026-12"), lambda b: [(l["worker_name"], l["loan_installment"], l["due"]) for l in b["lines"]])
show("report", call("GET", f"{V}/projects/{P}/labor-cost?start=2026-09&end=2026-12"),
     lambda b: {"months": [(m["month"], m["status"], m["workers"], m["gross"], m["tasks"], m["total"], m["salaries_unpaid"]) for m in b["months"]],
                "totals": b["totals"], "budget": b["budget"], "share": b["share_of_budget"], "workers": [(w["name"], w["total"], w["tasks"], w["loan_installments"]) for w in b["workers"]][:6]})
show("overview", call("GET", f"{V}/labor-cost/overview?start=2026-09&end=2026-12"), lambda b: [(x["project_name"], x["totals"]["total"], x["share_of_budget"]) for x in b])
show("reopen_oct", call("POST", f"{V}/projects/{P}/payroll/2026-10/reopen"), lambda b: b["status"])
show("loans_after_reopen", call("GET", f"{V}/projects/{P}/loans"), lambda b: [(x["worker_name"], x["repaid"], x["remaining"]) for x in b])
show("delete_loan_ok", call("DELETE", f"{V}/projects/{P}/loans/{loan['id']}"))
show("start_date_back", call("PATCH", f"{V}/workers/{sup['id']}", {"start_date": "2026-11-01", "leave_opening": "0"}), lambda b: b["start_date"])
