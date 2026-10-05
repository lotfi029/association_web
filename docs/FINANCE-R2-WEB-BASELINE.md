# Finance rev. 2 web: R2W0 baseline (API target and reads)

**API target:** `association_api` branch **`finance-r2` @ `e761607`** («docs: rev. 2 plans, review and cloud
environment for R2-FIX-1»; the code is R2-L8 `2f45c62`). `git ls-remote --heads origin finance-r2-fix1` returned
nothing, so R2-FIX-1 is not on the remote and the run uses the **fallback** column of the execution plan's §6 for every
read below. The environment variable `AMS_API_TARGET_BRANCH` is `master`, which has no rev. 2 code; the C1 override
(the API repo checked out on `finance-r2` by hand) is kept.

**Method (amendment N2):** the route list only, with no write call:
- `GET http://localhost:5280/openapi/v1.json`: 402 paths, 61 rev. 2 paths (81 operations);
- `grep -rn 'MapGet\|MapPost' src` in the API repo, for the record shapes too;
- A-6 only: one `GET /api/finance/lookups/employees?search=a` as `kproof.accountant`.

| # | Read | Route-list result | Flag (`src/app/data/finance/r2-baseline.ts`) | Fallback used |
|---|---|---|---|---|
| A-1 | `LoanId`, `LoanNumber`, `BorrowerName`, `SettlesEntryId`, `PayrollPostingId` on transaction rows | absent: `TransactionSummary` (`TransactionContracts.cs:7-13`) has none of them | `a1TransactionLinks: false` | register/approvals badge from the category `Kind` (`GET /api/finance/categories`), no link |
| A-2 | `GET /api/finance/loans/pending` (+ `/count`) | absent (openapi + grep) | `a2LoansPending: false` | «تنتظر اعتمادك»: concurrent loans (`GET /loans?lifecycle=AwaitingApproval`) + write-offs (`GET /entries?template=Forgive&status=Pending`); payouts and collections via a link to `ftx/approvals`; `lnAppr` = Σ of the two `X-Total-Count`s |
| A-3 | `GET /api/finance/loans/collections` | absent | `a3LoanCollections: false` | the «التحصيلات» tab is not in `ia.ts` |
| A-4 | `GET /api/finance/assets/purchase-candidates` | absent | `a4PurchaseCandidates: false` | the asset wizard's purchase source only through «سجّل الأصل» (`?purchase=<id>`) |
| A-5 | `GET /api/finance/payroll/{id}/accounts` | absent | `a5PayrollAccounts: false` | `GET /api/finance/lookups/accounts?fundId=` (balance only) + the hint «الرصيد لا يشمل المصروفات المعلقة» |
| A-6 | `GET /api/finance/lookups/employees` for the Accountant | **403** for `kproof.accountant` | `a6EmployeeLookupForAccountant: false` | «نقل عهدة» needs Assets.Manage **and** (Funds.AssignAccess or Accounts.Manage) (C12) |
| I-1 | `POST /api/finance/loans/opening` | absent | `i1OpeningLoans: false` | no «قرض قائم» action, no opening mode |
| I-5 | `CoverageLineItem.PaidBefore` | absent: `CoverageLineItem(SeqNo, Applied, Completes)` (`LoanReadContracts.cs:66`) | `i5CoveragePaidBefore: false` | the server's `sentence` is shown as-is |

**N1 (data):** `node scripts/kproof/proofs/run.mjs fin10 fin11` in `../association_api` with
`AMS_KPROOF_CONFIRM=ams_modular`:
- first run: 24/28, the four failures all «AMS_API_LOG is not set» (fin11 5 and 9 read the API log; 6 and 7 depend
  on 5);
- second run with `AMS_API_LOG=/root/ams-api.log`: **28/28** (fin10 16/16, fin11 12/12).

The fin11 loans exist under two run tags; proofs read them by tag and never act on them (N3).

## FU — R2W-FU0 baseline (API master with R2-FIX-1 + R2-FIX-2)

**API target:** `association_api` **`master` @ `f8110ac`** («Merge pull request #22 from lotfi029/finance-r2-fix2»;
it carries R2-FIX-1 #19 and R2-FIX-2 #22). The cloud database `ams_modular` (:5544) kept from the R2W sessions was
used: `kproof.admin` logs in with `AMS_TEST_PASSWORD` (200), so no fresh database was needed (FU0 step 0). The
scripts `cloud-setup.sh` (idempotent migrations, API on :5280), `cloud-seed-users.sh` and `cloud-kproof-data.sh` ran
clean. `ng serve` needs Node ≥ 22.22.3 (Angular CLI 22.1.8); the container's Node is 22.22.0, so Node 22.23.3 was
unpacked under `$HOME` for the web only.

**API runners (FU0 step 1):** `node scripts/kproof/proofs/run.mjs fin10 fin11 fin15` with
`AMS_KPROOF_CONFIRM=ams_modular` → **51 / 51, exit 0** (fin15 18–22 are the R2-FIX-2 proofs).

**Method (N2):** the route list only, with no write call — `GET /openapi/v1.json` (409 paths, 65 rev. 2 paths) and
`grep Map*` in `Finance.Infrastructure/Endpoints`; A-6 only: one `GET /api/finance/lookups/employees?search=a` as
`kproof.accountant` (200) and `kproof.loansofficer` (403).

| # | Read | Route-list result | Flag |
|---|---|---|---|
| A-1 | the five link fields | `TransactionContracts.cs:17,38` (`LoanId … PayrollPostingId`) | `a1TransactionLinks: true` |
| A-2 | `GET /loans/pending` + `/pending/count` | `LoanEndpoints.cs:62,66`; openapi ✔ | `a2LoansPending: true` |
| A-3 | `GET /loans/collections` | `LoanEndpoints.cs:70`; openapi ✔ | `a3LoanCollections: true` |
| A-4 | `GET /assets/purchase-candidates` | `AssetEndpoints.cs:26`; openapi ✔ | `a4PurchaseCandidates: true` |
| A-5 | `GET /payroll/{id}/accounts` | `PayrollEndpoints.cs:29`; openapi ✔ | `a5PayrollAccounts: true` |
| A-6 | `/lookups/employees` for the Accountant | gate `RequireAnyPermission(Funds.AssignAccess, Accounts.Manage, Assets.Manage)` (`FinanceLookupAndSettingEndpoints.cs:66`); Accountant 200 | `a6EmployeeLookupForAccountant: true` |
| I-1 | `POST /loans/opening`, `PUT /loans/{id}/opening` | `LoanEndpoints.cs:50,54`; openapi ✔ | `i1OpeningLoans: true` |
| I-5 | `CoverageLineItem.PaidBefore` | `LoanReadContracts.cs:73` | `i5CoveragePaidBefore: true` |

The flags only record the facts: each R2W-FU step replaces a fallback with the real read and removes the fallback
code (R2W-FU7 lists every path removed).
