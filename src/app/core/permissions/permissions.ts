/**
 * The 207 permission strings the API checks (KD-3: + Inventory.PurchaseOrders.FinanceApprove, + Kitchen.Purchases.Approve / Receive; SPN: − 8 Finance.Sponsorships / Programs, + 9 Beneficiaries sponsorship engine; SE-1: + 5 Finance.Programs; FIX-I5: 198 since FIX-I3's `Identity.Audit.View` — 197 after HR-REDESIGN's −16
 * and KV2's +18; the history below is how the count got there). INV3-W0 (195 then): the live `GET /api/permissions/catalog` on API `inv-v3` @ 551ff9e —
 * +3 Inventory.ItemAttributes.*, +4 Inventory.OpeningBalances.*, +1 Inventory.Adjustments.Approve, +1
 * Inventory.Receipts.OverReceive, −2 Inventory.Batches.* (obsolete, hidden). Before: INV2-S7: +6 Inventory.StockEntries.* +3 Inventory.StockCounts.*; INV2-S8: −29 old
 * document permissions (Receipts, Distributions, Returns, Transfers, Adjustments, KitchenIssues, KitchenReturns) — API S6; LR: +4 Inventory.Lending.* / Inventory.Retirement.*; 184 + Finance rev. 2's 16 in R2W0 + Kitchen.Extras' 4 in KXW-0; BS-W1: −5
 * Inventory.Needs.* −1 Inventory.Distributions.OverrideEntitlement +2 Beneficiaries.Attachments.* +1 Beneficiaries.Delete;
 * FAM-W1: +2 Beneficiaries.Restructure / Members.Health; FC W4: +1 Beneficiaries.Export) (38 HR/Identity/Settings + 115 Inventory/Suppliers/
 * Beneficiaries/Kitchen, added in M0; W0 of the web chain added the 8 Inventory/Kitchen ones the API grew since
 * (`Inventory.PurchaseOrders.*`, `Kitchen.Store.*`, `Kitchen.Seasons.*`, `Kitchen.Costing.*`) and the 23
 * `FinancePermissions` — `GET /api/permissions/catalog` = 204 on the API target since FC A4), mirrored symbol-for-symbol from the backend's own
 * `*Permissions` classes — read verbatim, never retyped from memory:
 * - `HrPermissions`/`IdentityPermissions`/`SettingsPermissions`: `Hr.Contracts` (G3 entry).
 * - `InventoryPermissions`: `Inventory.Contracts/InventoryPermissions.cs` (47 constants since INV3).
 * - `SuppliersPermissions`: `Suppliers.Contracts/Suppliers/SuppliersPermissions.cs` (8 constants,
 *   still declared with the `Inventory.` string prefix — split-sup-ben moved which C# class owns
 *   the constant, never the shipped string itself).
 * - `BeneficiariesPermissions`: `Beneficiaries.Contracts/Beneficiaries/BeneficiariesPermissions.cs`
 *   (9 constants since FAM, same `Inventory.`-prefixed carry-over).
 * - `KitchenPermissions`: `Kitchen.Contracts/KitchenPermissions.cs` (71 constants since KV2; KW0 added the 18).
 * `Settings.View`/`Settings.Update` are reused as-is by Inventory's and Beneficiaries' own
 * `BorrowedSettingsPermissions` (contribution kinds, social statuses, case types) — the API's own
 * "on loan" pattern for a small lookup with no dedicated permission group. They are not
 * re-declared here a second time: `SettingsPermissions.View`/`.Update` already cover them, so the
 * mirror stays at exactly 184 rather than 186.
 *
 * Two things worth writing where the next reader finds them:
 *
 * 1. This is UI convenience, not a security boundary. Every route is enforced server-side
 *    (`RequirePermission` on every endpoint) — a user who edits this file, or forges a token
 *    claim, gains nothing; the API checks its own copy of these strings independently.
 * 2. Permission changes take up to 15 minutes to reach a live token. Role and permission-override
 *    changes do not bump the employee's security stamp, so a currently-issued access token keeps
 *    its old permission set until it naturally expires (open question 1 in the backend's
 *    PROGRESS.md — not something this client can work around).
 */

