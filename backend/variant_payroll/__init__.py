"""Variant monthly payroll (add-on module for Variant Architecture Studio).

Monthly salary and day-labour payroll: worker profiles, project transfers, the
foreman's daily attendance sheet with an evening reminder, and engineer approval.
Mounted by the core loader at ``/api/v1/variant-payroll``.
"""

__all__ = ["on_startup"]

NOTIFICATION_TEMPLATES = {
    "variant_payroll.notify.attendance_title": "تذكير: سجّل حضور العمال - {project}",
    "variant_payroll.notify.attendance_body": "لم يُرسل كشف حضور يوم {date} لمشروع {project} بعد. افتح الرواتب الشهرية وسجّل الحضور والغياب.",
    "variant_payroll.notify.attendance_late_body": "كشف حضور يوم {date} لمشروع {project} ما زال ناقصاً. سجّله الآن قبل أن يُنسى.",
    "variant_payroll.notify.sheet_submitted_title": "كشف حضور بانتظار اعتمادك - {project}",
    "variant_payroll.notify.sheet_submitted_body": "أرسل المشرف كشف حضور يوم {date} لمشروع {project}. راجعه واعتمده.",
    "variant_payroll.notify.task_new_title": "مهمة جديدة بالقطعة - {project}",
    "variant_payroll.notify.task_new_body": "أُضيفت مهمة \"{task}\" ينفّذها {who}. سجّل الإنجاز عند انتهاء العمل.",
    "variant_payroll.notify.claim_title": "إنجاز مهمة بانتظار اعتمادك - {project}",
    "variant_payroll.notify.claim_body": "سجّل المشرف إنجاز {qty} في مهمة \"{task}\" ({who}) بمبلغ {amount}. راجعه واعتمده.",
    "variant_payroll.notify.claim_approved_title": "اعتُمد إنجاز مهمة - {project}",
    "variant_payroll.notify.claim_approved_body": "اعتمد المهندس دفعة مهمة \"{task}\" بمبلغ {amount}.",
    "variant_payroll.notify.claim_rejected_title": "رُفض إنجاز مهمة - {project}",
    "variant_payroll.notify.claim_rejected_body": "رفض المهندس الإنجاز المسجّل في مهمة \"{task}\". السبب: {reason}",
}


async def on_startup() -> None:
    from app.modules.variant_payroll.permissions import register_variant_payroll_permissions

    register_variant_payroll_permissions()
    try:
        from app.modules.notifications import templates as _t

        for key, text in NOTIFICATION_TEMPLATES.items():
            _t._TEMPLATES.setdefault(key, text)
    except Exception:  # notifications optional
        pass
    from app.modules.variant_payroll import mailcfg, reminder

    reminder.start()
    await mailcfg.apply_from_db()
    await mailcfg.apply_sso_from_db()
    from app.modules.variant_payroll import welcome

    welcome.register()
