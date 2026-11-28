"""End-to-end API check run inside a staging container: python staging_api_test.py (needs PW env)."""
import json, os, urllib.request, asyncio
B="http://localhost:8080/api/v1"; TOK=None
def call(m,p,body=None):
    r=urllib.request.Request(B+p,method=m,data=json.dumps(body).encode() if body is not None else None,headers={"Content-Type":"application/json"})
    if TOK: r.add_header("Authorization","Bearer "+TOK)
    try:
        with urllib.request.urlopen(r,timeout=60) as x:
            t=x.read().decode(); return x.status,(json.loads(t) if t else None)
    except urllib.error.HTTPError as e: return e.code,e.read().decode()[:300]
s,d=call("POST","/users/auth/login/",{"email":"alialkanad@gmail.com","password":os.environ["PW"]}); TOK=d["access_token"]
me=call("GET","/users/me/")[1]; MID=me["id"]
P="60b03b9f-24ad-41a4-b656-60f42de5bc2f"; M="026b71fe-dc5c-4f8b-ae6f-652149ba0d14"; V="/variant-payroll"
def show(n,r,keys=None):
    s,b=r
    if keys and isinstance(b,dict): b={k:b.get(k) for k in keys}
    print(n,s,str(b)[:300],flush=True); return b
show("settings0",call("GET",f"{V}/projects/{P}/settings"))
show("settings",call("PUT",f"{V}/projects/{P}/settings",{"foreman_user_id":MID,"approver_user_id":MID,"reminder_time":"17:00","morning_reminder_time":"08:00","day_divisor":26,"weekend_days":"4","timezone":"Africa/Djibouti","currency_code":"DJF","reminder_enabled":True}),["saved","foreman_user_id","day_divisor"])
show("users",call("GET",f"{V}/user-options"))
w1=show("w_month",call("POST",f"{V}/projects/{P}/workers",{"name":"تجربة - عامل شهري","worker_type":"monthly_attendance","monthly_salary":"52000","trade":"نجار","start_date":"2026-11-01"}),["id","contact_id","worker_type"])
w2=show("w_fixed",call("POST",f"{V}/projects/{P}/workers",{"name":"تجربة - مشرف شهري","worker_type":"monthly_fixed","monthly_salary":"80000","start_date":"2026-11-01"}),["id","contact_id"])
w3=show("w_daily",call("POST",f"{V}/projects/{P}/workers",{"name":"تجربة - عامل يومية","worker_type":"daily","daily_rate":"1500","start_date":"2026-11-20"}),["id","daily_rate"])
show("workers",call("GET",f"{V}/projects/{P}/workers"))
# reminder pass at 18:00 Djibouti
from datetime import datetime, timezone
from app.modules.variant_payroll.reminder import run_once
n=asyncio.run(run_once(datetime(2026,11,28,15,5,tzinfo=timezone.utc))); print("REMINDERS_SENT",n)
n=asyncio.run(run_once(datetime(2026,11,28,15,10,tzinfo=timezone.utc))); print("REMINDERS_SENT_AGAIN",n)
nt=call("GET","/notifications/?limit=5")[1]; items=nt if isinstance(nt,list) else nt.get("items",[])
for i in items[:3]: print("NOTIF",i.get("title_default"),"|",i.get("body_default"),"|",i.get("action_url"))
show("pending",call("GET",f"{V}/me/pending"))
sh=show("sheet_get",call("GET",f"{V}/projects/{P}/sheets/2026-11-26"),["saved","is_working_day","status","lines","can_approve"])
lines=[{"worker_id":w1["id"],"status":"absent","day_wage":"0","paid_amount":"0"},{"worker_id":w2["id"],"status":"present","day_wage":"0","paid_amount":"2000"},{"worker_id":w3["id"],"status":"half","day_wage":"1600","paid_amount":"800"}]
show("sheet_submit",call("PUT",f"{V}/projects/{P}/sheets/2026-11-26",{"lines":lines,"submit":True}),["status","present","absent","day_wages","paid_total","can_approve"])
show("approve",call("POST",f"{V}/projects/{P}/sheets/2026-11-26/approve"),["status","approved_by_name","can_edit"])
show("reopen",call("POST",f"{V}/projects/{P}/sheets/2026-11-26/reopen"),["status"])
show("approve2",call("POST",f"{V}/projects/{P}/sheets/2026-11-26/approve"),["status"])
show("friday",call("GET",f"{V}/projects/{P}/sheets/2026-11-27"),["is_working_day"])
show("future",call("PUT",f"{V}/projects/{P}/sheets/2026-12-15",{"lines":[],"submit":False}))
show("sheets",call("GET",f"{V}/projects/{P}/sheets?start=2026-11-01&end=2026-11-30"))
mo=show("month",call("GET",f"{V}/projects/{P}/month/2026-11"),["working_days","missing_sheets","total_earned","total_cash_paid"])
for w in call("GET",f"{V}/projects/{P}/month/2026-11")[1]["workers"]: print("  MW",w["worker_name"],w["expected_days"],w["present_days"],w["absent_days"],w["unrecorded_days"],w["absence_deduction"],w["earned"],w["cash_paid"],w["full_period"])
show("transfer",call("POST",f"{V}/workers/{w3['id']}/transfer",{"to_project_id":M,"transfer_date":"2026-11-28","note":"test"}),["project_id"])
show("assign",call("GET",f"{V}/workers/{w3['id']}/assignments"))
show("mosque_workers",call("GET",f"{V}/projects/{M}/workers"))
show("deactivate",call("PATCH",f"{V}/workers/{w1['id']}",{"active":False}),["active","end_date"])
show("search",call("GET",f"{V}/workers/search?q=%D8%AA%D8%AC%D8%B1%D8%A8%D8%A9"))
c=call("GET",f"/contacts/{w1['contact_id']}")[1]; print("CONTACT",c.get("company_name") if isinstance(c,dict) else c)
