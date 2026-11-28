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
    from app.modules.variant_payroll import reminder

    reminder.start()
