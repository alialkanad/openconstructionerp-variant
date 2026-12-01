"""Error messages in the caller's language.

Messages are written in Arabic in the code. When the app runs in another
language (the frontend sends ``Accept-Language``), the router's route class
swaps the message for its English version before it reaches the screen.
"""

from __future__ import annotations

import re

from fastapi import HTTPException, Request
from fastapi.routing import APIRoute

EN: dict[str, str] = {
    "أول قسط قبل تاريخ القرض": "The first installment is before the loan date",
    "إضافة عمال شهريين للمدير فقط": "Only a manager can add monthly workers",
    "إعادة فتح الشهر للمدير فقط": "Only a manager can reopen a month",
    "اختر عاملاً أو اكتب اسم منفّذ المهمة": "Choose a worker or write the name of the person doing the task",
    "اعتماد الرواتب للمهندس فقط": "Only the engineer can approve the payroll",
    "اعتمد أو ارفض الإنجازات المنتظرة أولاً": "Approve or reject the waiting claims first",
    "اعتمد الشهر أولاً": "Approve the month first",
    "اعتُمد إنجاز على هذه المهمة، لذلك لا يمكن إلغاؤها أو حذفها. أغلقها بدلاً من ذلك":
        "Work was already approved on this task, so it cannot be cancelled or deleted. Close it instead",
    "اكتب الكمية المنجزة": "Write the quantity done",
    "الإنجاز غير موجود": "Claim not found",
    "الاعتماد وإعادة الفتح للمهندس فقط": "Only the engineer can approve or reopen",
    "البند غير موجود": "Adjustment not found",
    "السلفة غير موجودة": "Advance not found",
    "الشهر غير مقفل": "Month is not closed",
    "العامل غير موجود في هذا الشهر": "Worker not in this month",
    "العامل غير موجود": "Worker not found",
    "العامل لم يكن على هذا المشروع في ذلك التاريخ": "The worker was not on this project on that date",
    "العامل ليس على هذا المشروع": "The worker is not on this project",
    "العامل موجود في هذا المشروع أصلاً": "The worker is already on that project",
    "القالب غير موجود": "Template not found",
    "القرض غير موجود": "Loan not found",
    "القروض بالأقساط للعمال الشهريين فقط. لعامل اليومية سجّل سلفة":
        "Installment loans are for monthly staff only. For a day labourer, record an advance",
    "أدخل Client ID من Google": "Enter the Client ID from Google",
    "أدخل Client secret من Google": "Enter the Client secret from Google",
    "لا يوجد مستخدم بهذا البريد": "No user with this email",
    "إعدادات البريد للمدير فقط": "Only an admin can change the email settings",
    "أدخل خادم البريد (SMTP)": "Enter the mail server (SMTP)",
    "استخدم المنفذ 587 (المنفذ 465 غير مدعوم في هذا التطبيق)": "Use port 587 (port 465 is not supported by this app)",
    "أدخل البريد الذي سنرسل إليه رسالة التجربة": "Enter the address to send the test email to",
    "إعطاء العهد وإقفالها للمهندس أو المدير فقط": "Only the engineer or a manager can give or close floats",
    "العهدة غير موجودة": "Float not found",
    "لا يمكن أن يكون تاريخ العهدة في المستقبل": "The float date cannot be in the future",
    "احذف سطور الصرف أولاً": "Delete its spending lines first",
    "العهدة مقفلة": "This float is closed",
    "العهدة مفتوحة": "This float is open",
    "لا يمكن أن يكون التاريخ في المستقبل": "The date cannot be in the future",
    "التاريخ قبل تاريخ العهدة": "The date is before the float was given",
    "اختر العامل": "Choose the worker",
    "لا يُدفع لصاحب العهدة من عهدته. سجّلها سلفة عليه عند الإقفال": "The holder cannot pay himself from his float. Record it as an advance on him when closing",
    "السطر غير موجود": "Line not found",
    "اختر ماذا يحدث للمتبقي: يُرجع، يُنقل لعهدة جديدة، أو سلفة على راتبه": "Choose what happens to the remainder: returned, carried to a new float, or an advance on his salary",
    "صرف أكثر من العهدة: اختر هل يُدفع له الفرق نقداً أو يُضاف لحسابه في الرواتب": "He spent more than the float: choose whether the difference is paid to him in cash or credited in payroll",
    "القروض للمهندس أو المدير فقط": "Only the engineer or a manager can record loans",
    "القسط أكبر من مبلغ القرض": "The installment is larger than the loan",
    "الكمية كلها مسجّلة": "All the quantity is already reported",
    "المهمة غير موجودة": "Task not found",
    "بعض العمال لم يكونوا على هذا المشروع في ذلك اليوم": "Some workers were not on this project that day",
    "تاريخ البدء بعد نهاية أول تعيين للعامل": "The start date is after the end of the worker's first assignment",
    "تسجيل الصرف للمدير فقط": "Only a manager can record payments",
    "تسجيل صرف الرواتب للمدير فقط": "Only a manager can record salary payments",
    "تعديل الراتب للمدير فقط": "Only a manager can change pay terms",
    "تم اتخاذ قرار في هذا الإنجاز مسبقاً": "This claim was already decided",
    "خُصم في شهر مقفل": "Already settled in a closed month",
    "خُصمت أقساط من هذا القرض، فلا يمكن حذفه": "Installments were already taken from this loan, so it cannot be deleted",
    "رواتب هذا الشهر مقفلة": "This month's payroll is closed",
    "رواتب هذا الشهر مقفلة، أعد فتحها أولاً": "This month's payroll is closed; reopen it first",
    "صُرفت الرواتب، فلا يمكن إعادة فتح هذا الشهر": "Salaries were already paid; this month can no longer be reopened",
    "كشف هذا اليوم معتمد، اطلب من المهندس إعادة فتحه": "This day is approved; ask the engineer to reopen it",
    "لا يمكن أن تكون الكمية أقل مما اعتُمد": "The quantity cannot be less than what is already approved",
    "لا يمكن أن يكون التاريخ في المستقبل": "The date cannot be in the future",
    "لا يمكن أن يكون تاريخ الصرف في المستقبل": "The payment date cannot be in the future",
    "لا يمكن اعتماد شهر لم يبدأ بعد": "A month that has not started cannot be approved",
    "لا يمكن تسجيل حضور لتاريخ في المستقبل": "Attendance cannot be recorded for a future date",
    "لا يمكن تغيير السعر بعد اعتماد إنجاز على المهمة": "The rate cannot change after a claim was approved",
    "لا يمكن حذف إنجاز معتمد": "An approved claim cannot be deleted",
    "لا يوجد عمال في هذا الشهر": "No workers in this month",
    "لا يوجد كشف لهذا اليوم": "No sheet for this day",
    "موعد الإنجاز قبل تاريخ البدء": "The due date is before the start date",
    "نهاية الفترة قبل بدايتها": "The end of the period is before its start",
    "هذا الإجراء للمهندس أو المدير فقط": "Only the engineer or a manager can do this",
    "هذا الشهر معتمد مسبقاً": "This month is already approved",
    "هذه المهمة منتهية": "This task is finished",
    "يُصرف فقط الإنجاز المعتمد غير المصروف": "Only an approved, unpaid claim can be paid",
}