export const HrPermissions = {
  Employees: {
    View: 'HR.Employees.View',
    Create: 'HR.Employees.Create',
    Update: 'HR.Employees.Update',
    UpdateIdentity: 'HR.Employees.UpdateIdentity',
    ChangeStatus: 'HR.Employees.ChangeStatus',
    GrantAccess: 'HR.Employees.GrantAccess',
    RevokeAccess: 'HR.Employees.RevokeAccess',
    ResetPassword: 'HR.Employees.ResetPassword',
    Unlock: 'HR.Employees.Unlock',
    AssignRoles: 'HR.Employees.AssignRoles',
    AssignPermissions: 'HR.Employees.AssignPermissions',
  },
  Departments: {
    View: 'HR.Departments.View',
    Create: 'HR.Departments.Create',
    Update: 'HR.Departments.Update',
    AssignManager: 'HR.Departments.AssignManager',
  },

} as const;

export const IdentityPermissions = {
  Roles: {
    View: 'Identity.Roles.View',
    Create: 'Identity.Roles.Create',
    Update: 'Identity.Roles.Update',
    Delete: 'Identity.Roles.Delete',
    AssignPermissions: 'Identity.Roles.AssignPermissions',
  },
  /** FIX-I3: the read-only audit log «سجل التغييرات» (`GET /api/audit`) — Admin only. */
  Audit: {
    View: 'Identity.Audit.View',
  },
} as const;

/**
 * H1's resolution of an FR gap: job-title/contract-type admin CRUD is gated on these two bare
 * strings rather than a dedicated lookup permission — "gate under Settings.View/Settings.Update
 * rather than invent a permission string mid-phase." (HR-REDESIGN: job titles, contract types and the leave policy
 * are gone; these still gate the other settings pages.)
 */
export const SettingsPermissions = {
  View: 'Settings.View',
  Update: 'Settings.Update',
} as const;

/**
 * M0. Mirrored verbatim from `Inventory.Contracts/InventoryPermissions.cs` — 47 constants since INV3 (INV3-W0). Originally 55 constants across 16 nested groups (`INVENTORY-Functional-Requirements-v1.md` §15's original 65 minus the ones
 * split-sup-ben moved out to `SuppliersPermissions`/`BeneficiariesPermissions` below, plus
 * `Warehouses.OperateAll`, a post-review addition with no FR precedent).
 */
