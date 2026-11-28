# OpenConstructionERP — Variant build

Add-on modules for Variant Architecture Studio on top of the official
[OpenConstructionERP](https://github.com/datadrivenconstruction/OpenConstructionERP) (AGPL-3.0).
The upstream code is not modified: the build takes the official image of the same
version and adds the modules below.

| Module | Backend | Frontend | What it does |
|---|---|---|---|
| Monthly payroll (`oe_variant_payroll`) | `backend/variant_payroll` | `frontend/variant-payroll` | Workers (monthly fixed / monthly with attendance / day labour), project transfers, the foreman's daily attendance sheet with an evening reminder, engineer approval, month preview |

## Build

Every push to `main` builds `ghcr.io/alialkanad/openconstructionerp-variant:<version>-<run>` and `:latest`
with GitHub Actions (`.github/workflows/build.yml`, `docker/Dockerfile`).

To move to a new upstream version, change `OCE_VERSION` in the workflow.

## License

AGPL-3.0, like upstream. The source of this build is this repository.
