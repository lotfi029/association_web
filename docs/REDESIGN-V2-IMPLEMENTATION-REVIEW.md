# Review: redesign v2 implementation (web PR #23 · API PR #38)

> **Read:** `docs/REDESIGN-V2-RUN-REPORT.md`, `docs/REDESIGN-V2-RUN-STATE.md`, `docs/RD2-TERMS-CLASSIFICATION.md`, and API sources on the branch (Beneficiaries, Finance, Inventory, Kitchen, Suppliers).
>
> **Verdict: approve after 5 fixes.** The run did what the plan asked and the proofs are solid:
> - A1–A6 delivered, sidebar diff empty, no drawer left in the module;
> - facets = SQL, p95 76 ms over 2,000 families (budget 300 ms);
> - M1–M8 and S1–S6 all recorded with evidence;
> - w12 704/0, 13 migrated proofs green, 100 shots with 0 overflow.
>
> The weak spots are all in the **sponsor page** (it was built with no new API) and in **two missed terms**. They are listed below and folded into phase I0 of `BEN-INTEGRATION-PLAN.md`.

---

## 1. What is good (keep)

| Area | Evidence |
|---|---|
| Owner revisions applied as written | M1 own `DESKTOP_QUERY` + spec; M2 one sponsors endpoint with server-side money redaction; M3 one filter object + `switchMap(forkJoin)`; M4 health exclusion with a medical-only proof; M5 fixed query count (24 = 24). |
| Contracts direction is right | `IFamilySponsorshipReader` is declared in `Beneficiaries.Contracts` and implemented by Finance: Beneficiaries never references Finance internals. |
| No feature removed | «فلاتر إضافية» keeps the rare filters (R5-1); «بقية الأفراد» step keeps the one-request register (R5-3); «التوزيعات والوجبات» tab kept (DV-3). |
| Real bug found and fixed | Wizard reopening on «المراجعة» (Z-6), with a spec. |
| Honest deviations | DV-1 (master did not build) fixed and recorded, Z-7 measurement contamination explained. |

## 2. Must-fix

| # | Finding | Why it matters | Fix |
|---|---|---|---|
| **F1** | **The sponsor page loads the whole suppliers list** (`GET /api/suppliers?includeInactive=true`) to find one sponsor, and its money KPIs by **name search** (`/api/finance/sponsors?search=<name>&pageSize=50`, then picks the id) (R6-1). | Grows with every supplier; two sponsors with similar names can pick the wrong row; the 50 cap can miss the sponsor. | Add `GET /api/finance/sponsors/{supplierId}`: one row, same shape and same money redaction as the list. The page uses it; the list call by name goes away. |
| **F2** | **«المدفوعات» and «السجل» fire one request per sponsorship** (`GET /api/finance/sponsorships/{id}` × N, capped at 20) (R6-2, open question Q2). | Browser N+1; a sponsor with 30 sponsorships shows a silently incomplete history. | **Answer Q2 = yes.** Add `GET /api/finance/sponsors/{supplierId}/payments?page&pageSize` (set-based, fund-scoped, bare array + `X-Total-Count`) and `/history` (sponsorship events + payments, newest first). Remove the cap note. |
| **F3** | **Phone required in the sponsor dialog, optional in the API** (R6-3). | Every existing sponsor without a phone can't be edited until someone invents a number. The run's own rule was "no validation change". | Make phone optional in the dialog (show a soft hint «يفضل إضافة رقم للتواصل»). If the owner wants it required, that is an API rule + data cleanup, not a client-only rule. |
| **F4** | **Two term leftovers outside the classification run:**<br>• API `NeedLabels.Ar(NeedTarget)` still returns «الأسرة» / «مستفيد» (`Beneficiaries.Domain/Needs/NeedEnums.cs`);<br>• web `NEED_TARGET_LABELS` (classified "mixed", row 24): check it now reads «المستفيد» / «فرد» / «أيٌّ منهما». | Under the new glossary «مستفيد» means the household. «مستفيد» for a person now says the opposite. | API + web: `Family → «المستفيد»`, `Beneficiary → «فرد»`, `Either → «أيٌّ منهما»`. Add `NeedEnums.cs` to `check-terms` (API strings). |
| **F5** | **API master does not build** (DV-1: conflict markers in `Beneficiary.cs`, `HealthStatus.cs`). The fix `f762945` lives only on the draft branch. | Anyone branching from master (or a deploy from master) gets a broken build today. | Owner action: cherry-pick `f762945` to master in a tiny PR, merge it first, then rebase nothing (PR #38 already contains it). |

## 3. Should-fix

| # | Finding | Fix |
|---|---|---|
| **S1** | The no-Health acceptance used the **Storekeeper** (Z-3), a role that never sees needs in practice. M4 is proven in the API runner, but not through a real "social worker without Health" UI walk. | Add a dev-only e2e role (seed script under `scripts/`, never in migrations) = Beneficiaries.View + Needs, no Members.Health. Re-run `rd2-r5` needs checks with it. |
| **S2** | **The API has no tests at all** (S1 answer). Module boundaries are held only by project references. | Add one `Ams.ArchitectureTests` project (NetArchTest): "a module references only other modules' `*.Contracts`", "Domain references nothing but SharedKernel". 2 tests, cheap, protects everything below. |
| **S3** | Initial bundle 538.9 kB vs 510 kB budget (+5 kB this run, warning predates it). | Not a blocker. Track it: lazy-load `features/sponsors` and the settings sections if not already. |
| **S4** | `core/nav/ia.ts` keeps literal labels (R5-11); `TERMS` can drift from the nav. | `check-terms` already counts; add a check that every nav label that names the module equals a `TERMS` value. |
| **S5** | Q1 «مستخدم في» still omitted. | Low value for the cost. **Recommend: close Q1 as "no"**; the API already refuses deactivation where it matters. |

## 4. Small

- `ams.facets.hidden.<employeeId>`: fine. Make sure logout clears nothing else under `ams.*` by mistake.
- KPI «أفراد في الانتظار» replaced «أفراد نشطون» (R5-2): fine; the benefits work in the plan adds a better KPI («استلموا هذا الشهر»).
- Money «1,500.00 ج.م.» (Z-1): keep the app formatter.

## 5. Merge order (owner)

1. Master build fix (F5).
2. API PR #38 after F1–F4 API parts land on the branch.
3. Web PR #23 after F1–F4 web parts.
4. Then start the integration plan phases I1+.