export const InventoryPermissions = {
  Products: {
    View: 'Inventory.Products.View',
    Create: 'Inventory.Products.Create',
    Update: 'Inventory.Products.Update',
    ChangeStatus: 'Inventory.Products.ChangeStatus',
    SetStockLevel: 'Inventory.Products.SetStockLevel',
  },
  /** INV3 (API P2): item attributes and their values (variants are built from them). */
  ItemAttributes: {
    View: 'Inventory.ItemAttributes.View',
    Create: 'Inventory.ItemAttributes.Create',
    Update: 'Inventory.ItemAttributes.Update',
  },
  /** INV3: the item groups («الأقسام», API `/item-groups`) keep the old `Categories.*` strings (D8). */
  Categories: {
    View: 'Inventory.Categories.View',
    Create: 'Inventory.Categories.Create',
    Update: 'Inventory.Categories.Update',
  },
  Units: {
    View: 'Inventory.Units.View',
    Create: 'Inventory.Units.Create',
    Update: 'Inventory.Units.Update',
  },
  Warehouses: {
    View: 'Inventory.Warehouses.View',
    Create: 'Inventory.Warehouses.Create',
    Update: 'Inventory.Warehouses.Update',
    ChangeStatus: 'Inventory.Warehouses.ChangeStatus',
    AssignKeeper: 'Inventory.Warehouses.AssignKeeper',
    /** INV-FIX-1/H2/D2 — the cross-warehouse WRITE grant, `ImpliedBy` `Stock.ViewAllWarehouses`. */
    OperateAll: 'Inventory.Warehouses.OperateAll',
  },
  /** INV3: purchase receipts (PR), stock issues (SI) and transfers (ST) keep the INV2 movement strings (D8); `Receive` is
   * the receiving step of a two-step transfer. */
  StockEntries: {
    View: 'Inventory.StockEntries.View',
    Create: 'Inventory.StockEntries.Create',
    Submit: 'Inventory.StockEntries.Submit',
    Receive: 'Inventory.StockEntries.Receive',
    Cancel: 'Inventory.StockEntries.Cancel',
    Attach: 'Inventory.StockEntries.Attach',
  },
  /** INV3: the opening balance document (OB). */
  OpeningBalances: {
    View: 'Inventory.OpeningBalances.View',
    Create: 'Inventory.OpeningBalances.Create',
    Submit: 'Inventory.OpeningBalances.Submit',
    Cancel: 'Inventory.OpeningBalances.Cancel',
  },
  /** INV3: a stock adjustment (SA) whose value is above `Inventory.AdjustmentApprovalThreshold`. */
  Adjustments: {
    Approve: 'Inventory.Adjustments.Approve',
  },
  /** INV3: receiving more than a purchase order line still expects. */
  Receipts: {
    OverReceive: 'Inventory.Receipts.OverReceive',
  },
  /** INV3: the stock adjustment document (SA) keeps the INV2 count strings (D8). */
  StockCounts: {
    View: 'Inventory.StockCounts.View',
    Create: 'Inventory.StockCounts.Create',
    Submit: 'Inventory.StockCounts.Submit',
  },
  Stock: {
    View: 'Inventory.Stock.View',
    /** The all-scope read passed to `ApplyWarehouseScope` (N2) — Inventory's analogue of HR's
     * view-all permission in `ApplyScope`. */
    ViewAllWarehouses: 'Inventory.Stock.ViewAllWarehouses',
  },
  Transactions: {
    View: 'Inventory.Transactions.View',
  },
  Reports: {
    View: 'Inventory.Reports.View',
    Export: 'Inventory.Reports.Export',
  },
  Dashboard: {
    View: 'Inventory.Dashboard.View',
  },
  /** W0 (web chain). KS-A2 purchase orders — `Inventory.Contracts/InventoryPermissions.cs` `PurchaseOrders`. */
  PurchaseOrders: {
    View: 'Inventory.PurchaseOrders.View',
    Manage: 'Inventory.PurchaseOrders.Manage',
    /** KD-3: the finance approval of a kitchen-raised PO (its «send»); dangerous, FinanceManager + Admin. */
    FinanceApprove: 'Inventory.PurchaseOrders.FinanceApprove',
  },
  /** LR (lending & retirement, API PR #40): lendable units, lendings and returns. */
  Lending: {
    View: 'Inventory.Lending.View',
    Manage: 'Inventory.Lending.Manage',
  },
  /** LR: retirement «التكهين» - Approve is never the requester (API 409 Retirement.SelfApproval). */
  Retirement: {
    Request: 'Inventory.Retirement.Request',
    Approve: 'Inventory.Retirement.Approve',
  },
} as const;

/**
 * M0. Mirrored verbatim from `Suppliers.Contracts/Suppliers/SuppliersPermissions.cs` — 8
 * constants. split-sup-ben Phase 2 moved these two nested classes out of `InventoryPermissions`
 * into their own module; the strings themselves are unchanged, still prefixed `Inventory.`.
 */
export const SuppliersPermissions = {
  Suppliers: {
    View: 'Inventory.Suppliers.View',
    Create: 'Inventory.Suppliers.Create',
    Update: 'Inventory.Suppliers.Update',
    ChangeStatus: 'Inventory.Suppliers.ChangeStatus',
  },
  SupplierProducts: {
    View: 'Inventory.SupplierProducts.View',
    Link: 'Inventory.SupplierProducts.Link',
    Unlink: 'Inventory.SupplierProducts.Unlink',
    SetPreferred: 'Inventory.SupplierProducts.SetPreferred',
  },
} as const;

