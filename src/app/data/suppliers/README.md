# data/suppliers

Empty on purpose (M0). API clients and models for the Suppliers module's own screens (supplier
list/drawer, product catalogue link/unlink/preferred, catalogue by product) are added in **M2** —
see `docs/WEB-MODULES-PLAN.md` §4's session table.

The read-only reference reads every module needs in the meantime live in `data/reference/`, not
here — every endpoint in this repo gets its own client written and verified live against a real
screen in the session that builds that screen, never speculatively ahead of it.
