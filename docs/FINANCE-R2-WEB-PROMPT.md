# Claude Code prompt: Finance rev. 2 web (R2W0 → R2W9, one session)

Paste everything below the line into Claude Code at `D:\Freelance\Association\repos\association_web`. Start in **plan mode**.

**Precondition:** the API session R2-FIX-1 (`FINANCE-R2-FIX1-PROMPT.md`) is done. Its branch, or the branch it was merged into, is the API you run on :5280.

---

You are building the Angular screens for **Finance rev. 2** in `association_web`: interest-free loans (القرض الحسن), simple entries (التسويات), fixed assets and payroll posting. The web is on design v2 (D0–D9 + RV-WEB + Brand).

**Read these first, in this order:**
1. `D:\Freelance\Association\docs\FINANCE-R2-WEB-PLAN.md`: **the specification**. It holds the IA (§1), every screen (§2), the steps R2W0–R2W9 with their proofs (§3), the session rules (§4) and the counts (§5).
2. `D:\Freelance\Association\docs\finance-r2-variations.html`: the owner's choices **G1-B, G2-B, G3-B, G4-B, G5-B, G6-A, G7-B, G8-B, G9-B**. Build the chosen variant of each group, not the others.
3. `D:\Freelance\Association\docs\finance-v2-prototype.html`: the rev. 2 screens' Arabic copy, fields and `ⓘ` hints (loans, entries, assets, payroll).
4. The API contracts:
   - `accosiation_api/src/Modules/Finance/Finance.Contracts/{Loans,Entries,Assets,Payroll,Reports}/*.cs`;
   - the endpoint files `Finance.Infrastructure/Endpoints/{LoanSetup,Loan,Entry,Asset,Payroll,Position}Endpoints.cs`;
   - `FinanceEnumLabels.cs`;
   - the API PROGRESS «web follow-ups» of `## FINANCE R2-L8` and `## R2-FIX-1`.
5. The repo's own `CLAUDE.md` (design v2 rules, web-chain rules R1–R3), `README.md` «Modules and navigation», and `PROGRESS.md` `## D7`, `## D9`, `## RV-WEB`.

## What I want from you now (plan mode)

Produce an **execution plan** for R2W0 → R2W9. Don't write code yet. It must contain:

1. **R2W0 facts you can get by reading** (file:line):
   - where `ia.ts` / `app.pages.ts` / `detail()` / `ServerPaging` / `NavBadgeService` / `ReferenceStore` / `enum-labels` / `STATUS_MAP` / `ams-print-page` / `ui/stepper` / `ui/tabs` / `SupplierLookupPicker` / the transaction drawer's `?new=1&kind=` live;
   - which API branch carries R2-FIX-1, and whether A-1…A-5, I-1 and I-5 exist (from the API code).
2. **Corrections:** every plan fact that is wrong against the current code, with the correction you will apply.
3. **Per step:** the files you will create or change, the components (inputs/outputs), the API calls per screen with the permission that gates each call, the error codes handled with their way out, and the exact e2e proof cases.
4. **Risks** and every place where you would otherwise guess, each with the default you will take from the plan's §4.

I will review it and send a run prompt.

## Rules for the run (after approval)

- **One continuous session**, R2W0 → R2W9, on branch **`finance-r2-web`** from `master`.
- **One commit per step** (`R2W<n>: …`) + push. Never push to or merge into `master`. After R2W9, open a draft PR into `master` that names the API commit.
- **Gates every step:**
  - `ng lint`;
  - `ng test --watch=false`;
  - `ng build --configuration production` offline (`googleapis` 0);
  - `scripts/hex-gate.sh` 0, secret gate 0;
  - the step's e2e proof through the real `/login` as the named roles: **0 failures, 0 403, 0 GUIDs**;
  - PROGRESS `## R2W<n>` written before the commit.
- **Design v2 rules:**
  - tokens only (no hex);
  - a new screen is a tab in `ia.ts` + a loader in `app.pages.ts`;
  - pages reuse drawers (`detail()`);
  - a name never falls back to its id;
  - Arabic only;
  - axe 0 serious;
  - 390/768/1440 with no horizontal scroll.
- **Web-chain rules:**
  - R1 names: resolve through `ReferenceStore` / `?ids=`, chunked ≤ 150.
  - R2 permissions: the catalog becomes **200**; gate every call like its button.
  - R3 fund scope: entries, assets and payroll pass the header fund; the loan tabs are `scope: null`; a 404 reads «غير موجود أو خارج صناديقك».
- **The sheet's figures come from the API.** The client computes only the product-terms preview and the payroll row net, and the server wins after save.
- **Enum labels** are copied from `FinanceEnumLabels.cs`; the API wording wins.
- **Proof data:** tagged KPROOF data through the API in node, UTF-8. BR-007 never delete. Payroll proofs use a far-future year.
- **A missing API read** (A-1…A-5, I-1, I-5) → build the screen without that part and record it under «Deferred». Never fake data.
- **The only stop:** Postgres or the API won't start after 3 retries. Otherwise take the most conservative option and record it under «Decisions taken».

## Final summary (end of the run)

- The commit per step and the draft PR link.
- The R2W0 facts table and the contract-inventory diff.
- The per-step proof table: case → result.
- The R2W9 sweep table (10 roles × pages × tabs: axe, overflow, Latin, 403, GUIDs).
- The old-proof re-run table.
- The counts.
- Every «Decision taken» and «Deferred» item.
- The screenshots of each new page at 1440, next to its chosen variant.