/**
 * M0. Mirrored verbatim from
 * `Beneficiaries.Contracts/Beneficiaries/BeneficiariesPermissions.cs` — 10 constants (BS-W1: Needs out, attachments
 * and delete in; FAM-W1: Restructure and Members.Health in). Same
 * split-sup-ben carry-over as `SuppliersPermissions`: moved out of `InventoryPermissions` in
 * Phase 4, strings unchanged, still prefixed `Inventory.`.
 */
export const BeneficiariesPermissions = {
  Beneficiaries: {
    View: 'Inventory.Beneficiaries.View',
    Create: 'Inventory.Beneficiaries.Create',
    Update: 'Inventory.Beneficiaries.Update',
    ChangeStatus: 'Inventory.Beneficiaries.ChangeStatus',
    /** BS-A4: delete an inactive, unlinked beneficiary. Dangerous; Admin only. */
    Delete: 'Inventory.Beneficiaries.Delete',
    /** FAM-A2: change the head, move / split members, merge families (seeded with `Update`). */
    Restructure: 'Inventory.Beneficiaries.Restructure',
    /** FC A4: export a family's file (PDF / Word dossier, the filled case-study form). The blank form needs only View. */
    Export: 'Inventory.Beneficiaries.Export',
  },
  /** FAM-A2: a member's health data (status, disability, notes) and the family's «إعاقة» flag/filter — sensitive;
   * without it every health field is hidden and never sent. */
  Members: {
    Health: 'Inventory.Beneficiaries.Members.Health',
  },
  /** BS-A3: a beneficiary's documents and photos (still the `Inventory.` prefix). */
  Attachments: {
    View: 'Inventory.Beneficiaries.Attachments.View',
    Manage: 'Inventory.Beneficiaries.Attachments.Manage',
  },
  /** SPN: the sponsorship engine (`/api/spn`). */
  Sponsorships: {
    View: 'Beneficiaries.Sponsorships.View',
    Manage: 'Beneficiaries.Sponsorships.Manage',
    Export: 'Beneficiaries.Sponsorships.Export',
    Settings: 'Beneficiaries.Sponsorships.Settings',
  },
  SponsorNeeds: {
    Approve: 'Beneficiaries.SponsorNeeds.Approve',
  },
  SponsorPayments: {
    Record: 'Beneficiaries.SponsorPayments.Record',
    Approve: 'Beneficiaries.SponsorPayments.Approve',
  },
  SponsorOrders: {
    Prepare: 'Beneficiaries.SponsorOrders.Prepare',
    Approve: 'Beneficiaries.SponsorOrders.Approve',
  },
} as const;

/**
 * M0. Mirrored verbatim from `Kitchen.Contracts/KitchenPermissions.cs` — 43 constants (plan §4's
 * 39 plus K0 disagreement 10's 4-permission `MaterialReturns` group, folded in when returns were
 * pulled into v1). `Kitchens.OperateAll` is `ImpliedBy` `Kitchens.ViewAll`, itself `ImpliedBy`
 * `Kitchens.View` — the same two-level chain as Inventory's `Warehouses.OperateAll`/
 * `Stock.ViewAllWarehouses` pair (INV-FIX-1/H2/D2), reused here for the identical reason.
 */
