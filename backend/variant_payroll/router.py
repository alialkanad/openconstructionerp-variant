"""Variant monthly payroll API (auto-mounted at /api/v1/variant-payroll).

    GET  /projects/{pid}/settings                 project payroll settings
    PUT  /projects/{pid}/settings                 save settings (manage)
    GET  /projects/{pid}/workers                  workers on the project
    POST /projects/{pid}/workers                  add a worker (foreman: day labour only)
    PATCH /workers/{wid}                          edit a worker
    POST /workers/{wid}/transfer                  move a worker to another project (manage)
    GET  /workers/{wid}/assignments               project history
    GET  /workers/search?q=                       find an existing worker by name
    GET  /projects/{pid}/sheets/{day}             the daily sheet (expected workers pre-filled)
    PUT  /projects/{pid}/sheets/{day}             save / submit the daily sheet
    POST /projects/{pid}/sheets/{day}/approve     engineer approves the day
    POST /projects/{pid}/sheets/{day}/reopen      engineer reopens the day
    GET  /projects/{pid}/sheets?start=&end=       sheet list with totals
    GET  /projects/{pid}/month/{yyyy-mm}          attendance and pay preview for a month
    GET  /me/pending                              days the caller still has to record / approve
    GET  /user-options                            users for the settings pickers (manage)
    GET  /templates                               worker templates to pick from (seeded on first read)
    POST /templates  PUT/DELETE /templates/{id}   manage templates (manage)

  Phase 5 (reports, loans and leave):
    GET        /projects/{pid}/labor-cost?start=&end=       labor cost by month vs budget
    GET        /labor-cost/overview?start=&end=             the same, one line per project
    GET/POST   /projects/{pid}/loans                        loans repaid by monthly installments
    DELETE     /projects/{pid}/loans/{lid}                  only before any installment was taken
    GET        /projects/{pid}/leave                        paid-leave balance of monthly staff
  Phase 4 (piece-rate tasks, paid outside the monthly payroll):
    GET/POST   /projects/{pid}/tasks                        list (with totals) / create
    GET/PATCH/DELETE /projects/{pid}/tasks/{tid}
    POST       /projects/{pid}/tasks/{tid}/claims           foreman reports work done
    DELETE     /projects/{pid}/tasks/{tid}/claims/{cid}
    POST       /projects/{pid}/tasks/{tid}/claims/{cid}/decide   engineer approves (invoice) or rejects
    POST       /projects/{pid}/tasks/{tid}/claims/{cid}/pay      manager pays, fully or in parts
    GET        /projects/{pid}/boq-items?q=                 BOQ items to link a task to
  Phase 2 (advances, bonuses, CNSS, closing the month):
    GET/POST   /projects/{pid}/advances?month=     advances & expenses on a worker's account
    DELETE     /projects/{pid}/advances/{id}
    GET/POST   /projects/{pid}/adjustments?month=  bonus / allowance / deduction (manage)
    DELETE     /projects/{pid}/adjustments/{id}
    GET        /projects/{pid}/payroll/{yyyy-mm}   preview, or the closed month
    POST       /projects/{pid}/payroll/{yyyy-mm}/approve   close: payslips + invoices (engineer)
    POST       /projects/{pid}/payroll/{yyyy-mm}/pay       record salary payments (manage)
    POST       /projects/{pid}/payroll/{yyyy-mm}/reopen    undo before any payment (manage)
    GET        /projects/{pid}/payroll/{yyyy-mm}/payslip/{wid}
"""

import uuid
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select

