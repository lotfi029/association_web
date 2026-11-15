# INV3-W: web V3 run state

**Branch:** web `inv-v3` (from `claude/festive-mayer-tn3amq` @ `6c2ac9e`). One commit per phase, pushed after each. No PR
and no merge.

**API it is built against:** association_api `inv-v3` @ `551ff9e` (INV3-P7). That is also what
`src/app/data/inventory/inv3-baseline.ts` records.

**Release gates:**
- **C7:** web V3 ships only together with API V3.
- **C3:** both ship only after the kitchen plan.

**Plan:** the INV3-W web V3 plan, approved with corrections WC1–WC12. The review that motivated them,
`docs/INV3-WEB-PLAN-REVIEW.md`, is not in this repo; the corrections were taken from the owner's run prompt.

| Phase | State | Commit |
|---|---|---|
| W0 contract baseline | done (this doc) | see PROGRESS `## INV3-W0` |
| AF-2 + AF-7 (API) | done | API `a580760` |
| W1 data layer + reference store | done | see PROGRESS `## INV3-W1` |
| AF-1 + AF-5 (API) | done | API `8ef1982` |
| W2a documents: list, window, page (OB/PR/SI, submit/cancel/delete) | done | see PROGRESS `## INV3-W2a` |
| AF-8 + W2b | next | |
| W3 masters | — | |
| W4 lending | — | |
| W5 reports, dashboard, cross-module | — | |
| W6 sweep, e2e port, docs | — | |
| W7 fresh-database acceptance | — | |

## 1. API facts (WC3 / WC6 / WC9), read from the running API and its endpoint source

Rules that hold for **every** V3 endpoint the web uses (checked, not assumed):
- **`page` is 0-based on the wire.** `OptionalPaging.ToPagedListAsync`: `page * size`. The reports use
  `ReportPaging.Of`, and the lending lists use `Skip(page * size)`.
- **The total is `X-Total-Count`.** `ListResults.Ok` / `ListResults.WriteTotal` set it, or the report endpoint sets it
  itself (ledger, balance).
- **A bare-array list with no `page` returns the whole list.** Page size defaults to 20 (max 500). A report defaults to
  50 rows a page.
- **A `?format=csv` report** checks `Inventory.Reports.Export` at the endpoint, before the query runs.

| Route | Gate | Filters (query) | Paging / total | Shape |
|---|---|---|---|---|
| `GET /items` | `Products.View` | `search`, `groupId`, `kind` (`Plain`\|`Template`\|`Variant`, **one value**), `templateId`, `lendable`, `includeInactive`, `includeSubgroups` | optional, 0-based, `X-Total-Count` | `ItemSummary[]` (no balance, no unit name) |
| `GET /items/{id}` | `Products.View` | — | — | `ItemDetail` (uoms, `uomLocked`, `lendableLocked`, variant values) |
| `GET /items/{id}/uoms` | `Products.View` | — | — | `ResolvableUom[]` (`uomId`, `nameAr`, `factor`, `source` Stock/Item/Global/Reverse) |
| `GET /items/{id}/reorder-levels` | `Products.View` | — | — | `{warehouseId, minQty}[]` |
| `POST /items/{id}/variants/preview` | `Products.View` | body `valueIds` | — | `{code, nameAr, variantKey, valueIds, exists}[]` |
| `GET /item-groups` | `Categories.View` | `includeInactive` | whole list | `{id, nameAr, parentId, isActive, level, pathAr}[]` |
| `GET /item-attributes` | `ItemAttributes.View` or `Products.View` | — | whole list | attributes with their values |
| `GET /uoms` | `Units.View` or `StockEntries.View` or `StockCounts.View` | `includeInactive` | whole list | units (`allowsFractions`) |
| `GET /uom-conversions` | `Units.View` | — | whole list | `{id, fromUomId, toUomId, factor}[]` |
| `GET /uom-conversions/test` | `Units.View` or `Products.View` | `itemId`, `uomId`, `qty` | — | `{factor, source, stockQty}` |
| `GET /{opening-balances\|purchase-receipts\|stock-issues\|stock-transfers\|stock-adjustments}` | `OpeningBalances.View` / `StockEntries.View` (PR, SI, ST) / `StockCounts.View` (SA) | `status`, `warehouseId`, `from`, `to`, `search`, `supplierId`, `familyId`, `isReturn` | optional, 0-based, `X-Total-Count` | `DocumentSummary[]` |
| `GET /{type}/{id}` + `/preview` | the type's View | — | — | `DocumentDetail` (lines carry item code + name) / `DocumentPreview` (rows carry ids only) |
| `GET /documents` | any of `StockEntries.View`, `StockCounts.View`, `OpeningBalances.View` | the same + `docType` | optional, 0-based, `X-Total-Count` | `DocumentSummary[]`; a type the caller can't view is not filtered out by type permission, only by warehouse scope (see G5) |
| `GET /reports/stock-ledger` | `Reports.View` | `itemId`, `templateId`, `warehouseId`, `voucherType`, `from`, `to` | 0-based, default 50, `X-Total-Count` | `{openingQty, openingValue, totalCount, rows}` |
| `GET /reports/stock-balance` | `Reports.View` | `warehouseId`, `groupId`, `belowMinimum`, `groupBy` (item\|template\|group\|warehouse), `asOf` | same | `{asOf, groupBy, totalValue, totalCount, rows}` |
| `GET /reports/low-stock` | `Reports.View` | `warehouseId` | same | `LowStockRow[]` |
| `GET /reports/issues-by-family` | `Reports.View` | `familyId`, `from`, `to` | same | `IssuesByFamilyRow[]` |
| `GET /reports/receipts-by-supplier` | `Reports.View` | `supplierId`, `kind`, `from`, `to` | same | `ReceiptsBySupplierRow[]` |
| `GET /dashboard` | `Dashboard.View` | `warehouseId` | — | `{stockValue, kitchenStoreValue, belowMinimum, draftsByType, inTransit, donationsThisMonth, donationsThisMonthValue}` |
| `GET /lendable-units` | `Lending.View` | `productId` (= the **item** id; the name was kept), `status`, `condition`, `warehouseId`, `supplierId`, `search` | optional, 0-based, `X-Total-Count` | units, with `sourceDocumentId` / `sourceDocumentNumber` |
| `GET /items/{id}/lending/{overview\|units\|lendings\|events\|history}` | `Lending.View` | `page`, `pageSize` | 0-based, `X-Total-Count` | `LendingItemOverview` … |
| `GET /lending/reconcile` | `Stock.ViewAllWarehouses` | — | — | `{itemId, itemCode, warehouseId, balance, units}[]` (empty when D18 holds) |
| `GET /purchase-orders` | `PurchaseOrders.View` | `status`, `warehouseId`, `kind`, `kitchenId`, `supplierId`, `source` | optional, 0-based, `X-Total-Count` | `PurchaseOrderSummary[]` |
| `GET /warehouses`, `/warehouses/mine` | `Warehouses.View` / any authenticated caller | `includeInactive`, `kind`, `kitchenId` | whole list | unchanged |
| `GET /settings` | `Settings.View` | — | whole list | `Inventory.ExpiryWarningDays` is retired (not listed) |