export const KitchenPermissions = {
  Kitchens: {
    View: 'Kitchen.Kitchens.View',
    Create: 'Kitchen.Kitchens.Create',
    Update: 'Kitchen.Kitchens.Update',
    ChangeStatus: 'Kitchen.Kitchens.ChangeStatus',
    AssignStaff: 'Kitchen.Kitchens.AssignStaff',
    /** Read-only, mirroring `InventoryPermissions.Stock.ViewAllWarehouses` — visibility across
     * every kitchen, never the right to act in one the caller isn't staff of. */
    ViewAll: 'Kitchen.Kitchens.ViewAll',
    /** The distinct cross-kitchen WRITE grant, mirroring `InventoryPermissions.Warehouses.OperateAll`. */
    OperateAll: 'Kitchen.Kitchens.OperateAll',
  },
  Meals: {
    View: 'Kitchen.Meals.View',
    Create: 'Kitchen.Meals.Create',
    Update: 'Kitchen.Meals.Update',
    ChangeStatus: 'Kitchen.Meals.ChangeStatus',
    /** KV2-K9 (BRD §19): delete a meal, a category or a recipe version. */
    Delete: 'Kitchen.Meals.Delete',
  },
  MaterialRequests: {
    View: 'Kitchen.MaterialRequests.View',
    Create: 'Kitchen.MaterialRequests.Create',
    Submit: 'Kitchen.MaterialRequests.Submit',
    Cancel: 'Kitchen.MaterialRequests.Cancel',
    /** K0 disagreement 7 — an Inventory-staff action, unscoped by kitchen (Inventory already sees
     * every open request org-wide through `IKitchenRequestReader`). */
    Reject: 'Kitchen.MaterialRequests.Reject',
    Delete: 'Kitchen.MaterialRequests.Delete',
  },
  Deliveries: {
    View: 'Kitchen.Deliveries.View',
    Receive: 'Kitchen.Deliveries.Receive',
  },
  Stock: {
    View: 'Kitchen.Stock.View',
  },
  MaterialWriteOffs: {
    View: 'Kitchen.MaterialWriteOffs.View',
    Create: 'Kitchen.MaterialWriteOffs.Create',
    Confirm: 'Kitchen.MaterialWriteOffs.Confirm',
    Delete: 'Kitchen.MaterialWriteOffs.Delete',
  },
  Plans: {
    View: 'Kitchen.Plans.View',
    Create: 'Kitchen.Plans.Create',
    Update: 'Kitchen.Plans.Update',
    Approve: 'Kitchen.Plans.Approve',
    Delete: 'Kitchen.Plans.Delete',
  },
  Production: {
    View: 'Kitchen.Production.View',
    Create: 'Kitchen.Production.Create',
    Produce: 'Kitchen.Production.Produce',
    Cancel: 'Kitchen.Production.Cancel',
    /** KV2-K9: delete a line or a run (the run's stock documents are cancelled, never deleted). */
    Delete: 'Kitchen.Production.Delete',
  },
  MealDistributions: {
    View: 'Kitchen.MealDistributions.View',
    Create: 'Kitchen.MealDistributions.Create',
    Confirm: 'Kitchen.MealDistributions.Confirm',
    Cancel: 'Kitchen.MealDistributions.Cancel',
    Delete: 'Kitchen.MealDistributions.Delete',
    /** KV2-K8: dispatch from a chosen batch instead of FEFO. */
    OverrideBatch: 'Kitchen.MealDistributions.OverrideBatch',
  },
  MealWaste: {
    View: 'Kitchen.MealWaste.View',
    Create: 'Kitchen.MealWaste.Create',
    /** Also deletes a meal batch. */
    Delete: 'Kitchen.MealWaste.Delete',
  },
  /** K0 disagreement 10 (D-KIT-17/18's returns-in-v1 amendment) — not in the plan's own §4 table,
   * added when returns were pulled into v1. */
  MaterialReturns: {
    View: 'Kitchen.MaterialReturns.View',
    Create: 'Kitchen.MaterialReturns.Create',
    Confirm: 'Kitchen.MaterialReturns.Confirm',
    Cancel: 'Kitchen.MaterialReturns.Cancel',
    Delete: 'Kitchen.MaterialReturns.Delete',
  },
  Reports: {
    View: 'Kitchen.Reports.View',
    Export: 'Kitchen.Reports.Export',
  },
  Dashboard: {
    View: 'Kitchen.Dashboard.View',
  },
  /** W0 (web chain). KS-A1: the kitchen's own store — view its documents, and operate it (receipts, counts,
   * issues, receiving transfers/returns) when `KitchenStoreManagedFrom` allows the kitchen module. */
  Store: {
    View: 'Kitchen.Store.View',
    Operate: 'Kitchen.Store.Operate',
  },
  /** W0 (web chain). SE-A1: seasons — Manage creates, activates and closes them (closing deactivates the kitchen). */
  Seasons: {
    View: 'Kitchen.Seasons.View',
    Manage: 'Kitchen.Seasons.Manage',
  },
  /** W0 (web chain). FIX-5: `View` = meal cost, batch money and every money field in Kitchen reads (null without it);
   * `Manage` = edit a batch's money. The Cook gets none. */
  Costing: {
    View: 'Kitchen.Costing.View',
    Manage: 'Kitchen.Costing.Manage',
  },
  /** KD-3 / KD-4: the kitchen's approval of its own PO (picks the vendor) and receiving it into the store. */
  Purchases: {
    Approve: 'Kitchen.Purchases.Approve',
    Receive: 'Kitchen.Purchases.Receive',
  },
  /** KXW-0 (FR-017, API KX-A1): extra materials on a production order. `Approve` is dangerous and org-wide (the
   * FinanceManager, no staff row); the KitchenManager holds View/Create/Cancel, the Cook View. Reduce is `Cancel`. */
  Extras: {
    View: 'Kitchen.Extras.View',
    Create: 'Kitchen.Extras.Create',
    Approve: 'Kitchen.Extras.Approve',
    Cancel: 'Kitchen.Extras.Cancel',
    Delete: 'Kitchen.Extras.Delete',
  },
  /** KV2-K4: delivery destinations (MD-1). */
  Destinations: {
    View: 'Kitchen.Destinations.View',
    Manage: 'Kitchen.Destinations.Manage',
  },
  /** KV2-K9: production requests (the lines and runs are `Production.Delete`). */
  Requests: {
    Delete: 'Kitchen.Requests.Delete',
  },
  /** KV2-K9: destinations and season sponsors. */
  Masters: {
    Delete: 'Kitchen.Masters.Delete',
  },
  /** KV2-K9 (§19.4): `WithEffects` = a delete that cancels stock documents or reaches other records (dangerous);
   * `ClosedSeason` = touching a closed season; `Season` / `Kitchen` = Admin only. */
  Delete: {
    WithEffects: 'Kitchen.Delete.WithEffects',
    ClosedSeason: 'Kitchen.Delete.ClosedSeason',
    Season: 'Kitchen.Delete.Season',
    Kitchen: 'Kitchen.Delete.Kitchen',
  },
} as const;