PATTERNS: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"^المتبقي للصرف على هذا الإنجاز (.+) فقط$"), r"Only \1 is left to pay on this claim"),
    (re.compile(r"^المتبقي على هذه المهمة (\S+) (.+) فقط$"), r"Only \1 \2 are left on this task"),
    (re.compile(r"^العهدة (\d+) المنقول إليها فيها سطور صرف$"), r"Float \1, which the remainder was carried to, already has spending lines"),
]


def to_english(msg: str) -> str | None:
    if msg in EN:
        return EN[msg]
    for pat, rep in PATTERNS:
        if pat.match(msg):
            return pat.sub(rep, msg)
    return None


def wants_english(request: Request) -> bool:
    lang = (request.headers.get("accept-language") or "").strip().lower()
    return bool(lang) and not lang.startswith("ar")


class LocalizedRoute(APIRoute):
    """Route that translates this module's error messages to English for non-Arabic users."""

    def get_route_handler(self):  # type: ignore[override]
        handler = super().get_route_handler()

        async def localized(request: Request):
            try:
                return await handler(request)
            except HTTPException as exc:
                if isinstance(exc.detail, str) and wants_english(request):
                    en = to_english(exc.detail)
                    if en:
                        raise HTTPException(exc.status_code, en, headers=exc.headers) from exc
                raise

        return localized
