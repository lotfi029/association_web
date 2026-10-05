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