/**
 * W0 (web chain). Mirrored verbatim from `Finance.Contracts/FinancePermissions.cs` — 39 constants (23 + R2W0's 16)
 * (`FinancePermissionSource.ExpectedCount`). Every non-View action is implied by its group's View;
 * `Funds.AllFunds` is the only dangerous one: it bypasses fund scope (out-of-scope is 404, never 403).
 * Finance settings borrow `Settings.View` / `Settings.Update` (`SettingsPermissions`).
 */
export const FinancePermissions = {
  Funds: {
    View: 'Finance.Funds.View',
    Manage: 'Finance.Funds.Manage',
    AssignAccess: 'Finance.Funds.AssignAccess',
    AllFunds: 'Finance.Funds.AllFunds',
  },
  Accounts: {
    View: 'Finance.Accounts.View',
    Manage: 'Finance.Accounts.Manage',
  },
  Categories: {
    View: 'Finance.Categories.View',
    Manage: 'Finance.Categories.Manage',
  },
  Transactions: {
    View: 'Finance.Transactions.View',
    /** Create and edit own drafts (and any system-generated draft). */
    Create: 'Finance.Transactions.Create',
    Submit: 'Finance.Transactions.Submit',
    /** Approve and reject. */
    Approve: 'Finance.Transactions.Approve',
    Cancel: 'Finance.Transactions.Cancel',
    Reverse: 'Finance.Transactions.Reverse',
  },
  Reconciliation: {
    View: 'Finance.Reconciliation.View',
    Prepare: 'Finance.Reconciliation.Prepare',
    Approve: 'Finance.Reconciliation.Approve',
  },
  Reports: {
    View: 'Finance.Reports.View',
    Export: 'Finance.Reports.Export',
  },
  Dashboard: {
    View: 'Finance.Dashboard.View',
  },
  // R2W0 (Finance rev. 2, `FinancePermissions.cs:77-124`): +16.
  Loans: {
    View: 'Finance.Loans.View',
    /** Register loans and borrowers, request payouts, cancel. */
    Manage: 'Finance.Loans.Manage',
    /** Collect installments and log contacts. */
    Collect: 'Finance.Loans.Collect',
    /** Approve concurrent loans and review collections. */
    Approve: 'Finance.Loans.Approve',
    /** Request a write-off of the remaining balance (dangerous). */
    WriteOff: 'Finance.Loans.WriteOff',
    /** Loan settings, centers, villages, projects and funding types. */
    Setup: 'Finance.Loans.Setup',
  },
  Entries: {
    View: 'Finance.Entries.View',
    /** E1-E4. */
    Create: 'Finance.Entries.Create',
    Approve: 'Finance.Entries.Approve',
    /** E5 forgive and E6 free entry (dangerous). */
    Free: 'Finance.Entries.Free',
  },
  Assets: {
    View: 'Finance.Assets.View',
    Manage: 'Finance.Assets.Manage',
    Dispose: 'Finance.Assets.Dispose',
    /** Run / undo the monthly depreciation (dangerous). */
    Depreciate: 'Finance.Assets.Depreciate',
  },
  Payroll: {
    View: 'Finance.Payroll.View',
    Post: 'Finance.Payroll.Post',
  },
} as const;