from app.dependencies import (
    CurrentUserId,
    CurrentUserPayload,
    RequirePermission,
    SessionDep,
    verify_project_access,
)
from app.modules.variant_payroll.schemas import (
    AssignmentOut,
    MonthOut,
    PendingOut,
    SettingsIn,
    SettingsOut,
    SheetIn,
    SheetOut,
    SheetSummary,
    TemplateIn,
    TemplateOut,
    TransferIn,
    AdjustmentIn,
    AdjustmentOut,
    AdvanceIn,
    AdvanceOut,
    PayIn,
    PayrollOut,
    UserOption,
    WorkerCreate,
    WorkerOut,
    WorkerUpdate,
)
from app.modules.variant_payroll.custody import CustodyService
from app.modules.variant_payroll.i18n_errors import LocalizedRoute
from app.modules.variant_payroll.payrun import PayRunService
from app.modules.variant_payroll.schemas import (
    BoqItemOut,
    CustodyCloseIn,
    CustodyIn,
    CustodyItemIn,
    CustodyOut,
    ClaimDecision,
    ClaimIn,
    ClaimPayIn,
    TaskIn,
    TaskListOut,
    TaskOut,
    TaskUpdate,
)
from app.modules.variant_payroll.tasks import TaskService
from app.modules.variant_payroll.loans import LoanService
from app.modules.variant_payroll.reports import ReportService
from app.modules.variant_payroll.schemas import LeaveOut, LoanIn, LoanOut
from app.modules.variant_payroll.service import PayrollService, TemplateService

router = APIRouter(tags=["Variant Monthly Payroll"], route_class=LocalizedRoute)

READ = [Depends(RequirePermission("variant_payroll.read"))]
ATTEND = [Depends(RequirePermission("variant_payroll.attendance"))]
MANAGE = [Depends(RequirePermission("variant_payroll.manage"))]


def _role(payload: dict) -> str:
    return str(payload.get("role") or "viewer")


async def _worker_with_access(svc: PayrollService, wid: uuid.UUID, user_id: str, session) -> object:
    w = await svc.get_worker(wid)
    if w.project_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "العامل غير موجود")
    await verify_project_access(w.project_id, user_id, session)
    return w


# ── settings ────────────────────────────────────────────────────────────────


