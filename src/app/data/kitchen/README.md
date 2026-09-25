# data/kitchen

Empty on purpose (M0). API clients and models for the Kitchen module's own screens (kitchens and
staff, meals and recipes, material requests/deliveries/stock/write-offs/returns, production orders,
meal batches, meal distributions, meal waste, production plans, reports) are added in **M6/M7/M8** —
see `docs/WEB-MODULES-PLAN.md` §4's session table.

The read-only reference reads every module needs in the meantime (the Kitchen-scoped lookups,
`kitchens/mine`) live in `data/reference/`, not here — every endpoint in this repo gets its own
client written and verified live against a real screen in the session that builds that screen,
never speculatively ahead of it.