/** Flattened union of every permission string, for the decoded-token type (the API catalog is 198 since FIX-I3's
 * Identity.Audit.View; 197 since HR-REDESIGN, which
 * removed 16: 8 leave, 4 employee-file, 2 password-policy, 2 access-policy; 213 since KV2; KW0 added
 * Kitchen's 18 Delete / Destinations / OverrideBatch). Earlier history: 208 total (LR +4): 38
 * HR/Identity/Settings + 56 Inventory + 8 Suppliers + 10 Beneficiaries + 53 Kitchen + 39 Finance (R2W0: +16, KXW-0: +4;
 * BS-W1: −6 Needs/OverrideEntitlement, +3 attachments/delete; FAM-W1: +2 Restructure/Members.Health; FC W4: +1 Export). */
export type Permission =
  | (typeof HrPermissions.Employees)[keyof typeof HrPermissions.Employees]
  | (typeof HrPermissions.Departments)[keyof typeof HrPermissions.Departments]
  | (typeof IdentityPermissions.Roles)[keyof typeof IdentityPermissions.Roles]
  | (typeof IdentityPermissions.Audit)[keyof typeof IdentityPermissions.Audit]
  | (typeof SettingsPermissions)[keyof typeof SettingsPermissions]
  | { [K in keyof typeof InventoryPermissions]: (typeof InventoryPermissions)[K][keyof (typeof InventoryPermissions)[K]] }[keyof typeof InventoryPermissions]
  | { [K in keyof typeof SuppliersPermissions]: (typeof SuppliersPermissions)[K][keyof (typeof SuppliersPermissions)[K]] }[keyof typeof SuppliersPermissions]
  | {
      [K in keyof typeof BeneficiariesPermissions]: (typeof BeneficiariesPermissions)[K][keyof (typeof BeneficiariesPermissions)[K]];
    }[keyof typeof BeneficiariesPermissions]
  | { [K in keyof typeof KitchenPermissions]: (typeof KitchenPermissions)[K][keyof (typeof KitchenPermissions)[K]] }[keyof typeof KitchenPermissions]
  | { [K in keyof typeof FinancePermissions]: (typeof FinancePermissions)[K][keyof (typeof FinancePermissions)[K]] }[keyof typeof FinancePermissions];
