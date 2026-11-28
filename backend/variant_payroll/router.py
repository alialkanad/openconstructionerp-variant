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
    UserOption,
    WorkerCreate,
    WorkerOut,
    WorkerUpdate,
)
from app.modules.variant_payroll.service import PayrollService, TemplateService

router = APIRouter(tags=["Variant Monthly Payroll"])

READ = [Depends(RequirePermission("variant_payroll.read"))]
ATTEND = [Depends(RequirePermission("variant_payroll.attendance"))]
MANAGE = [Depends(RequirePermission("variant_payroll.manage"))]


def _role(payload: dict) -> str:
    return str(payload.get("role") or "viewer")


async def _worker_with_access(svc: PayrollService, wid: uuid.UUID, user_id: str, session) -> object:
    w = await svc.get_worker(wid)
    if w.project_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Worker not found")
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