@router.get("/projects/{project_id}/settings", response_model=SettingsOut, dependencies=READ)
async def get_settings(project_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> SettingsOut:
    await verify_project_access(project_id, user_id, session)
    return await PayrollService(session).get_settings(project_id)


@router.put("/projects/{project_id}/settings", response_model=SettingsOut, dependencies=MANAGE)
async def save_settings(
    project_id: uuid.UUID, data: SettingsIn, user_id: CurrentUserId, session: SessionDep
) -> SettingsOut:
    await verify_project_access(project_id, user_id, session)
    out = await PayrollService(session).save_settings(project_id, data)
    await session.commit()
    return out


@router.get("/user-options", response_model=list[UserOption], dependencies=MANAGE)
async def user_options(session: SessionDep) -> list[UserOption]:
    from app.modules.users.models import User

    res = await session.execute(select(User).where(User.is_active.is_(True)).order_by(User.full_name))
    return [UserOption(id=u.id, full_name=u.full_name or u.email, email=u.email, role=str(u.role)) for u in res.scalars()]


# ── workers ─────────────────────────────────────────────────────────────────


@router.get("/projects/{project_id}/workers", response_model=list[WorkerOut], dependencies=READ)
async def list_workers(
    project_id: uuid.UUID,
    user_id: CurrentUserId,
    session: SessionDep,
    include_inactive: bool = False,
) -> list[WorkerOut]:
    await verify_project_access(project_id, user_id, session)
    rows = await PayrollService(session).list_workers(project_id, include_inactive)
    return [WorkerOut.model_validate(w) for w in rows]


@router.post(
    "/projects/{project_id}/workers",
    response_model=WorkerOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=ATTEND,
)
async def create_worker(
    project_id: uuid.UUID,
    data: WorkerCreate,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> WorkerOut:
    await verify_project_access(project_id, user_id, session)
    w = await PayrollService(session).create_worker(project_id, data, user_id, _role(payload))
    out = WorkerOut.model_validate(w)
    await session.commit()
    return out


@router.get("/workers/search", response_model=list[WorkerOut], dependencies=READ)
async def search_workers(session: SessionDep, q: str = Query(min_length=1, max_length=100)) -> list[WorkerOut]:
    return [WorkerOut.model_validate(w) for w in await PayrollService(session).search_workers(q)]


@router.patch("/workers/{worker_id}", response_model=WorkerOut, dependencies=ATTEND)
async def update_worker(
    worker_id: uuid.UUID,
    data: WorkerUpdate,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> WorkerOut:
    svc = PayrollService(session)
    w = await _worker_with_access(svc, worker_id, user_id, session)
    w = await svc.update_worker(w, data, _role(payload))
    out = WorkerOut.model_validate(w)
    await session.commit()
    return out


@router.post("/workers/{worker_id}/transfer", response_model=WorkerOut, dependencies=MANAGE)
async def transfer_worker(
    worker_id: uuid.UUID, data: TransferIn, user_id: CurrentUserId, session: SessionDep
) -> WorkerOut:
    svc = PayrollService(session)
    w = await _worker_with_access(svc, worker_id, user_id, session)
    await verify_project_access(data.to_project_id, user_id, session)
    w = await svc.transfer(w, data)
    out = WorkerOut.model_validate(w)
    await session.commit()
    return out


@router.get("/workers/{worker_id}/assignments", response_model=list[AssignmentOut], dependencies=READ)
async def worker_assignments(worker_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[AssignmentOut]:
    svc = PayrollService(session)
    await _worker_with_access(svc, worker_id, user_id, session)
    out = []
    for a, name in await svc.assignments(worker_id):
        item = AssignmentOut.model_validate(a)
        item.project_name = name
        out.append(item)
    return out


# ── attendance ──────────────────────────────────────────────────────────────


@router.get("/projects/{project_id}/sheets/{day}", response_model=SheetOut, dependencies=READ)
async def get_sheet(
    project_id: uuid.UUID, day: date, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> SheetOut:
    await verify_project_access(project_id, user_id, session)
    return await PayrollService(session).get_sheet(project_id, day, user_id, _role(payload))


@router.put("/projects/{project_id}/sheets/{day}", response_model=SheetOut, dependencies=ATTEND)
async def save_sheet(
    project_id: uuid.UUID,
    day: date,
    data: SheetIn,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> SheetOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayrollService(session)
    await svc.save_sheet(project_id, day, data, user_id, _role(payload))
    await session.commit()
    return await svc.get_sheet(project_id, day, user_id, _role(payload))


@router.post("/projects/{project_id}/sheets/{day}/approve", response_model=SheetOut, dependencies=READ)
async def approve_sheet(
    project_id: uuid.UUID, day: date, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> SheetOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayrollService(session)
    await svc.set_sheet_status(project_id, day, "approved", user_id, _role(payload))
    await session.commit()
    return await svc.get_sheet(project_id, day, user_id, _role(payload))


@router.post("/projects/{project_id}/sheets/{day}/reopen", response_model=SheetOut, dependencies=READ)
async def reopen_sheet(
    project_id: uuid.UUID, day: date, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> SheetOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayrollService(session)
    await svc.set_sheet_status(project_id, day, "reopened", user_id, _role(payload))
    await session.commit()
    return await svc.get_sheet(project_id, day, user_id, _role(payload))


@router.get("/projects/{project_id}/sheets", response_model=list[SheetSummary], dependencies=READ)
async def list_sheets(
    project_id: uuid.UUID,
    user_id: CurrentUserId,
    session: SessionDep,
    start: date | None = None,
    end: date | None = None,
) -> list[SheetSummary]:
    await verify_project_access(project_id, user_id, session)
    end = end or date.today()
    start = start or end - timedelta(days=31)
    return await PayrollService(session).list_sheets(project_id, start, end)


@router.get("/projects/{project_id}/month/{month}", response_model=MonthOut, dependencies=READ)
async def month_view(project_id: uuid.UUID, month: str, user_id: CurrentUserId, session: SessionDep) -> MonthOut:
    await verify_project_access(project_id, user_id, session)
    try:
        y, m = (int(x) for x in month.split("-"))
        date(y, m, 1)
    except ValueError as exc:
        raise HTTPException(422, "month must be YYYY-MM") from exc
    return await PayrollService(session).month(project_id, y, m)


@router.get("/me/pending", response_model=list[PendingOut], dependencies=READ)
async def my_pending(user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep) -> list[PendingOut]:
    rows = await PayrollService(session).pending_for(user_id, _role(payload))
    return [PendingOut(**r) for r in rows]


# ── worker templates ────────────────────────────────────────────────────────


@router.get("/templates", response_model=list[TemplateOut], dependencies=READ)
async def list_templates(session: SessionDep, include_inactive: bool = False) -> list[TemplateOut]:
    rows = await TemplateService(session).list(include_inactive)
    out = [TemplateOut.model_validate(t) for t in rows]
    await session.commit()  # persists the default set on first read
    return out


@router.post("/templates", response_model=TemplateOut, status_code=status.HTTP_201_CREATED, dependencies=MANAGE)
async def create_template(data: TemplateIn, session: SessionDep) -> TemplateOut:
    t = await TemplateService(session).create(data)
    out = TemplateOut.model_validate(t)
    await session.commit()
    return out


@router.put("/templates/{template_id}", response_model=TemplateOut, dependencies=MANAGE)
async def update_template(template_id: uuid.UUID, data: TemplateIn, session: SessionDep) -> TemplateOut:
    t = await TemplateService(session).update(template_id, data)
    out = TemplateOut.model_validate(t)
    await session.commit()
    return out


@router.delete("/templates/{template_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=MANAGE)
async def delete_template(template_id: uuid.UUID, session: SessionDep) -> None:
    await TemplateService(session).delete(template_id)
    await session.commit()


# ── phase 2: advances, adjustments, payroll month ───────────────────────────


def _month(month: str) -> str:
    try:
        y, m = (int(x) for x in month.split("-"))
        date(y, m, 1)
    except ValueError as exc:
        raise HTTPException(422, "month must be YYYY-MM") from exc
    return f"{y:04d}-{m:02d}"


@router.get("/projects/{project_id}/advances", response_model=list[AdvanceOut], dependencies=READ)
async def list_advances(project_id: uuid.UUID, month: str, user_id: CurrentUserId, session: SessionDep) -> list[AdvanceOut]:
    await verify_project_access(project_id, user_id, session)
    out = []
    for a, name in await PayRunService(session).list_advances(project_id, _month(month)):
        item = AdvanceOut.model_validate(a)
        item.worker_name = name
        out.append(item)
    return out


@router.post("/projects/{project_id}/advances", response_model=AdvanceOut, status_code=201, dependencies=ATTEND)
async def add_advance(project_id: uuid.UUID, data: AdvanceIn, user_id: CurrentUserId, session: SessionDep) -> AdvanceOut:
    await verify_project_access(project_id, user_id, session)
    a = await PayRunService(session).add_advance(project_id, data, user_id)
    out = AdvanceOut.model_validate(a)
    await session.commit()
    return out


@router.delete("/projects/{project_id}/advances/{advance_id}", status_code=204, dependencies=ATTEND)
async def delete_advance(project_id: uuid.UUID, advance_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> None:
    await verify_project_access(project_id, user_id, session)
    await PayRunService(session).delete_advance(project_id, advance_id)
    await session.commit()


@router.get("/projects/{project_id}/adjustments", response_model=list[AdjustmentOut], dependencies=READ)
async def list_adjustments(
    project_id: uuid.UUID, month: str, user_id: CurrentUserId, session: SessionDep
) -> list[AdjustmentOut]:
    await verify_project_access(project_id, user_id, session)
    out = []
    for a, name in await PayRunService(session).list_adjustments(project_id, _month(month)):
        item = AdjustmentOut.model_validate(a)
        item.worker_name = name
        out.append(item)
    return out


@router.post("/projects/{project_id}/adjustments", response_model=AdjustmentOut, status_code=201, dependencies=MANAGE)
async def add_adjustment(
    project_id: uuid.UUID, data: AdjustmentIn, user_id: CurrentUserId, session: SessionDep
) -> AdjustmentOut:
    await verify_project_access(project_id, user_id, session)
    a = await PayRunService(session).add_adjustment(project_id, data, user_id)
    out = AdjustmentOut.model_validate(a)
    await session.commit()
    return out


@router.delete("/projects/{project_id}/adjustments/{adjustment_id}", status_code=204, dependencies=MANAGE)
async def delete_adjustment(
    project_id: uuid.UUID, adjustment_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep
) -> None:
    await verify_project_access(project_id, user_id, session)
    await PayRunService(session).delete_adjustment(project_id, adjustment_id)
    await session.commit()


@router.get("/projects/{project_id}/payroll/{month}", response_model=PayrollOut, dependencies=READ)
async def get_payroll(
    project_id: uuid.UUID, month: str, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> PayrollOut:
    await verify_project_access(project_id, user_id, session)
    return await PayRunService(session).payroll(project_id, _month(month), user_id, _role(payload))


@router.post("/projects/{project_id}/payroll/{month}/approve", response_model=PayrollOut, dependencies=READ)
async def approve_payroll(
    project_id: uuid.UUID, month: str, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> PayrollOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayRunService(session)
    await svc.approve(project_id, _month(month), user_id, _role(payload))
    await session.commit()
    return await svc.payroll(project_id, _month(month), user_id, _role(payload))


@router.post("/projects/{project_id}/payroll/{month}/pay", response_model=PayrollOut, dependencies=MANAGE)
async def pay_payroll(
    project_id: uuid.UUID,
    month: str,
    data: PayIn,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> PayrollOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayRunService(session)
    await svc.pay(project_id, _month(month), data, user_id, _role(payload))
    await session.commit()
    return await svc.payroll(project_id, _month(month), user_id, _role(payload))


@router.post("/projects/{project_id}/payroll/{month}/reopen", response_model=PayrollOut, dependencies=MANAGE)
async def reopen_payroll(
    project_id: uuid.UUID, month: str, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> PayrollOut:
    await verify_project_access(project_id, user_id, session)
    svc = PayRunService(session)
    await svc.reopen(project_id, _month(month), _role(payload))
    await session.commit()
    return await svc.payroll(project_id, _month(month), user_id, _role(payload))


@router.get("/projects/{project_id}/payroll/{month}/payslip/{worker_id}", dependencies=READ)
async def get_payslip(
    project_id: uuid.UUID,
    month: str,
    worker_id: uuid.UUID,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> dict:
    await verify_project_access(project_id, user_id, session)
    return await PayRunService(session).payslip(project_id, _month(month), worker_id, user_id, _role(payload))


# ── phase 4: piece-rate tasks ───────────────────────────────────────────────


@router.get("/projects/{project_id}/tasks", response_model=TaskListOut, dependencies=READ)
async def list_tasks(
    project_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> TaskListOut:
    await verify_project_access(project_id, user_id, session)
    return await TaskService(session).list(project_id, user_id, _role(payload))


@router.post("/projects/{project_id}/tasks", response_model=TaskOut, status_code=201, dependencies=ATTEND)
async def create_task(
    project_id: uuid.UUID, data: TaskIn, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    t = await svc.create(project_id, data, user_id, _role(payload))
    await session.commit()
    return await svc.one(project_id, t.id)


@router.get("/projects/{project_id}/tasks/{task_id}", response_model=TaskOut, dependencies=READ)
async def get_task(project_id: uuid.UUID, task_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    return await TaskService(session).one(project_id, task_id)


@router.patch("/projects/{project_id}/tasks/{task_id}", response_model=TaskOut, dependencies=ATTEND)
async def update_task(
    project_id: uuid.UUID,
    task_id: uuid.UUID,
    data: TaskUpdate,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    await svc.update(project_id, task_id, data, user_id, _role(payload))
    await session.commit()
    return await svc.one(project_id, task_id)


@router.delete("/projects/{project_id}/tasks/{task_id}", status_code=204, dependencies=ATTEND)
async def delete_task(
    project_id: uuid.UUID, task_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> None:
    await verify_project_access(project_id, user_id, session)
    await TaskService(session).delete(project_id, task_id, user_id, _role(payload))
    await session.commit()


@router.post("/projects/{project_id}/tasks/{task_id}/claims", response_model=TaskOut, status_code=201,
             dependencies=ATTEND)
async def add_claim(
    project_id: uuid.UUID, task_id: uuid.UUID, data: ClaimIn, user_id: CurrentUserId, session: SessionDep
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    await svc.add_claim(project_id, task_id, data, user_id)
    await session.commit()
    return await svc.one(project_id, task_id)


@router.delete("/projects/{project_id}/tasks/{task_id}/claims/{claim_id}", response_model=TaskOut,
               dependencies=ATTEND)
async def delete_claim(
    project_id: uuid.UUID, task_id: uuid.UUID, claim_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    await svc.delete_claim(project_id, task_id, claim_id)
    await session.commit()
    return await svc.one(project_id, task_id)


@router.post("/projects/{project_id}/tasks/{task_id}/claims/{claim_id}/decide", response_model=TaskOut,
             dependencies=ATTEND)
async def decide_claim(
    project_id: uuid.UUID,
    task_id: uuid.UUID,
    claim_id: uuid.UUID,
    data: ClaimDecision,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    await svc.decide(project_id, task_id, claim_id, data, user_id, _role(payload))
    await session.commit()
    return await svc.one(project_id, task_id)


@router.post("/projects/{project_id}/tasks/{task_id}/claims/{claim_id}/pay", response_model=TaskOut,
             dependencies=MANAGE)
async def pay_claim(
    project_id: uuid.UUID,
    task_id: uuid.UUID,
    claim_id: uuid.UUID,
    data: ClaimPayIn,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
) -> TaskOut:
    await verify_project_access(project_id, user_id, session)
    svc = TaskService(session)
    await svc.pay(project_id, task_id, claim_id, data, user_id, _role(payload))
    await session.commit()
    return await svc.one(project_id, task_id)


@router.get("/projects/{project_id}/boq-items", response_model=list[BoqItemOut], dependencies=READ)
async def boq_items(
    project_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep, q: str | None = Query(default=None, max_length=100)
) -> list[BoqItemOut]:
    await verify_project_access(project_id, user_id, session)
    return await TaskService(session).boq_items(project_id, q)


# ── phase 5: loans and leave ────────────────────────────────────────────────


@router.get("/projects/{project_id}/loans", response_model=list[LoanOut], dependencies=READ)
async def list_loans(project_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[LoanOut]:
    await verify_project_access(project_id, user_id, session)
    return await LoanService(session).list(project_id)


@router.post("/projects/{project_id}/loans", response_model=LoanOut, status_code=201, dependencies=ATTEND)
async def create_loan(
    project_id: uuid.UUID, data: LoanIn, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> LoanOut:
    await verify_project_access(project_id, user_id, session)
    out = await LoanService(session).create(project_id, data, user_id, _role(payload))
    await session.commit()
    return out


@router.delete("/projects/{project_id}/loans/{loan_id}", status_code=204, dependencies=ATTEND)
async def delete_loan(
    project_id: uuid.UUID, loan_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> None:
    await verify_project_access(project_id, user_id, session)
    await LoanService(session).delete(project_id, loan_id, user_id, _role(payload))
    await session.commit()


@router.get("/projects/{project_id}/leave", response_model=list[LeaveOut], dependencies=READ)
async def leave_balances(project_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep) -> list[LeaveOut]:
    await verify_project_access(project_id, user_id, session)
    return await LoanService(session).leave(project_id)


_YM = r"^\d{4}-\d{2}$"


@router.get("/projects/{project_id}/labor-cost", dependencies=READ)
async def labor_cost(
    project_id: uuid.UUID,
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
    start: str = Query(pattern=_YM),
    end: str = Query(pattern=_YM),
) -> dict:
    await verify_project_access(project_id, user_id, session)
    if end < start:
        raise HTTPException(422, "نهاية الفترة قبل بدايتها")
    return await ReportService(session).project(project_id, start, end, user_id, _role(payload))


@router.get("/labor-cost/overview", dependencies=READ)
async def labor_cost_overview(
    user_id: CurrentUserId,
    payload: CurrentUserPayload,
    session: SessionDep,
    start: str = Query(pattern=_YM),
    end: str = Query(pattern=_YM),
) -> list[dict]:
    from app.modules.projects.models import Project
    from app.modules.variant_payroll.models import PieceTask, Worker

    if end < start:
        raise HTTPException(422, "نهاية الفترة قبل بدايتها")
    with_staff = set(
        (await session.execute(select(Worker.project_id).where(Worker.project_id.is_not(None)).distinct())).scalars()
    ) | set((await session.execute(select(PieceTask.project_id).distinct())).scalars())
    out = []
    for pid in with_staff:
        try:
            await verify_project_access(pid, user_id, session)
        except HTTPException:
            continue
        if await session.get(Project, pid) is None:
            continue
        r = await ReportService(session).project(pid, start, end, user_id, _role(payload))
        out.append({k: r[k] for k in ("project_id", "project_name", "totals", "budget", "labor_budget",
                                      "share_of_budget", "share_of_labor_budget")})
    return sorted(out, key=lambda x: -x["totals"]["total"])


# ── floats (custody) ────────────────────────────────────────────────────────


@router.get("/projects/{project_id}/custody", response_model=list[CustodyOut], dependencies=READ)
async def list_custody(
    project_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep, worker_id: uuid.UUID | None = None
) -> list[CustodyOut]:
    await verify_project_access(project_id, user_id, session)
    return await CustodyService(session).list(project_id, worker_id)


@router.post("/projects/{project_id}/custody", response_model=CustodyOut, status_code=201, dependencies=ATTEND)
async def create_custody(
    project_id: uuid.UUID, data: CustodyIn, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> CustodyOut:
    await verify_project_access(project_id, user_id, session)
    svc = CustodyService(session)
    c = await svc.create(project_id, data, user_id, _role(payload))
    await session.commit()
    return await svc.one(project_id, c.id)


@router.delete("/projects/{project_id}/custody/{custody_id}", status_code=204, dependencies=ATTEND)
async def delete_custody(
    project_id: uuid.UUID, custody_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload,
    session: SessionDep,
) -> None:
    await verify_project_access(project_id, user_id, session)
    await CustodyService(session).delete(project_id, custody_id, user_id, _role(payload))
    await session.commit()


@router.post("/projects/{project_id}/custody/{custody_id}/items", response_model=CustodyOut, status_code=201,
             dependencies=ATTEND)
async def add_custody_item(
    project_id: uuid.UUID, custody_id: uuid.UUID, data: CustodyItemIn, user_id: CurrentUserId, session: SessionDep
) -> CustodyOut:
    await verify_project_access(project_id, user_id, session)
    svc = CustodyService(session)
    await svc.add_item(project_id, custody_id, data, user_id)
    await session.commit()
    session.expire_all()
    return await svc.one(project_id, custody_id)


@router.delete("/projects/{project_id}/custody/{custody_id}/items/{item_id}", status_code=204, dependencies=ATTEND)
async def delete_custody_item(
    project_id: uuid.UUID, custody_id: uuid.UUID, item_id: uuid.UUID, user_id: CurrentUserId, session: SessionDep
) -> None:
    await verify_project_access(project_id, user_id, session)
    await CustodyService(session).delete_item(project_id, custody_id, item_id)
    await session.commit()


@router.post("/projects/{project_id}/custody/{custody_id}/close", response_model=CustodyOut, dependencies=ATTEND)
async def close_custody(
    project_id: uuid.UUID, custody_id: uuid.UUID, data: CustodyCloseIn, user_id: CurrentUserId,
    payload: CurrentUserPayload, session: SessionDep,
) -> CustodyOut:
    await verify_project_access(project_id, user_id, session)
    svc = CustodyService(session)
    await svc.close(project_id, custody_id, data, user_id, _role(payload))
    await session.commit()
    session.expire_all()
    return await svc.one(project_id, custody_id)


@router.post("/projects/{project_id}/custody/{custody_id}/reopen", response_model=CustodyOut, dependencies=ATTEND)
async def reopen_custody(
    project_id: uuid.UUID, custody_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload,
    session: SessionDep,
) -> CustodyOut:
    await verify_project_access(project_id, user_id, session)
    svc = CustodyService(session)
    await svc.reopen(project_id, custody_id, user_id, _role(payload))
    await session.commit()
    session.expire_all()
    return await svc.one(project_id, custody_id)


# ── worker profile ──────────────────────────────────────────────────────────


@router.get("/workers/{worker_id}/profile", dependencies=READ)
async def worker_profile(
    worker_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from app.modules.variant_payroll.profile import ProfileService

    svc = PayrollService(session)
    w = await _worker_with_access(svc, worker_id, user_id, session)
    return await ProfileService(session).profile(w, user_id, _role(payload))


# ── project page ────────────────────────────────────────────────────────────


@router.get("/projects/{project_id}/hub", dependencies=READ)
async def project_hub(
    project_id: uuid.UUID, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from app.modules.variant_payroll.hub import HubService

    await verify_project_access(project_id, user_id, session)
    return await HubService(session).hub(project_id, user_id, _role(payload))


# ── outbound email settings (admin) ─────────────────────────────────────────


def _require_admin(payload: dict) -> None:
    if _role(payload) != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "إعدادات البريد للمدير فقط")


@router.get("/admin/mail-config")
async def get_mail_config(user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep) -> dict:
    from app.modules.variant_payroll import mailcfg

    _require_admin(payload)
    return mailcfg.public(await mailcfg.load(session))


@router.put("/admin/mail-config")
async def put_mail_config(
    data: dict, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from app.modules.variant_payroll import mailcfg

    _require_admin(payload)
    if not (data.get("host") or "").strip():
        raise HTTPException(422, "أدخل خادم البريد (SMTP)")
    if int(data.get("port") or 587) == 465:
        raise HTTPException(422, "استخدم المنفذ 587 (المنفذ 465 غير مدعوم في هذا التطبيق)")
    cfg = await mailcfg.save(session, data, user_id)
    await session.commit()
    mailcfg.apply(cfg)
    return mailcfg.public(cfg)


@router.post("/admin/mail-config/test")
async def test_mail_config(
    data: dict, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from app.core.email import EmailMessage, get_email_service

    _require_admin(payload)
    to = (data.get("to") or "").strip()
    if not to:
        raise HTTPException(422, "أدخل البريد الذي سنرسل إليه رسالة التجربة")
    html = (
        "<div dir='rtl' style='font-family:Tahoma,Arial'><h3>رسالة تجربة</h3>"
        "<p>إذا وصلتك هذه الرسالة فالبريد يعمل، ورسائل استعادة كلمة المرور ستصل للمستخدمين.</p>"
        "<p dir='ltr'>Test email: outbound email is working.</p></div>"
    )
    result = await get_email_service().send(
        EmailMessage(to=to, subject="رسالة تجربة من النظام / Test email", html_body=html, tags=["variant_mail_test"])
    )
    return {"ok": bool(getattr(result, "ok", False) or getattr(result, "success", False)),
            "backend": getattr(result, "backend", ""), "reason": getattr(result, "reason", "")}


@router.get("/admin/sso-config")
async def get_sso_config(user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep) -> dict:
    from app.modules.variant_payroll import mailcfg

    _require_admin(payload)
    return mailcfg.public_sso(await mailcfg.load_sso(session))


@router.put("/admin/sso-config")
async def put_sso_config(
    data: dict, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from app.modules.variant_payroll import mailcfg

    _require_admin(payload)
    if data.get("enabled") and not (data.get("client_id") or "").strip():
        raise HTTPException(422, "أدخل Client ID من Google")
    cfg = await mailcfg.save_sso(session, data, user_id)
    if cfg.enabled and not cfg.client_secret_enc:
        raise HTTPException(422, "أدخل Client secret من Google")
    await session.commit()
    mailcfg.apply_sso(cfg)
    return mailcfg.public_sso(cfg)


@router.post("/admin/welcome")
async def resend_welcome(
    data: dict, user_id: CurrentUserId, payload: CurrentUserPayload, session: SessionDep
) -> dict:
    from sqlalchemy import func as _f

    from app.modules.users.models import User
    from app.modules.variant_payroll.welcome import send_welcome

    _require_admin(payload)
    email = (data.get("email") or "").strip().lower()
    u = (await session.execute(select(User).where(_f.lower(User.email) == email))).scalars().first()
    if u is None:
        raise HTTPException(404, "لا يوجد مستخدم بهذا البريد")
    result = await send_welcome(str(u.id), delay=0, any_user=True)
    return {"ok": result == "sent", "reason": result}
