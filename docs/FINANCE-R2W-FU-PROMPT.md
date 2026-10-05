# Claude Code prompt: R2W-FU (web, one session, after R2-FIX-2)

Paste everything below the line into a cloud session on **association_web**. Use the environment `ams-web-r2` or `ams-web-chain`, with `AMS_API_BRANCH=master` and `AMS_TEST_PASSWORD` fixed. Start in **plan mode**.

---

You are switching the Finance rev. 2 web from its fallbacks to the real API reads, and closing `docs/FINANCE-R2-IMPLEMENTATION-REVIEW-2.md` §2 (W-1…W-6).

**Branch:** `finance-r2-fu` from `origin/master` @ `bbc1ef4` or later.

**API:** `association_api` `master` @ `f8110ac` or later. It includes R2-FIX-1 (#19) and R2-FIX-2 (#22), so every flag, A-6 included, should be `true`.

**Read first:**
- the review §2;
- web PROGRESS `## R2W0`…`## R2W9`, including «Deferred — R2W-FU»;
- `docs/FINANCE-R2-WEB-PLAN.md`;
- the API's PROGRESS `## FINANCE R2-FIX-1` «Web contract notes», plus the R2-FIX-2 delta. **These shapes are the contract.**

## Step FU0: baseline (no code change)

0. **The admin login.** If `kproof.admin` can't log in with `$AMS_TEST_PASSWORD` (a database kept from an earlier session that used another value), don't try to guess or recover the password. Instead, bring up a **fresh** database the way R2-FIX-2 did (API PROGRESS `## FINANCE R2-FIX-2`, «fresh only»): the idempotent scripts, then the seed users and the KPROOF data. Run the API on :5280 against it, so the proxy is unchanged, and record it in the baseline. Never touch any database outside this container.
1. Set up the API at the target. Run the API's `run.mjs fin10 fin11 fin15` (`AMS_KPROOF_CONFIRM=ams_modular`). On a fresh DB, a failure here is a **stop**.
2. **Re-run the existing proofs, unchanged, on this API** (W-2): r2w0–r2w8, w11, w12, d9. Quote each result. Each failure is either:
   - an expected contract change (the I-5 wording, the I-4 409, the opening-loan PUT): fix it in its FU step; or
   - a bug: list it, and fix it in the matching step.
3. Set the `r2-baseline.ts` flags from the **route list only** (N2 as before, with no write calls). Every flag should now be `true`; A-6 is `true` only with R2-FIX-2. Record the facts in `FINANCE-R2-WEB-BASELINE.md` («FU» section).

## Steps (one commit each `R2W-FUn: …`, pushed)

| Step | Adds | Removes (the fallback) | Proof (as the roles named) |
|---|---|---|---|
| **FU1: approvals (A-2)** | «تنتظر اعتمادك» from `GET /loans/pending`: payouts, collections (sentence, ⚠ when `needsReview`, «مع {n} تحصيل آخر معلّق» when `otherPendingOnLoan > 0`), «تمت المراجعة», concurrent loans (with «قرض قائم» when `isOpeningBalance`), write-offs (with «تغيّر المتبقي» when `stale`). Buttons only when `canApprove`; when it's false, «أنشأتها أنت — يعتمدها شخص آخر». A `null` section isn't drawn. `lnAppr` comes from `/pending/count`. | the two fallback reads and the approvals link | FinanceManager: 4 sections and the badge = count. With `RequireDifferentApprover` on: own rows have no buttons. Accountant and LoansOfficer: no tab and no call (the network log). |
| **FU2: collections tab (A-3)** | «التحصيلات» on `floan` + its ia entry (`Loans.View`). Filters: from, to, status, needsReview, center, village, search. Server paging (`ServerPaging`, `X-Total-Count`). Links to the transaction and the loan. The check pill comes from `loanPaymentCheck` (codes `Ok`/`AmountDiffers` after R2-FIX-2; otherwise map `Match`/`DiffersFromInstallment` and record it). A reversed row shows «معكوس». | — | LoansOfficer sees the tab; paging page 1 ≠ page 2; `needsReview` only flagged rows; the count matches `X-Total-Count`. |
| **FU3: links (A-1)** | Transaction rows and the drawer: the «قرض LN_…» badge + borrower → the loan page; «سداد مستحق» → the entry; «رواتب» → the payroll sheet. | the category-Kind badge | A loan collection in `fAppr` links to its loan; a payroll payment links to its sheet. |
| **FU4: existing loans (I-1, W-4)** | The page action «قرض قائم» (`Loans.Setup`), and the register wizard's **opening mode**: <br>• the extra step «ما تم تحصيله حتى الآن», with `collectedToDate` (< net due, live check) and `asOfDate` (≤ today, ≥ the execution date); <br>• no payout step; <br>• a review step that previews the schedule with the first installments already filled in. <br>Also: <br>• the list badge «قرض قائم»; <br>• the loan page and the printed sheet show `openingLine`; <br>• «تعديل البيانات الافتتاحية» (`PUT /{id}/opening`) while it isn't locked; on 409 `Loan.OpeningLocked`, show «سُجّل عليه تحصيل أو إعفاء — لا يمكن التعديل»; <br>• the collect dialog's date has `min = openingAsOfDate` (and maps 400 `Loan.CollectionBeforeOpening`). | the hidden action | A `Loans.Setup` holder (the LoansOfficer if its 3 permissions include it, otherwise the FinanceManager; record which) creates the §3.2 loan 1 as an existing loan (as of today, 3,600). The page shows Q 4 and the opening line. Collect 900 → Q 5. Edit → 409 text. A KPROOF-R2W borrower with a live loan → «تنتظر موافقة المدير» → FinanceManager approves in FU1's section. |
| **FU5: assets and payroll (A-4, A-5, A-6)** | The asset wizard's «من مصروف مسجّل» picker (`/assets/purchase-candidates`; a row with `meetsMinValue` false is shown greyed, with «أقل من حد الأصل»). Payroll step 2 shows `available` (balance less pending) per account and drops the N6 hint. «نقل عهدة» for the Accountant (the employee lookup), only when the A-6 flag is true. | the «سجّل الأصل»-only path, the lookup balance + hint, the C12 gate | The Accountant links a candidate → it leaves the list. Payroll `available` = `/accounts` balance − pending (create a pending expense in the proof). The Accountant changes a custodian (with A-6). |
| **FU6: reports and the coverage text (W-3, I-5)** | «ما نملكه وما علينا» and «صندوق القرض الحسن»: the row «منها قروض قائمة عند البدء» per fund and in the total. The I-5 coverage text comes from the server only: no web text builds «كاملًا». | any web-side coverage wording | After FU4's loan, the line goes up by its outstanding; the totals still tie. |
| **FU7: close-out (W-5, W-6)** | Drop the duplicate tab buttons («+ أصل», «قرض جديد»); the hub action stays. Re-generate `docs/WEB-CHAIN-CONTRACTS.md` (0 to build, **no** «Temporary fallback reads» left). README / CLAUDE.md «Finance rev. 2» updated. | the remaining fallback code paths (each one listed in PROGRESS) | Re-run every proof + the d9 10-role sweep, with each result quoted. |

## Rules (as R2W)

- **Writes:** only on your own `KPROOF-R2W-FU*` borrowers, loans, assets and sheets. Never act on fin11 or fin15 data (N3).
- **No successful deletes** (BR-007).
- **New API codes to map:** `Loan.CollectionBeforeOpening` (400, Args = the as-of date) → the collect dialog's date field; `Loan.ReverseWriteOffFirst` (409) → the reversal message «اعكس الإعفاء أولًا».
- **Gates after every step:**
  - lint, test, the prod build, the hex gate, the secret grep 0;
  - the step's Playwright proof (`e2e/cloud/r2wfu<n>.mjs`), as the roles named.
- Arabic RTL, design v2 tokens only. `STATUS_MAP` stays untouched (C6). A web-only label also goes into PROGRESS «follow-ups for the API».
- **Never invent a business rule** or a field the contract notes don't have; list every choice under «Decisions taken».
- **Git:** a **draft PR into `master`** at FU7. Never push or merge `master`.
- **Stops:** only when Postgres, the API or `ng serve` won't start after 3 retries, or FU0 step 1 fails on a fresh DB.

## Final summary

- the commits and the PR;
- the API branch and commit used;
- the FU0 re-run table (before) and the FU7 re-run table (after);
- the proof table per step;
- the gates and counts (tabs, routes, page actions);
- «Decisions taken» and «Known gaps»;
- the follow-ups for the API.
