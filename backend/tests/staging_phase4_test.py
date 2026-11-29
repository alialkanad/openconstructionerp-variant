"""Phase-4 (piece-rate tasks) end-to-end check inside a staging container (needs PW env)."""
import json, os, urllib.request
from datetime import date

B = "http://localhost:8080/api/v1"; TOK = None
def call(m, p, body=None):
    r = urllib.request.Request(B + p, method=m, data=json.dumps(body).encode() if body is not None else None, headers={"Content-Type": "application/json"})
    if TOK: r.add_header("Authorization", "Bearer " + TOK)
    try:
        with urllib.request.urlopen(r, timeout=120) as x:
            t = x.read().decode(); return x.status, (json.loads(t) if t else None)
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode()[:250]
s, d = call("POST", "/users/auth/login/", {"email": "alialkanad@gmail.com", "password": os.environ["PW"]}); TOK = d["access_token"]
P = "60b03b9f-24ad-41a4-b656-60f42de5bc2f"; V = "/variant-payroll"; T = date.today().isoformat()
def show(n, r, f=None):
    s, b = r; print(n, s, json.dumps(f(b) if (f and s < 300) else b, ensure_ascii=False, default=str)[:400], flush=True); return b
fig = lambda t: {k: t[k] for k in ("code", "status", "total", "done_qty", "pending_qty", "approved_amount", "paid_amount", "unpaid_amount")}
ws = call("GET", f"{V}/projects/{P}/workers")[1]
w = ws[0]
projects = call("GET", "/projects/")[1]; projects = projects if isinstance(projects, list) else projects.get("items", [])
for p in projects:
    items = call("GET", f"{V}/projects/{p['id']}/boq-items?q=")[1]
    print("BOQ", p["name"][:25], len(items) if isinstance(items, list) else items, (items[0]["ordinal"], items[0]["description"][:40], items[0]["unit"]) if isinstance(items, list) and items else "")
boq = next((i for p in projects for i in (call("GET", f"{V}/projects/{p['id']}/boq-items")[1] or [])), None)
t1 = show("create_worker_task", call("POST", f"{V}/projects/{P}/tasks", {"title": "تجربة - نجارة سقف بيت 7", "worker_id": w["id"], "unit": "م²", "quantity": "100", "unit_rate": "500", "start_date": T}), fig)
t2 = show("create_outside_task", call("POST", f"{V}/projects/{P}/tasks", {"title": "تجربة - تمديد صرف صحي", "assignee_name": "تجربة - مقاول سباكة", "assignee_phone": "77000000", "unit": "مقطوعية", "quantity": "1", "unit_rate": "120000",
    "boq_position_id": boq["id"] if boq else None, "boq_label": f"{boq['ordinal']} {boq['description'][:60]}" if boq else None}), lambda b: fig(b) | {"boq": b["boq_label"], "contact": bool(b["contact_id"])})
show("create_no_name", call("POST", f"{V}/projects/{P}/tasks", {"title": "x", "unit": "م²", "quantity": "1", "unit_rate": "1"}))
show("claim_future", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": "2030-01-01", "quantity": "10"}))
show("claim_too_much", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": T, "quantity": "150"}))
a = show("claim1_40", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": T, "quantity": "40", "note": "الجزء الأول"}), fig)
c1 = a and call("GET", f"{V}/projects/{P}/tasks/{t1['id']}")[1]["claims"][0]
b = show("claim2_30", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": T, "quantity": "30"}), fig)
c2 = call("GET", f"{V}/projects/{P}/tasks/{t1['id']}")[1]["claims"][1]
show("approve1", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/decide", {"approve": True}), lambda b: fig(b) | {"inv": b["claims"][0]["invoice_number"], "st": b["claims"][0]["status"]})
show("approve1_again", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/decide", {"approve": True}))
show("reject2", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c2['id']}/decide", {"approve": False, "reason": "الكمية غير صحيحة"}), lambda b: fig(b) | {"st": b["claims"][1]["status"], "why": b["claims"][1]["reject_reason"]})
show("rate_change_locked", call("PATCH", f"{V}/projects/{P}/tasks/{t1['id']}", {"unit_rate": "600"}))
show("cancel_locked", call("PATCH", f"{V}/projects/{P}/tasks/{t1['id']}", {"status": "cancelled"}))
show("pay_future", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/pay", {"payment_date": "2030-01-01"}))
show("pay_too_much", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/pay", {"payment_date": T, "amount": "999999"}))
show("pay_part", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/pay", {"payment_date": T, "amount": "5000"}), lambda b: fig(b) | {"st": b["claims"][0]["status"], "paid": b["claims"][0]["paid_amount"]})
show("pay_rest", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c1['id']}/pay", {"payment_date": T}), lambda b: fig(b) | {"st": b["claims"][0]["status"], "paid": b["claims"][0]["paid_amount"]})
show("claim_complete", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": T, "complete": True}), lambda b: fig(b) | {"last_qty": b["claims"][-1]["quantity"]})
c3 = call("GET", f"{V}/projects/{P}/tasks/{t1['id']}")[1]["claims"][-1]
show("approve3", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims/{c3['id']}/decide", {"approve": True}), fig)
show("claim_after_complete", call("POST", f"{V}/projects/{P}/tasks/{t1['id']}/claims", {"claim_date": T, "quantity": "1"}))
show("t2_complete", call("POST", f"{V}/projects/{P}/tasks/{t2['id']}/claims", {"claim_date": T, "complete": True}), fig)
lst = show("list", call("GET", f"{V}/projects/{P}/tasks"), lambda b: {"n": len(b["tasks"]), "totals": b["totals"], "can": [b["can_approve"], b["can_pay"]]})
inv = call("GET", f"/finance/?project_id={P}&direction=payable&limit=100")[1]; inv = inv if isinstance(inv, list) else inv.get("items", [])
print("INVOICES", [(i["invoice_number"], i["status"], i["amount_total"]) for i in inv if i["invoice_number"].startswith("MHM-")])