**`allowedActions` (lower case):** `edit`, `delete`, `submit`, `dispatch` (a two-step ST), `cancel`, `amend`, `return`
(PR, SI), `receive` (an InTransit ST, read from the target side).

**`docType`:** `OpeningBalance`, `PurchaseReceipt`, `StockIssue`, `StockTransfer`, `StockAdjustment`.

**`status`:** `Draft`, `Submitted`, `InTransit`, `Cancelled`.

## 2. Concurrency contract (WC7)
> **Superseded at W2b by AF-8 (API `6660234`, `2d330c5`):** `DocumentDetail.version` (the row's `xmin`) travels back as
> `If-Match` on every document write; a stale one is 409 `Doc.Stale`; each write answers the new version as `ETag`
> (exposed through CORS). The text below is the W0 state, kept as the record.

- **No version travels from the client.** `DocumentDetail` has no version field, and no endpoint reads `If-Match`.
- **How the server serialises writes:** every document write runs `DocumentLoad.ForWriteAsync`, which takes
  `SELECT … FOR UPDATE` on the document row before reading it, and `xmin` is the row version on `StockDocuments` and
  `StockDocumentItems`. Two saves of one Draft therefore run one after the other, and **the second one wins**. A stale
  edit (a page loaded before someone else saved) is **not detected**.
- **409 responses:**
  - a lost optimistic race (`DbUpdateConcurrencyException`) or a unique clash (`23505`): 409 with title `Conflict` and no
    detail;
  - a deadlock or serialization failure: 409 `Concurrency.Conflict`, with the Arabic detail.
- **Consistency:** the same holds for every V3 write endpoint (items, groups, attributes, units, POs), so the contract is
  consistent and **not** a stop condition.
- **Effect on WC7:** the «تم تعديل المستند من مستخدم آخر — أُعيد التحميل» reload can only fire on a real 409. Detecting a
  stale edit needs **AF-8** (owner's call, below).

## 3. API rules recorded
- **WC5, item group depth:** a tree of at most **5** levels (`ItemGroup.MaxDepth = 5`, `Category.TooDeep` with the depth
  in `Args`). The API sends `level` and `pathAr`. **The CAT tree UI stays** (`util/category-tree.ts`); only its source
  moves to `/item-groups`.
- **Item code:** an empty code is generated as `ITM-00001` (`sku_number_seq`, 5 digits, `-`). A hand-typed code is kept.
- **`/lendable-units` filters:** `productId` (it takes the **item** id), `status`, `condition`, `warehouseId`,
  `supplierId`, `search`. All three the plan asked about exist; the item filter is named `productId`, not `itemId`.
- **Lending register** posts an Opening Balance internally (`RegisterLendableUnitsHandler` → `CreateDocumentHandler` +
  `SubmitDocumentHandler`). The document handlers check no permission themselves (the endpoint does), so a Storekeeper
  with `Lending.Manage` can register without `OpeningBalances.*`. **A second register for the same item and warehouse is
  refused** with `OpeningBalance.ItemHasHistory` (`DocumentPosting.cs:38`). This is AF-6.
- **SA reason:** required free text (`StockErrors.DocReasonRequired`). The prototype offers a fixed list (جرد دوري،
  تالف، مفقود، منتهي الصلاحية، خطأ إدخال، أخرى); the web offers these as choices and sends the chosen text.

## 4. API follow-ups (AF)
| AF | What | Needed by | Status |
|---|---|---|---|
| AF-1 | `GET /api/inventory/documents/{id}`: `RequireAnyPermission` over the five View permissions; warehouse scope; a missing, out-of-scope **or wrong-type** document → 404 (never 403). Proof: a `StockEntries.View`-only caller gets 404 on an SA and 200 on a PR. | W2 | **done (API `8ef1982`)** |
| AF-2 | **done (API `a580760`)** — `GET /items?ids=` (≤ 200, inactive included) for R1. **Also needed:** a way to ask for stock items only. Today `kind` takes one value, and a picker needs Plain + Variant: add `kind=Stock`, or accept a comma list. A slim lookup shape is not needed: `ItemSummary` is already slim (no balances). | W1 | **done (API `a580760`)** |
| AF-3 | The role × route gate table (§5). | W0 | **done** (gaps G1–G6 below) |
| AF-4 | `GET /api/inventory/families/{familyId}/issues`: paged plus a total, **no warehouse scope**, read-only, gated **`Inventory.StockEntries.View`**. That is INV2's `/stock-entries/by-family/{familyId}` gate, read from git (`8671425^:…/StockEntryEndpoints.cs:66-72`), and the web tab's own gate (`distributions-tab.ts:89`). | W5 | **done (API `910e33b`)** |
| AF-5 | Document-list filters. Missing today: `purchaseOrderId` and `receiptKind` (Purchase\|Donation). Present: `supplierId`, `familyId`, `isReturn`. **Also:** `DocumentSummary` carries no `reason`, so the list can't show an SA's or an internal SI's reason (the prototype's «الطرف / السبب» column); add a nullable `reason`. | W2 / W5 | **done (API `8ef1982`)** |
| AF-6 | Register twice for the same item and warehouse: post as VoucherType 10 «تسجيل» (or skip `OpeningBalance.ItemHasHistory` for register only). `VoucherTypeAr` and the web labels follow. Proof: register 2 + 1 gives 3 units, balance 3, reconcile empty. | W4 | **done (API `366e5ad`)**: the history rule is skipped for register only (§12 D-W4-1) |
| **AF-7** (new, WC9) | `Inventory.Stock.View` and `Inventory.Transactions.View` gate **nothing** in V3, but the Storekeeper holds both and **not** `Reports.View`. INV2 showed that role balances (`/stock`) and the ledger (`/transactions`). V3's only reads are `/reports/stock-balance`, `/reports/stock-ledger` and `/reports/low-stock` (`Reports.View`). **Fix:** stock-balance and low-stock take `RequireAnyPermission(Reports.View, Stock.View)`; stock-ledger takes `(Reports.View, Transactions.View)`. CSV export stays `Reports.Export`. This also covers the retirement quantity lines (G2). | W1 (badges/screens) / W4 | **done (API `a580760`)** |
| **AF-8** (owner: "add AF-8 before W2b") | WC7 stale-edit detection: `DocumentDetail.version` (the row's `xmin`), `If-Match` on every document write (header, lines, delete, submit, dispatch, receive, cancel, amend, return, load-lines, attachments), 409 **`Doc.Stale`** on a mismatch (not the plan's `Document.Stale` - it matches `Doc.NotFound`), 400 `Doc.VersionInvalid` for a malformed header, no header = no check, `ETag` back (CORS-exposed). Proofs `webaf` AF-8.1–8.3 with a positive control. | W2b | **done (API `6660234`, `2d330c5`)** |
| **AF-10** (W3, owner: "add AF-10 now") | `/reports/stock-balance?itemIds=` (≤ 200; a template's id takes in its variants), same gate. Needed by the item list's balance column and the item page's «الرصيد» — the report had no item filter (a plan stop condition). | W3 | **done (API `f78d90d`)** |
| **AF-9** (new) | `POST /purchase-orders/{id}/lines` drops `uomId`: the endpoint's `LineRequest(ProductId, Quantity, Notes)` never passes it, although `AddPurchaseOrderLineCommand` has `UomId` (`PurchaseOrderEndpoints.cs:55,98`). Add `UomId` to `LineRequest`. | W5 | **done (API `910e33b`)** |

Each AF is one API commit on `inv-v3`, with a proof in `scripts/kproof/inv3/run.mjs` and a line in the API CLAUDE.md
`## INV3`.

## 5. Role × route gate table (AF-3)
Live role claims on the dev database (`hr.AspNetRoleClaims`): **Admin 195, InventoryManager 68, Storekeeper 23**.
KitchenManager (48) and Cook (26) hold **no** `Inventory.*` claim; INV2 reached them only through the `Kitchen.Store.*`
alternatives, which V3 removed (C3).

| Screen (V3 plan) | Route it reads | Admin | InventoryManager | Storekeeper | Kitchen roles |
|---|---|---|---|---|---|
| Items list / item page | `/items`, `/items/{id}`, `/uoms`, `/item-groups`, `/item-attributes` | ✓ | ✓ | ✓ | — (WD3) |
| Items list balance and value columns | `/reports/stock-balance?groupBy=item` | ✓ | ✓ | **✗ G3** | — |
| Units and conversions tab | `/uoms`, `/uom-conversions` | ✓ | ✓ | ✓ | — |
| Documents: OB | `/opening-balances` | ✓ | ✓ | ✗ (no OB claim, same as INV2 counts) | — |
| Documents: PR / SI / ST | `/purchase-receipts`, `/stock-issues`, `/stock-transfers` | ✓ | ✓ | ✓ | — (WD3) |
| Documents: SA | `/stock-adjustments` | ✓ | ✓ | ✗ (same as INV2 counts) | — |
| Documents: «الكل» | `/documents` | ✓ | ✓ | ✓ (see G5) | — |
| Line units | `/items/{id}/uoms` | ✓ | ✓ | ✓ | — |
| Balances page | `/reports/stock-balance` | ✓ | ✓ | **✗ G1** (INV2 `/stock`, `Stock.View`) | — |
| Ledger page | `/reports/stock-ledger` | ✓ | ✓ | **✗ G1** (INV2 `/transactions`, `Transactions.View`) | — |
| Dashboard | `/dashboard`, `/reports/low-stock` | ✓ | ✓ | ✗ (no `Dashboard.View`, same as INV2) | — |
| Reports hub (5 reports) | `/reports/*` | ✓ | ✓ | ✗ (same as INV2) | — |
| Lending (dashboard, units, lendings, item page) | `/lendings*`, `/lendable-units*`, `/items/{id}/lending/*` | ✓ | ✓ | ✓ | — |
| Lending reconcile card | `/lending/reconcile` | ✓ | ✓ | ✗ (no `Stock.ViewAllWarehouses`; the card is hidden) | — |
| Retirement quantity lines | item balances in a warehouse | ✓ | ✓ | **✗ G2** | — |
| Purchase orders | `/purchase-orders*` | ✓ | ✓ | ✓ | **✗ G4** (INV2 allowed `Kitchen.Store.View`) |
| Supplier receipts tab | `/purchase-receipts?supplierId=` | ✓ | ✓ | ✓ | — |
| Family «التوزيعات» tab | AF-4 | ✓ | ✓ | ✓ | — |
| Finance «إيصال الاستلام» link | `/documents/{id}` (AF-1) | ✓ | ✓ | ✓ | — (FinanceManager lands on «المستند غير موجود أو خارج صلاحياتك», WC8) |

**Gate gaps:**
- **G1 (stop pattern WC2/WC3, resolved by AF-7):** the Storekeeper's balances and ledger.
- **G2 (AF-7):** retirement quantity lines for a `Retirement.Request` holder without `Reports.View`. The Storekeeper holds
  `Stock.View`, so AF-7 covers it.
- **G3 (web gate, no AF):** the items list shows balance and value only with `Reports.View`, or `Stock.View` after AF-7.
  Otherwise the two columns are not drawn.
- **G4 (accepted, WD3/C3):** kitchen roles lose purchase orders and the kitchen-store screens until the kitchen plan. The
  kitchen pages show the WD3 placeholder.
- **G5 (corrected in W2a):** the API already filtered `/documents` by the types the caller may view
  (`GetDocumentsHandler`), so W0's reading below was wrong. AF-1.2 proves it. The original W0 text:
  `/documents` admits any one of three View permissions and filters by warehouse scope only, not by
  document type. A Storekeeper (no OB/SA view) can see OB and SA **summaries** in «الكل» but gets 403 on `/{type}/{id}`.
  AF-1's type-agnostic detail answers 404 there.
  - **Web:** «الكل» passes no `docType` but hides rows whose type the caller can't view, so a row never opens to a 404.
  - **Better:** filter by type permission in the API, folded into AF-1. Recommended.
- **G6 (info):** `/uoms` doesn't admit `OpeningBalances.View`. The seeded roles that hold OB also hold `Units.View`, so no
  role is affected today.

## 5b. Seed fixture (WC11)
`e2e/cloud/inv3-seed.mjs` + `inv3-seed.json` (UTF-8 file). It is idempotent: runs 2 and 3 produce byte-identical output,
and the run is proved in PROGRESS `## INV3-W0`. It creates:
- **Items:** the rice template (size × brand) with 4 variants; oil with a carton of 12; sugar with a sack of 50; the
  wheelchair (a lending item, 90 days).
- **Warehouses:** `KPROOF-INV3-MAIN` (kept by the Storekeeper), `-BR`, and `-RCV` (RequireReceiving).
- **Suppliers:** a donor and a vendor.
- **Families:** 2.

## 6. Prototype vs API (contradictions and gaps)
1. **SI «صرف إلى مطبخ».** The prototype has it live; the API refuses it (`Issue.KitchenNotAvailable`, INV3 plan §2).
   This is a deferral (WD3), not a contradiction: the option is shown disabled with the API's text.
2. **The effect panel.** The prototype recomputes it on every keystroke; the API previews **saved** documents only
   (`GET /{id}/preview`). The web previews after a save (WC7).
3. **Balances «بوحدة أكبر».** The prototype shows the balance in a larger unit. `StockBalanceRow` has only the
   stock-unit quantity. The web derives it from `/items/{id}/uoms`, one read per visible item, or leaves the column out.
   **Recommended:** leave it out of W5 and note it.
4. **The dashboard's donations per donor.** The prototype lists them; the API dashboard has a total only. The web reads
   `/reports/receipts-by-supplier?kind=Donation` (`Reports.View`) for the list.
5. **The list's party or reason column.** The prototype shows an SA's reason; `DocumentSummary` has no reason (AF-5).
6. **The items list's balance and value per item.** The prototype shows them; `ItemSummary` has none. They come from
   `stock-balance?groupBy=item` (G3).
7. **The SA reason list.** The prototype has a fixed list; the API takes free text (§3). This is compatible.

## 7. Decisions and deviations taken in W0
- **D-W0-1. The removed-route check is a gate script, not a spec:** `scripts/inv3-route-gate.mjs` +
  `scripts/inv3-route-offenders.txt`, run in CI after the resource gate.
  - It fails on a new caller of a removed route, and also on a stale list entry, so the list only shrinks.
  - **Why not a spec:** a vitest spec has no file-system walk in this setup.
  - Positive controls: a new `/batches` caller fails, a `/stock-issues` (V3) literal passes, and a stale entry fails.
  - Starting list: **48 files**.
- **D-W0-2. The batches tab came out in W0, not W5.**
  - **Why:** the typed catalog no longer has `Inventory.Batches.View`, and `ia.ts`'s `tab()` takes a `Permission`, so the
    tab could not stay.
  - The `/inventory/batches` redirect now lands on the balances tab; the fixture was hand-edited, following BS-W1's
    precedent.
  - The `features/inventory/batches/*` files stay until W6. Nothing loads them now.
- **D-W0-3. `ReferenceStore.loadBatches` returns at once (`INV3_NO_BATCHES`).** V3 has no batch read; W1 deletes the batch
  cache.
- **D-W0-4. `permissions.ts` mirrors the live catalog (195).** The diff against `GET /api/permissions/catalog` came back
  empty both ways. The permission-entity labels went from 55 to 58: + Adjustments, ItemAttributes, OpeningBalances and
  Receipts, − Batches.

## 8. W1 decisions and deviations
- **D-W1-1. The INV2 services are deleted together with their screens, not in W1.** Every phase must stay green, and
  the INV2 screens still import them. Their routes are on the route gate's list (43 files left), which only shrinks.
  - **W2:** the stock-entry and stock-count services.
  - **W3:** the product, category, unit and contribution-kind services.
  - **W5:** stock, transactions, kitchen-requests, kitchen-stores and the INV2 report rows.
- **D-W1-2. `ReferenceStore` items:**
  - `products()`, `activeProducts()`, `resolveProducts()` and `invalidateProducts()` became `items()`, `activeItems()`,
    `resolveItems()` and `invalidateItems()`, renamed in 38 files.
  - `activeItems()` leaves out templates (D4).
  - `ReferenceItem` keeps two deprecated aliases until the INV2 screens go: `unitOfMeasureId` (= `stockUomId`) and
    `isBatchTracked` (always undefined).
  - The item groups map onto the CAT tree shape (`toCategory`).
  - The batch cache, `batchLabel` and `batchesOf` are gone.
- **D-W1-3. AF-2 `?ids=` is used for a miss.** An item created after the whole list loaded resolves through `itemsMissBatch`.
  The whole list already holds inactive items and templates.
- **D-W1-4. WD3 applied early:**
  - the kitchen-store page is the «متاح بعد ربط المطبخ» placeholder, and `store-section` is deleted;
  - the release drawer's store split is off;
  - `StoreSide` moved to `kitchen-store/store-side.ts`.
- **D-W1-5. Badges:** `dDoc`, `trDoc` and `dSa` replace `dEnt`, `trEnt` and `dCnt`; `pendKrr` and `openReq` are gone;
  `openPo` is `PurchaseOrders.View` only. Home, the dashboard and the IA tabs use the new keys. Their links still point
  at the INV2 lists until W2 moves the pages.
- **D-W1-6. The dashboard model:** the V3 shape is `InventoryDashboardV3` in `stock-report.model.ts`. The page switches
  to it in W5.

## 9. W2a decisions and deviations
- **D-W2a-1. The create window never saves** (the FW pattern-B rule in the web CLAUDE.md), where the plan said "creates a
  Draft". The window opens `/inventory/documents/new?type=…` with its choices; the page's first «حفظ» creates the Draft and
  moves to `/inventory/documents/<id>`.
- **D-W2a-2. One `DocumentPage` for all five types,** loaded by id through AF-1. The type comes from the document, never
  the URL. Every type can be created, saved, submitted, cancelled and deleted already in W2a; W2b adds receive,
  load-lines, return quantities, amend checks, attachments, prefills, lending serials and the unit picker.
- **D-W2a-3. Fields the page doesn't edit yet ride along on save** (`purchaseOrderLineId`, `returnAgainstLineId`,
  serials, `unitIds`), so a W2a save never drops them.
- **D-W2a-4. A lending item on an OB/PR line is sent with `autoNumber: true`** until W2b adds the serials field. SI and SA
  pickers leave lending items out.
- **D-W2a-5. WC7 save model:** «حفظ», plus a 900 ms debounced save after focus leaves the lines (never per keystroke).
  The preview reloads after each save. A 409 titled `Conflict`, `Concurrency.Conflict` or `Doc.Stale` (AF-8, next)
  reloads the page with «تم تعديل المستند من مستخدم آخر — أُعيد التحميل».
- **D-W2a-6. Removed pages:** `stockentries`, `counts` and `kreqs` became one `docs` page (IA 34 → 32 pages).
  - The legacy rules land every INV2 document URL on a documents tab.
  - Seven fixture rows were hand-edited, the INV2/BS precedent: Kitchen.Store.View is dropped (C3), and adjustments
    become StockCounts.View only.
  - The INV2 entry and count detail URLs redirect to the list (WD4).
- **D-W2a-7. INV2 feature folders deleted:** `stock-entries/*`, `stock-counts/*` and `kitchen-requests/*`. Their data
  services stay until their last consumer goes (supplier drawer, family tab, PO drawer: W5).

## 10. W2b decisions and deviations
- **D-W2b-1. Every document write sends `If-Match` (AF-8)** and chains on the `ETag` it gets back:
  - the header save's ETag is the lines' version;
  - a missing ETag falls back to a fresh read.

  A 409 `Doc.Stale` takes W2a's reload path, «تم تعديل المستند من مستخدم آخر — أُعيد التحميل».
- **D-W2b-2. `/documents/new` and `/documents/:id` are two route configs,** so saving a new document destroys the page
  and builds a new one. Work that must follow the first save (SA «تحميل البنود» on a new draft) creates, loads the lines
  and only then navigates. **Found live:** the first cut loaded the lines on the destroyed page, and the new page showed
  the document from before the load.
- **D-W2b-3. ST receive** opens a dialog with one received quantity per line (in the line's unit, the API's own), defaulting
  to the dispatched quantity. A short line needs a reason, which the dialog checks first and the API checks again
  (`TransferShortfallReasonRequired`).
- **D-W2b-4. SA «تحميل البنود»** offers three choices: everything with stock in the warehouse, one group, or picked items.
  Lending items are never offered (D18). Users without `Adjustments.Approve` see a hint that above the threshold someone
  holding «اعتماد التسويات» submits; the API's 403 text is shown if they try.
- **D-W2b-5. Lending lines:**
  - **OB / PR** defaults to «ترقيم تلقائي للقطع». Unticking it shows a serials box, one per line. The line flags a count
    that differs from the stock quantity, or a duplicate, before saving.
  - **ST** picks units in a dialog: `/lendable-units?productId&warehouseId&status=Available`, page size 200, the lending
    cap. The quantity is the count and isn't typed. The button shows only with `Lending.View`; otherwise the line shows
    the count read-only.
- **D-W2b-6. Attachments:**
  - upload and remove while Draft, with the type's attach gate (OB / SA: Create; PR / SI / ST: `StockEntries.Attach`);
  - kinds «إثبات استلام» / «صورة» / «مستند آخر», defaulting to «إثبات استلام» for an SI to a family;
  - download through `downloadFile`, with refusals parsed by `withParsedBlobError`.
- **D-W2b-7. Prefills:**
  - `?purchaseOrderId=` on a PR reads the PO and fills the vendor, the warehouse and one line per order line still to
    receive, in the PO line's unit with `purchaseOrderLineId`;
  - `?warehouseId=` lands on the type's own warehouse field (SI / ST source, else target);
  - `familyId` and `supplierId` are W2a's.
- **D-W2b-8. The PO drawer moved to V3 here, not in W5:** its «استلام في المخزن» is the prefill's caller.
  - «استلام» opens `/inventory/documents/new?type=PurchaseReceipt&purchaseOrderId=`.
  - The draft receipts after `PurchaseOrder.HasDraftReceipts` come from one `/purchase-receipts?purchaseOrderId=&status=Draft`
    read, not 20 detail reads.
  - Both gates lost the `Kitchen.Store.*` alternative (WD3).
  - The rest of the PO screens (line units, AF-9) stay W5.
- **D-W2b-9. Deleted:** `stock-counts-api.service.ts` and `models/stock-count.model.ts` (no importer left). Route gate
  37 → 35. `stock-entries-api` stays for its two W5 consumers (family tab, supplier drawer).
- **D-W2b-10. Not built, recorded:** a line's "already returned / still returnable" figure on a return draft. The API
  sends no source quantity on `DocumentLine`, and refuses an over-return with its own text.

## 11. W3 decisions and deviations
- **D-W3-1. AF-10 added before W3** (owner's choice when asked): the stock-balance report had no item filter, so neither the
  list's balance column nor the item page's per-warehouse balance could be read. One API commit (`f78d90d`), proof AF-10.1.
- **D-W3-2. IA:**
  - The `products` page is `items` (`/inventory/items`), with the tabs `items`, `attributes`, `groups` and `uoms`. The
    header scope is `null` because the masters are org-wide.
  - `tabAliases` carries the INV2 tab ids (products, categories, units, categories-units).
  - The settings tab «أنواع المساهمات» is gone (no V3 route). Its alias lands on «إعدادات المخزون».
- **D-W3-3. A template row narrows the list to its variants** (`?template=`, a chip with «✕ عرض كل الأصناف"), instead of
  expanding inline inside the paged table. Variants are server-paged like every row; inline expansion would need a second,
  unpaged read per template.
- **D-W3-4. «الكل» lists every kind, variants included.** The API has no "plain + templates" filter: `kind` takes Plain,
  Template, Variant or Stock.
- **D-W3-5. The balance columns** come from one AF-10 read per page:
  - for a list of variants, `groupBy=item`; for any other list, `groupBy=template` (a template row sums its variants);
  - the columns are shown only with `Reports.View` or `Stock.View`.

  No seeded role holds `Products.View` without `Stock.View`, so the hidden-column case was **not** proved live; it is
  covered by the gate code (`canSeeBalance`).
- **D-W3-6. The item page** is `/inventory/items/:id` (`idMatcher`, guard `Products.View`). `/inventory/items/new` redirects
  to `?new=1`. Its sections, picked through `ams-segmented`, are:
  - «البيانات»;
  - «الوحدات» (none for a template);
  - «حد الطلب» (org-wide: every active main warehouse, no scope - the API checks none);
  - «الرصيد»;
  - «العُهدة» (a placeholder linking to the lending page; W4 fills it).
- **D-W3-7. «الأقسام» shows its depth limit in the UI only:** at level 5 the «+ قسم فرعي» button is not shown. The
  6th-level refusal was proved through the API (`400 Category.TooDeep`), not through a dialog.
- **D-W3-8. The item-kind and unit-source labels** live in `items/item-rules.ts` (web-only; no API CSV carries them),
  not in `util/enum-labels.ts`. W6 may move them there.
- **D-W3-9. The unit form** (`items/uoms/uom-create-dialog.ts`) is the old unit dialog moved, now also used to edit a unit
  (`unit` input). A unit save also calls `invalidateItems()`.
- **D-W3-10. Settings:**
  - `Inventory.ExpiryWarningDays` is removed (key, editor, text, spec);
  - the API bounds are checked client-side and shown in the descriptions: threshold and limit ≤ 1,000,000,000, interval
    a whole number of minutes from 0 to 10080.
- **D-W3-11. Deleted:**
  - the old screen folders `products`, `categories`, `units` and `contribution-kinds`;
  - their four data services;
  - `e2e/cloud/cat.mjs` and `uom.mjs`.

  The route gate dropped from 35 to 26.
  - `fw.mjs`'s inventory part now drives the item, unit, group and V3 document windows. Its INV2 stock-entry and count
    steps were W2 leftovers.
  - The generic legacy test exempts `/inventory/products` from "keeps `?open=`", by name (WD4).

## 12. W4 decisions and deviations

- **D-W4-1 (AF-6):** register stays an OB; the OB history rule is skipped for register only
  (`SubmitDocumentHandler.AllowOpeningOverHistory`, set by the register handler alone). Not a VoucherType 10: that would
  split the posting, the reversal and the labels from the document type, for no gain. No label to add on the web.
- **D-W4-2:** the register dialog drops «الدفعة»; it offers lending items only (active, not a template), and gains
  «قيمة الوحدة» (the OB rate, optional). Its own checks (`lending/lending-rules.ts`) run before any request.
- **D-W4-3:** retirement quantity lines read the warehouse's item balances (`/reports/stock-balance?groupBy=item`, paged
  through). The section is shown only with `Reports.View` or `Stock.View` (AF-7), so a `Retirement.Request` holder
  without either never makes a 403 — they can still retire lending units.
- **D-W4-4:** «العُهدة» on the item page (`item-lending`) is shown for a lending item with `Lending.View`. Its four lists
  share one pager (`lPage`/`lPageSize`, reset when the sub-tab changes) since only one shows at a time. A row opens the
  unit or the loan on «الإعارة والتكهين» (the existing drawers), never a new screen.
- **D-W4-5:** the item page's section follows `?section=` (`replaceUrl`), so a link opens «العُهدة» directly. That is how
  the old «سجل إعارات الصنف» report redirects: `legacy-map.ts` gained a `?name` `to` segment, filled from the incoming
  query (`/reports?r=product-lending-history&f.productId=X` → `/inventory/items/X?section=lending`; without an item →
  `/inventory/items`). An old report link from before INV3 names a deleted product id and lands on «الصنف غير موجود»
  (WD4: old record links can't survive).
- **D-W4-6:** the reconcile card (D18) is on the lending dashboard, for `Stock.ViewAllWarehouses` only (InventoryManager,
  Admin). Item names come from the reference store, the code from the row.
- **D-W4-7 (deviation):** the API's lending fixture library (`tools/proofs/lending/lrlib.mjs`), which the web's lending
  e2e imports, was still INV2-shaped (products, stock entries, `inv."Stock"`). Ported to V3 in this phase (an API commit:
  items, a Donation PR, `inv."StockBalances"`, the D18 check by item and warehouse) with its function names kept, so
  `lrw`/`lrw3`/`lrw4`/`lrz`/`lrfix` run unchanged except their INV2-only steps. The API's own INV2 lending proofs
  (`tools/proofs/lending/l2` … `fix3`) are not ported - `scripts/kproof/inv3/lending.mjs` replaced them at P4.
- **Not done here:** the lending reports (utilisation, by donor) are unchanged by V3 and were not re-verified by shape
  beyond the lending e2e; the unit list's «المستند المصدر» column (only the detail shows it).

## 13. W5 decisions and deviations

- **D-W5-1 (AF-4):** `GET /api/inventory/families/{id}/issues` (`StockEntries.View`, org-wide, the INV2 by-family read
  ported): submitted and cancelled issues to the family plus their returns, newest first, with warehouse, lines, quantity
  and value from the ledger. The family «التوزيعات» tab shows the newest 50 with the total and a link to «المصروف للأسر»;
  a row opens its document only when its warehouse is in the caller's scope (the history is org-wide, the page is not).
- **D-W5-2 (AF-9):** the PO line endpoint now passes `uomId`. The drawer offers the item's resolvable units (stock, item,
  global, reverse) and shows each line's unit with «× factor».
- **D-W5-3:** the reports hub's inventory list is exactly the five V3 reports plus the four lending reports. The V3 ones
  download the **server's** CSV (`?format=csv`, `Reports.Export`); the lending ones keep the client CSV loop. Metric tiles
  come only from the API's totals (`ReportPage.meta`: the ledger's opening line, the balance's total value).
- **D-W5-4:** «الأرصدة والحركة» has two tabs, `balance` and `ledger`, each the same registry report embedded
  (`fixedKey`, `ams-report-shell [embedded]` hides the hub breadcrumb). Gates follow AF-7 (`alsoAllowed`): balance
  `Reports.View` or `Stock.View`, ledger `Reports.View` or `Transactions.View`. The old tab ids (`stock`, `transactions`,
  `batches`) are aliases; the legacy-route spec records these three pages plus purchase orders as deliberately re-gated
  (`INV3_REGATED`).
- **D-W5-5 (WD6):** every INV2 inventory report key redirects to its nearest V3 report (`OLD_INVENTORY_REPORTS` in
  `legacy-map.ts`: adjustments/transfers land on the ledger pre-filtered by voucher type; `supplier-catalogue` lands on the
  suppliers' catalogue tab), both from `/reports?r=` and the older `/inventory/reports/:key`.
- **D-W5-6:** the dashboard is the V3 shape: stock value, kitchen-store value, below minimum, donations this month (count +
  value) and transfers in transit; «تحت الحد الأدنى» lists the first 5 rows of `/reports/low-stock`; «بانتظار الإجراء»
  reads the API's `draftsByType` (not the nav badges) plus in-transit transfers.
- **D-W5-7 (WD3, G4):** purchase orders are Inventory-only. The Inventory purchase-orders tab is gated
  `PurchaseOrders.View` alone; its «أمر شراء يدوي» offers operable main warehouses; the Kitchen side
  (`/kitchen/store?tab=purchase-orders`) shows «متاح بعد ربط المطبخ» and calls nothing. The kitchen-store overview read is
  gone with its model.
- **D-W5-8:** the supplier drawer's «الاستلامات» reads `/purchase-receipts?supplierId=` (same `StockEntries.View` gate as
  INV2 - no widening, so no stop); «كل الوارد» opens the documents list filtered by `?supplierId=` (a removable chip; the
  list also takes `?familyId=`).
- **D-W5-9:** the Finance «إيصال الاستلام» links to `/inventory/documents/:sourceReceiptId` for a `StockEntries.View`
  reader; a pre-V3 id lands on «المستند غير موجود أو خارج صلاحياتك» (WC8).
- **Found while proving:** the PO drawer's item search could answer «لا نتائج» when typed before the item list had loaded
  (the reference cache loads on first read); the drawer now re-runs its last search when the list arrives.
- **Route gate:** 23 → **0** files calling a removed route (`scripts/inv3-route-offenders.txt` empty) - W6's target reached
  early.


## 14. W6 — sweep, e2e port, docs

- **Dead code:** the INV2 label tables (`stockTransactionType`, `stockEntryType`, `stockEntryPurpose`, `stockEntryStatus`,
  `stockSource`, `stockEntryAttachmentKind`, `countReason`, `stockCountStatus`) are gone from `util/enum-labels.ts`; its spec
  checks `voucherType` instead. The route gate stays at 0 offenders.
- **e2e:** `w1.mjs` and `w2.mjs` deleted (pure INV2). The rest were ported by three agents (notes:
  `docs/INV3-E2E-PORT.md`, marks `// INV3-W:`). The API fixture (`scripts/kproof/proofs/lib.mjs`, API `74b3b5b`) is V3:
  `v3Document` maps the INV2 entry types onto PR / SI / ST; the kitchen helpers fail loudly (WD3).

  | Script | Result | Note |
  |---|---|---|
  | d4 | 43/43 | |
  | d5 | 38/38 (16b) | was 4 failures: the family profile selectors were stale since RD2/FC |
  | d8 | 53/53 | |
  | w4 | 61/61 | kitchen-store parts dropped (WD3) |
  | w5 | 21/21 | trimmed to purchase orders (WD3) |
  | rv | 40/40 | the default page size is 20 since RD2 |
  | rvl | 18/18 | |
  | cr2 | 10/10 | |
  | fu1 | retired | retired by SPM before INV3 |
  | bsw0 | 0 failures (16b) | was 1: the register's من/إلى is one `ams-date-range` since DF-W1 |
  | bsw0b / bsw1 / famw1 / famw2 | 38 / 16 / 68 / 62, 0 failures | |
  | rd2-r3 | 19/19 | |
  | rd2-z | 28/28 (16b) | was 1: §8.1 now pinned to the RD2 commits; §8.6 updated for RVF H7 |
  | drw | 6/6 | |
  | d1 | 0 failures (16b) | was 2 (+3 hidden behind an abort): the settings side-list links had no `data-tab-id` |
  | kxw4 / w3 | 11 / 30, 0 failures | kitchen issue steps dropped (WD3) |
  | uia-seed | 200 drafts | a new `KPROOF-UIA-MAIN` warehouse |
  | uiap | 60/60 (16b) | was stopping in the beneficiaries block (server paging since RD2/FAM-W1, default size 20) |
  | uia-shots / uiap-sweep / uias | written / 85 / 45, 0 failures | |
  | rvf-walk | 258 visits, 0 with problems | after the two fixes below (was 2) |
  | w12 | 810/810 | every role: zero 403, zero GUID, Arabic only (was 2 failures) |

- **Two app defects the sweeps found, fixed:**
  - the document preview printed raw error codes («Issue.ItemIsLendable», «Adjustment.CountedRequired»): the API now sends
    each problem's localized sentence (API `12e14fc`, proof `webaf` W6.1);
  - «الوحدات والتحويل» was 29px wider than a 390px screen: its rows wrap.
- **Left as found at W6, fixed afterwards (§16b):** d1's settings-page handling, d5's family profile selectors, uiap's
  beneficiaries and employees blocks, bsw0's register calendar, rd2-z §8.1.
- **Kept out of the repo:** two agent runs regenerated historical screenshots (`docs/redesign-shots`, `docs/uia-w`); they
  were restored. New screenshots from a port go to `e2e/cloud/out/` or a temp folder.

## 15. W7 — acceptance on a fresh database

- **Setup:** a new `ams_modular_fresh` (UTF8, `template0`), every context's idempotent script applied in SchemaOrder
  (`apply_migrations`, 28 `inv` tables), a second API on :5281 against it, `scripts/kproof/seed-users.mjs` and
  `tools/proofs/lending/benviewer.mjs` for the users, and a second web dev server on :4201 whose `/api` proxy points at
  :5281. Every e2e ran with `. ~/.inv2-env` plus `AMS_WEB_URL`, `AMS_API_URL`, `AMS_KPROOF_DB` = the fresh ones.
- **`e2e/cloud/inv3-z.mjs` (new):** WORKFLOWS §17 through the screens on a per-run item, each row checked at 2 dp in
  `inv."StockBalances"` and on the «الأرصدة» / «دفتر الحركة» screens; an amend of the cancelled SI; a rice variant received in
  sacks (+10 bags); then every inventory nav page per role (Admin, InventoryManager, Storekeeper, KitchenManager) with zero
  403/404/5xx on `/api/inventory`, Arabic only, no GUID. **43/43 on dev and 43/43 on the fresh database.**

  | §17 | Main: qty / value | Receiving: qty / value |
  |---|---|---|
  | OB 100 @ 20 | 100 / 2,000.00 | — |
  | PR donation 50 @ 22 | 150 / 3,100.00 | — |
  | SI family 30 | 120 / 2,480.00 | — |
  | ST two-step 20 sent, 18 received | 100 / 2,066.67 | 18 / 372.00 |
  | SA −3 | 97 / 2,004.67 | 18 / 372.00 |
  | cancel the SI | 127 / 2,624.67 | 18 / 372.00 |

- **The rest on the fresh database:** `inv3w2` 19/19, `inv3w2b` 35/35, `inv3w3` 32/32, `inv3w4` 18/18, `inv3w5` 32/32,
  `lrz` ALL PASS (the wheelchair: register, lend, hand over, change period, return to stock / maintenance / retirement,
  approval by another employee, found, reconcile).
- **Found on the fresh database (fixed):** `e2e/cloud/crlib.mjs` read `AMS_CR_DB` only, so the seed looked the keeper up in
  the dev database (`Warehouse.KeeperEmployeeNotFound`); it now falls back to `AMS_KPROOF_DB`. The API fixture's
  `storeReceipt` posted as KitchenManager, which V3 refuses (no `Kitchen.Store.*` alternative, C3); it posts as Admin
  (API `e55e0e0`). `lrz` needs `kproof.benviewer`, which only `tools/proofs/lending/benviewer.mjs` creates.
- **Not a defect:** a mid-run 401 for every kproof user came from a shell that had not sourced `~/.inv2-env`, which
  derives the kproof password. No password changed (audit log checked).
- **Screenshots:** `docs/inv3-shots/z-st-received.png`, `z-balance.png`, `z-ledger.png`, `z-storekeeper-documents.png`.

## 16b. The e2e failures W6 left as found (owner: "fix the left-as-found e2e failures too")

Four were stale scripts; two were small app gaps the stale scripts had hidden.

| Script | Cause | Fix |
|---|---|---|
| d1 | a `bset` side-list item is a link (`tabFromPath`, RD2-R3) and carried no `data-side-tab` / `data-tab-id`, so every sweep saw only its first section | **app:** `layout/hub/hub-side.ts` gives a link item both hooks (not a report item); spec `hub-side.spec.ts` |
| d1 (behind the abort) | `/beneficiaries?open=<not an id>` sent the list to `/beneficiaries/<word>`, which falls through the GUID matcher to `/home` | **app:** the list follows `?open=` only for a GUID |
| d1 (behind the abort) | a tab-less `?open=` on «الكفالات» lands on its `drawerTab` | script: `wantTab` reads `drawerTab` |
| d5 | the household page is a page with `ams-tabs` (RD2), not an inline drawer; `?open=` opens the page; the list is `/beneficiaries` | script; the InventoryManager "no «الكفالات» tab" check was a false pass (it read an empty locator) |
| bsw0 | the register's من/إلى is one `ams-date-range` (DF-W1): one calendar, two day clicks, shortcuts | script: drives the range calendar (+ a «آخر 7 أيام» check) |
| uiap | beneficiaries are paged on the server (`/api/families`, 0-based, `X-Total-Count`); 20 is the default size (RD2-R2), so choosing 20 sent nothing and hung | script (beneficiaries, employees, transactions, approvals) |
| rd2-z §8.1 | "no diff vs master" broke on an INV2-S8 spec fixture rename | script: pinned to the RD2 commits `8da2653..52ad4cd`, plus the branch vs its master base with specs excluded |

`uia-seed.mjs` now reads and creates its households through `/api/families`: the FC body (family + head), the first
active governorate, and the social status on the head. `UIA_BEN_TAG` / `UIA_BEN_COUNT` let a probe run prove the body on
a fresh tag. It was proved with one `KPROOF-UIA-PROBE` household (BEN_1483, kept under BR-007); re-runs create nothing,
and uiap gives 60/60. CLAUDE.md's UIA-W client-paging line no longer lists beneficiaries.


**Regression after 16b** (the sweeps now visit all 14 `bset` sections): d9 1939 steps, w0 330, r2w0 66, w12 836 - 0
failures each. w0 / r2w0 first failed on a stale «catalog 200»; they now expect 195, the V3 catalog (`1cc9b95`).

**Every e2e script off `/api/beneficiaries`** (`2ba60d7`, `7237386`). `famlib.mjs` `createFamily(call, input)` sends the FC
body to `POST /api/families`: the family plus its head, the first active governorate from the picker unless the input gives
one, and the social status on the head. 15 scripts use it or the canonical paths; restructure stays at `/members/move`.

- Results: bsw0 27, bsw1 16, bsw2 22, bsw3 26, bsw4 12, cr1 32, exw1 28, fcw1 48, fcw2 57, famw1 68, famw2 62 — 0 failures each.
- famw3 is retired by SPM.
- Three fixes along the way:
  - exw1 checked the FC-era catalog of 204; it now checks the V3 catalog of 195;
  - fcw1 now waits for the new centre, since a family is created with a governorate;
  - cr1 needs `AMS_API_LOG`.
