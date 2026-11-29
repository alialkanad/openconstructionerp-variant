"""Variant monthly payroll - module manifest.

Add-on module for Variant Architecture Studio. Lives entirely in its own package
(``app/modules/variant_payroll``) and its own ``oe_vpay_*`` tables; it does not
modify any upstream module. Mounted by the core loader at ``/api/v1/variant-payroll``.
"""

from app.core.module_loader import ModuleManifest

manifest = ModuleManifest(
    name="oe_variant_payroll",
    version="0.1.0",
    display_name="Variant Monthly Payroll",
    description=(
        "Monthly-salary and day-labour payroll for site workers: worker profiles "
        "(fixed monthly, monthly with attendance, daily labour), project transfers, "
        "daily attendance sheets kept by the site foreman with an evening reminder, "
        "and engineer approval."
    ),
    author="Variant Architecture Studio",
    category="community",
    depends=["oe_projects", "oe_users", "oe_contacts"],
    optional_depends=["oe_notifications", "oe_finance", "oe_boq"],
    auto_install=True,
    enabled=True,
)
