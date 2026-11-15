# Inventory V3 — web release note

**Web V3 ships only with API V3, and only after the kitchen plan (owner rules C3 and C7).** Never merge or deploy one
without the other. API branch `inv-v3`, web branch `inv-v3`; neither has a pull request.

## Before the deploy
- API V3's `INV3_P1_Reset` deletes all `inv` data and drops `inv_legacy` (D11, C8): take the production `pg_dump` first.
- The catalog becomes **195** permissions; `core/permissions/permissions.ts` already mirrors it.

## What users see
- «المخزون»: «لوحة المخزون», «المستندات» (opening balance, purchase receipt, stock issue, stock transfer, stock adjustment —
  one page for all five), «الأرصدة والحركة» (balances and the item ledger), «الأصناف» (items, variants, attributes, item
  groups, units and conversions), «العُهد» (lending), purchase orders.
- No batches, expiry or contribution kinds any more. Stock is pooled per item and warehouse, valued at the moving average.
- Every old inventory link lands on the matching V3 list (old record ids are gone with the old data).
- Kitchen-side inventory screens show «متاح بعد ربط المطبخ» until the kitchen plan; a stock issue to a kitchen is refused.

## Acceptance (W7)
WORKFLOWS §17 passed through the screens on a fresh database with every number equal at 2 dp (main 127 / 2,624.67,
receiving 18 / 372.00), plus the lending flow and every inventory page per role with zero 403/404 — see
`docs/INV3-WEB-RUN-STATE.md` §15 and PROGRESS `## INV3-W7`.
