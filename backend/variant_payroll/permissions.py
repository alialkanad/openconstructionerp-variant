"""Permissions for the Variant monthly payroll module.

* ``variant_payroll.read``        - see workers, sheets and the month (viewer)
* ``variant_payroll.attendance``  - keep the daily sheet, add day labour (editor: the foreman)
* ``variant_payroll.manage``      - salaries, transfers, settings (manager: the engineer / office)
"""

from app.core.permissions import Role, permission_registry


def register_variant_payroll_permissions() -> None:
    permission_registry.register_module_permissions(
        "variant_payroll",
        {
            "variant_payroll.read": Role.VIEWER,
            "variant_payroll.attendance": Role.EDITOR,
            "variant_payroll.manage": Role.MANAGER,
        },
    )
