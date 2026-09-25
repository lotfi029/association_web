# data/inventory

Empty on purpose (M0). API clients and models for the Inventory module's own screens (products,
categories, units, warehouses, receipts, distributions, transfers, adjustments, returns, kitchen
issues/returns, stock/batches/transactions, reports, settings, contribution kinds) are added in
**M1** (master data) and the sessions after it — see `docs/WEB-MODULES-PLAN.md` §4's session
table.

The read-only reference reads every module needs in the meantime (id-to-name resolution, the
warehouse "mine" scope, entity-picker sources) live in `data/reference/`, not here — every endpoint
in this repo gets its own client written and verified live against a real screen in the session
that builds that screen, never speculatively ahead of it.
