# association_web — working rules

Angular 22 web client for the Association HR/Identity/Inventory/Suppliers/Beneficiaries/Kitchen
API. Arabic-only, RTL. See `README.md` for dev setup, `docs/COMPLETION-PLAN.md` for the current
build plan (single source of truth for M0.1 → M8), and `PROGRESS.md` for the session log.

## Test data

- **UTF-8 only, never typed inline in a Windows shell.** Arabic JSON payloads sent to the API
  during live verification (creates, updates, PUT repairs) must come from a file
  (`curl --data-binary @file.json` with `Content-Type: application/json; charset=utf-8`) or from a
  script (Node/`fetch`, which serializes strings as UTF-8 by default) — never typed directly as a
  shell argument. A Windows shell's default (non-UTF-8) codepage silently mangles Arabic characters
  into literal `?` before the process ever sees them, which is how `SPLIT-WH`, `KPROOF-WH1` and
  several `EMP_00xx` rows in the shared dev database ended up with corrupted `????` names (see
  `docs/B1-M0-IMPLEMENTATION-REVIEW.md` R8). A corrupted row is repaired with a `PUT` sending
  correct UTF-8 — never deleted (see BR-007 below).
- **`KPROOF-` prefix for anything created for a live proof.** Codes/numbers for warehouses,
  kitchens, products, etc. created purely to exercise a screen live use a `KPROOF-` prefix (or an
  established series like `KFIX1-*`) so they're identifiable and filterable later; the shared dev
  database already has a lot of this data from past sessions — reuse it before creating more where
  the existing rows already fit (see `docs/COMPLETION-PLAN.md` §6 and its "KPROOF data chain"
  correction, W4).
- **BR-007: never delete data**, dev database included. Deactivate, correct with `PUT`, or leave
  as-is; never `DELETE`.

## Boundaries

`ng lint` enforces `core`/`ui`/`util`/`layout`/`data`/`feature` via `eslint-plugin-boundaries` — see
`README.md`'s Linting section. New per-module API clients (Inventory/Suppliers/Beneficiaries/
Kitchen) live in `src/app/data/<module>/`, not `features/<module>/services/` (the existing HR
pattern) — a deliberate split per `docs/COMPLETION-PLAN.md` §5.1.
