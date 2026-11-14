# INV3-W6 e2e port — the V3 cheat-sheet

Context: Inventory V3 replaced INV2 on API branch `inv-v3` (running at http://localhost:5280, web dev server at
http://localhost:4200, both already up). Every INV2 inventory route below is GONE (404); the web has no INV2 inventory
screens any more. Old web URLs redirect to V3 lists (`src/app/core/router/legacy-map.ts`), never to a record.

## Removed API routes → V3
| INV2 | V3 |
|---|---|
| `POST /api/inventory/products` `{sku,nameAr,categoryId,unitOfMeasureId,isBatchTracked,shelfLifeDays,description}` | `POST /api/inventory/items` `{code:null,nameAr,itemGroupId,stockUomId,isTemplate:false,attributeIds:null,description:null}` → `{id}` (code auto `ITM-…`) |
| `GET /api/inventory/products?…` | `GET /api/inventory/items?search=&kind=Stock&includeInactive=` (bare array, X-Total-Count) |
| `PUT /api/inventory/products/{id}/lendable` | `PUT /api/inventory/items/{id}/lendable` `{isLendable, defaultLoanDays}` (only before the item has stock) |
| `/api/inventory/categories` | `/api/inventory/item-groups` `{nameAr,parentId}` |
| `/api/inventory/units-of-measure` | `/api/inventory/uoms` `{nameAr,symbol,allowsFractions}` |
| `/api/inventory/contribution-kinds` | gone (no replacement) |
| `/api/inventory/batches`, expiry | gone (no batches in V3) |
| `/api/inventory/stock-entries` (Receipt/Issue/Transfer) | the five documents, below |
| `/api/inventory/stock-counts` | `/api/inventory/stock-adjustments` (SA) |
| `/api/inventory/stock`, `/transactions` | `/api/inventory/reports/stock-balance`, `/reports/stock-ledger` |
| `/api/inventory/kitchen-requests`, `/kitchen-stores` | gone until the kitchen plan (WD3) — drop those steps |

## The five documents (`/api/inventory/{route}`)
routes: `opening-balances` (OB), `purchase-receipts` (PR), `stock-issues` (SI), `stock-transfers` (ST), `stock-adjustments` (SA).
Create: `POST /api/inventory/{route}` body `{ header, lines }` → `{ id, number, status }`. Submit: `POST /{route}/{id}/submit` `{}`.
Cancel: `POST /{route}/{id}/cancel` `{reason}`. Delete draft: `DELETE /{route}/{id}`. Detail: `GET /{route}/{id}` or `GET /api/inventory/documents/{id}`.
```js
const header = (h) => ({ postingDate: '<yyyy-mm-dd Cairo today>', sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null,
  supplierId: null, issueTo: null, familyId: null, beneficiaryId: null, purchaseOrderId: null, reason: null, referenceNumber: null,
  notes: 'KPROOF …', ...h });
const line = (itemId, qty, extra = {}) => ({ itemId, uomId: null, qty, rate: null, countedQty: null, returnAgainstLineId: null,
  purchaseOrderLineId: null, serialNumbers: null, autoNumber: false, unitIds: null, notes: null, ...extra });
```
- OB: `header({ targetWarehouseId })`, lines need `rate`.
- PR: `header({ targetWarehouseId, receiptKind: 'Donation'|'Purchase', supplierId })`, lines need `rate` (> 0 for Donation). A lending item needs `serialNumbers: [...]` or `autoNumber: true`.
- SI: `header({ sourceWarehouseId, issueTo: 'Family', familyId, beneficiaryId? })` or `issueTo: 'Internal', reason`.
- ST: `header({ sourceWarehouseId, targetWarehouseId })`.
- SA: `header({ targetWarehouseId, reason })`, lines `line(itemId, 0, { countedQty })`.
Returns: `POST /{route}/{id}/return` → draft; `PUT /{route}/{retId}/lines {lines:[line(item, q, {returnAgainstLineId})]}` then submit.
A family's org-wide issues: `GET /api/inventory/families/{familyId}/issues?page=0&pageSize=50`.

## Web UI
- Documents list: `/inventory/documents` (tabs `all ob pr si st sa`); a document: `/inventory/documents/:id`; new: `/inventory/documents/new?type=PurchaseReceipt&receiptKind=Donation&supplierId=…&warehouseId=…` (other prefills: `type=StockIssue&issueTo=Family&familyId=`, `purchaseOrderId=`).
- Items: `/inventory/items` (tabs items/attributes/groups/uoms), `/inventory/items/:id`.
- Balances/ledger: `/inventory/stock?tab=balance|ledger`. Reports hub: `/reports?m=inventory&r=stock-balance|stock-ledger|low-stock|issues-by-family|receipts-by-supplier` (+ lending reports).
- Family distributions tab: `/beneficiaries/<familyId>/distributions` (rows testid `ben-issue-rows`).
- Kitchen-side inventory screens show «متاح بعد ربط المطبخ» (WD3).
- Labels on the document page: statuses «مسودة / معتمد / في الطريق / ملغى».

## Fixture
`node e2e/cloud/inv3-seed.mjs` (idempotent) prints JSON last line: `{ items: {rice, oil, sugar, wheelchair}, variants, uoms, groups,
warehouses: {main, branch, receiving}, suppliers: {donor, vendor}, families: [id, id] }` (keys of `inv3-seed.json`). Main is kept
by `kproof.storekeeper@local`. The API's lending world: `tools/proofs/lending/lrlib.mjs` `world()` in association_api (V3).

## Rules
- KPROOF data only; never delete data (BR-007); Arabic payloads from node strings (never inline in shell).
- Mark every changed step `// INV3-W:`; never weaken a check silently — drop a step only when its feature is gone in V3 (say so in a comment).
- Run a script with: `cd /home/user/association_web && . ~/.inv2-env && export PGPASSWORD=postgres AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium && node e2e/cloud/<x>.mjs`.
  psql: `psql -h localhost -p 5544 -U postgres -d ams_modular` (tables: `inv."Items"`, `inv."StockDocuments"`, `inv."StockDocumentItems"`, `inv."StockBalances"` (ItemId, WarehouseId, ActualQty), `inv."StockLedgerEntries"` (VoucherType 1 OB,2 PR,3 SI,4 ST,5 SA,6 LendingOut,7 LendingReturn,8 Retirement,9 Found), `inv."LendableUnits"` (ItemId)).
- Login is rate-limited (10/min) and `login.mjs` already waits on 429 — expect slow runs; other agents run scripts too.
- Do NOT edit `src/` (report needed app changes instead), do NOT commit or push.
