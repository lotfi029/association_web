# Sponsorships by month — run state

## STATUS
- Phase: **Z done - run complete.** Report: `docs/SPONSORSHIP-MONTHLY-RUN-REPORT.md`.
- Branch (web / api): `claude/sponsorship-monthly` / `claude/sponsorship-monthly` (from master: PRs #23/#38 are merged, so master contains `claude/ecstatic-darwin-eei3h0` — D-1)
- Draft PRs (web / api): https://github.com/lotfi029/association_web/pull/24 / https://github.com/lotfi029/association_api/pull/39
- Last commit (web / api): `c3d61af` SPM-S0: run docs / —

## PHASES DONE
| phase | web commit | api commit | date | proofs |
|---|---|---|---|---|
| S0 | `c3d61af`, S0 state | — (scripts in S1) | 2026-11-03 | baseline fin5+bs+fin9 66/67 (bs A6.1 env); dry run difference 0 (9 sponsors) |
| S1 | `docs/SPONSORSHIP-MONTHLY-MIGRATION.md` | `902d43c` | 2026-11-03 | convert-proof 7/7 (M5 caps, M4 pending, M2 refusal); dev conversion 41 rows, difference 0, legacy md5 unchanged |
| S2 | `d52fa46` (data layer + contract) | `55739b9`, `72206bb` | 2026-11-03 | spm 16/16; regression spm+bs+fam 97/98 (bs A6.1 env) |
| S4/S5 part | `f3447bd`, `efa1637` | — | 2026-11-03 | spm-w3 65/0; lint/build/hex/date/terms 0 |
| S3/S4 | `41fb07a` | `7206b4a`, `d10833b` | 2026-11-03 | spm-w1 60/0, spm-w2 48/0 |
| Z | `bfe6986` … `86e64e9` + report | `0b23d99`, `434d6af` | 2026-11-03 | spm 17/17 (quiet 26 = 26), spm-z 51/0, ng test 566/566, prod build ok; regressions in the report |

## COVERAGE (plan §0)
| # | requirement | status | proof |
|---|---|---|---|
| R1 | need on the household | done | spm 11; spm-w3; spm-z 1 |
| R2 | need → sponsorship, amount editable | done | spm 11; spm-w1; spm-z 1 |
| R3 | add a household to a sponsor from the dashboard | done | spm-w1; spm-z 2 |
| R4 | manage from Finance | done | spm 10; rd2-r6; spm-z 9 |
| R5 | everything manual | done | spm 12, 16 |
| R6 | payment split month / balance | done | spm 5-9; spm-w1; spm-z 4, 6 |
| R7 | dashboard totals | done | spm 3, 4; spm-w2 |
| R8 | card per sponsor | done | spm-w2; spm-z 4 |
| R9 | shown month rule | done | spm 1, 2; spm-z 5 |
| R10 | sponsor details | done | spm-z 7 |
| R11 | responsive | done | spm-w2/w3; spm-z 10 (0 overflow) |
| R12 | sponsorships stay in Finance | done | spm-w3; rd2-r6 |
| R13 | forms / page size / terms | done | gates forms/page-size/terms/date/hex 0 |
| R14 | existing data kept, difference 0 | done | migration report difference 0; convert-proof 7/7; dev 41 rows |

## PERMISSION MATRIX (owner revision M6; enforced in the UI (hidden) and the API)
| action / screen | permission |
|---|---|
| «لوحة الكفالات», sponsor money (`/sponsors/{id}` money, `/month`, `/months`, `/ledger`), «احتياجات بانتظار كافل» | `Finance.Sponsorships.View` |
| create / amend / pause / resume / end / cancel, «تحويل إلى كفالة», «إضافة مستفيد لكافل», «اختيار كافل», «خصم من الرصيد», «إلغاء الحساب» | `Finance.Sponsorships.Manage` |
| «تسجيل دفعة» | `Finance.Sponsorships.RecordPayment` |
| «+ بند كفالة», «تغيير الحالة», the wizard's inline new need | `Inventory.Beneficiaries.Update` (the existing needs-manage permission); without it the wizard offers existing lines + «بدون بند» only |
| sponsorable lines under a sensitive root, anywhere in Finance (waiting list, wizard, details, «بلا كافل» count) | `Inventory.Beneficiaries.Members.Health`, else excluded |
| sponsor page without money (`/sponsors/{id}` row) | `Inventory.Suppliers.View` or `Finance.Sponsorships.View` (money null without View) |
| household «بنود الكفالة» read | `Inventory.Beneficiaries.View` (coverage amounts shown only with `Finance.Sponsorships.View`) |

## S0 INVENTORY (installment readers/writers)
Rule: a writer of installments/allocations is legacy-only (runs only for Model 1); a reader that aggregates to totals / late / this month / dues / badges / reports moves to the monthly model (covers both kinds of row: Model 2 from the monthly rules, Model 1 as before, with the legacy notice S2).

### API
| file / endpoint / runner | today | after |
|---|---|---|
| Finance.Domain/Sponsorships/SponsorshipInstallment.cs, SponsorshipAllocation.cs, SponsorshipScheduleBuilder.cs | installment rows, allocations, schedule | legacy-only (kept, read-only for Model 2) |
| Finance.Domain/Sponsorships/SponsorshipMath.cs | allocator, totals, IsOverdue, ThisMonthStatus | allocator legacy-only; ThisMonthStatus for Model 2 from `SponsorMonthRules` |
| Finance.Application/Features/Sponsorships/SponsorshipLedger.cs | Lock/Plan/Apply/Unallocate | legacy-only; refuses Model 2 (M4) |
| Finance.Application/Features/Sponsorships/SponsorshipCommands.cs (create/update/activate/amend/suspend/resume/cancel/complete) | installment writers | Model 1 path unchanged; Model 2 = month-based commands (create Model 2, amend/pause/resume/end/cancel) |
| Finance.Application/Features/Sponsorships/SponsorshipPayments.cs `POST /sponsorships/{id}/payments` | legacy payment | refuses Model 2 (409 `Sponsorship.ModelMonthly`); Model 2 pays via `POST /sponsors/{id}/payments` |
| Finance.Application/Features/Transactions/TransactionApproval.cs | Plan/Extend/Apply/Unallocate hooks | skip when the sponsorship is Model 2 (M4) |
| Finance.Infrastructure/Sponsorships/SponsorshipScheduleExtender.cs, SponsorshipScheduleJob.cs | extends open-ended schedules | legacy-only; job filters Model = 1 (M4) |
| Finance.Application/Features/Sponsorships/GetSponsorships.cs (list, detail, family/sponsor lists) | totals + ThisMonthStatus from installments | Model 2 rows: monthly fields + ThisMonthStatus from `SponsorMonthRules`; detail schedule legacy-only |
| Finance.Application/Features/Sponsorships/SponsorshipReporting.cs (`SponsorDueBuilder`, `SponsorshipOwed`) | dues from installments | legacy-only (feeds R-S1/R-S2 for Model 1); the dashboard is replaced by `SponsorMonthReadModel` |
| Finance.Application/Features/Sponsorships/SponsorshipDashboard.cs `GET /sponsorships/dashboard` | old «لوحة الكفالات» | legacy-only (route kept for old links/reports); the web uses `/sponsorships/month` |
| Finance.Application/Features/Sponsorships/SponsorsList.cs `/sponsors`, `/facets`, `/sponsors/{id}/dues` | money from installments | `/sponsors` money from the monthly model (current month), `/dues` legacy-only |
| Finance.Application/Features/Reports/SponsorshipReports.cs, OperationalReports.cs (R-S1..S4, overdue-aging, sponsorships report, finance dashboard overdue) + FinanceReportCsv | installment reports + CSV | legacy-only reports kept (column order unchanged); new monthly columns appended where a monthly figure exists (S5) |
| Finance.Infrastructure/Beneficiaries/FinanceFamilySponsorshipReader.cs | Active count per family | extended: `CoverageAsync`, `ActiveForFamiliesAsync` |
| Finance discovery (search), FamilyHandlers (retarget), usage probes | sponsorship rows only | unchanged |
| Kitchen GetSponsorKitchenSummary, family dossier export | no installment read | n/a |
| scripts/kproof/sql/fin_sponsorship_check.sql (+ deploy copy) | legacy invariant | legacy-only; new `spm_check.sql` beside it |
| kproof runners bs, csv1, fin5, fin8, fin9, fin10, finlib, rd2, rv6, fin12 | installment proofs | legacy-only (they create Model 1 rows through the legacy endpoints, still supported) |

### Web
| file | today | after |
|---|---|---|
| data/finance/models/sponsorship.model.ts, sponsorships-api.service.ts | installments, totals, thisMonthStatus | + monthly fields; InstallmentItem legacy-only |
| data/sponsors/sponsors-api.service.ts | `/sponsors`, `/dues` | + `/sponsors/{id}`, `/month`, `/months`, `/ledger`, payments, apply-balance |
| features/finance/sponsorships/dashboard/sponsorship-dashboard.* | old dashboard | replaced by the monthly «لوحة الكفالات» |
| features/finance/sponsorships/sponsorships-page.*, sponsorship-drawer.*, sponsorship-form.ts, sponsorship-view.ts | list/detail/form | list columns monthly; Model 2 form; legacy rows read-only installments |
| features/sponsors/profile/sponsor-profile-page.* | `/dues`, name-search money, per-sponsorship gets | «الشهر», «الأشهر السابقة», «حركة الرصيد» (F1/F2) |
| features/sponsors/list/sponsors-list.* | late/advance money | monthly money from `/sponsors` |
| features/beneficiaries/profile/sponsorships-tab.ts | totals.received/overdue | monthly columns + «+ اختيار كافل» |
| features/finance/reports/finance-report-registry.ts | R-S1..S4 | legacy-only (kept) |
| features/finance/dashboard/finance-dashboard-page.ts, data/finance/finance-badge-sources.ts (`fOver`) | overdue installments | legacy-only (Model 1 only, counts stay correct for legacy rows) |
| util/sponsorship-month.ts | thisMonthStatus words | + monthly sponsor status pill words |
| features/suppliers/drawer/supplier-sponsorships.ts | totals | unchanged (vendor screen, reads list) |
| e2e bsw5a, bsw5b, w10, w11, fu1, d7, rd2-r6, rd2-z, famw3, bsw4, rd2-shots | installment UI proofs | re-run at Z; selector changes listed |

## DECISIONS
| id | decision | why / where |
|---|---|---|
| D-1 | Branch `claude/sponsorship-monthly` in both repos, cut from master. | PRs #23/#38 are merged; master contains `claude/ecstatic-darwin-eei3h0`. |
| D-2 | Sponsor-payment marker: new column `fin.FinancialTransactions.IsSponsorPayment bool default false` (filtered index on SourceSupplierId). A new payment = `NewIncome(source = sponsor, SponsorshipId = null, category «كفالات»)` + marker, submitted PendingApproval (existing workflow). | Legacy sponsorship incomes already set `SourceSupplierId` = sponsor (`SponsorshipPayments.cs:88`); a boolean is explicit and needs no category change. |
| D-3 | Credits count at read time: a credit counts when not cancelled and (Source ≠ Payment, or its tx is Approved with no approved reversal). Pending = PendingApproval sponsor payments. Balance = Σ counted sponsor payments − Σ counted credits. No approval hook. | One rule, no ledger writes; a reversal "reverses" its credit automatically. |
| D-4 | Payment gate = `Finance.Sponsorships.RecordPayment` (existing); apply-balance and credit cancel = Manage. No new permission. | M6. |
| D-5 | (DEVIATION DV-1) amount history table `fin.SponsorshipAmounts(SponsorshipId, FromMonth, Amount)`. | «تعديل المبلغ from a month» must keep earlier months' required. |
| D-6 | Model-2 rows fill the legacy NOT NULL columns (Amount = MonthlyAmount, Month×1, Preset Monthly, StartDate = StartMonth, EndDate = last day of EndMonth). | Old readers never crash. |
| D-7 | Model-2 lifecycle: create → Active at once; pause(fromMonth) → pause row + Suspended; resume(month) → pause.ToMonth = month−1, Active; end(lastMonth) → EndMonth + Completed; cancel(reason, lastMonth) → EndMonth + Cancelled. `IsActiveIn(month)` uses months, amounts and pauses only. | Plan §1, §4.3. |
| D-8 (M1) | «مكفول» = `NeedLineStatus.InProgress` (still open), shown «مكفول» on sponsorable lines; مفتوح = Open, انتظار = Waiting, ملغى = Cancelled. `CheckAsync` accepts Open/Waiting/InProgress, refuses Fulfilled/Cancelled. The `SponsorshipNeedSponsored` handler moves only Open/Waiting → InProgress. A sponsorship line = Frequency Monthly, Quantity 1, UnitCost = monthly amount. `IsSponsorable` lives on root categories (rules live on the root). | Owner M1: closed lines drop out of MonthlyCost and would block a 2nd sponsor (§9 step 2). |
| D-9 | Cross-module writes. (a) inline new need: two requests from the web (POST the need line, saved Waiting; then the sponsorship with `needLineId`); on a sponsorship failure the wizard keeps the created line id (a retry never duplicates) and maps the error to its step; the line stays as a Waiting need (BR-007). (b) S1: `markNeedSponsored` → `SponsorshipNeedSponsored(EventId, OccurredAtUtc, NeedLineId, FamilyId, SponsorshipId, SponsorshipNumber)` in `Beneficiaries.Contracts/Events`, enqueued in the sponsorship's transaction; idempotent inbox handler (M1 rule) writes a FamilyEvent «كُفل البند عبر KF_…». The web re-reads after save. | No contract-write pattern exists; CLAUDE.md: cross-module writes = outbox events. Outbox is nudged after commit, so it lands within ~1 s. |
| D-10 | Tests: no API test project (CLAUDE.md "No tests"); rules proved by the kproof runner `spm` (API `scripts/kproof/proofs/spm.mjs`) + web unit specs for pure helpers + e2e `e2e/cloud/spm-*.mjs`. | |
| D-11 (S4) | "Today" = `OrganizationCalendar.Today` (Africa/Cairo). The month reads accept `?today=` in Development only (DevClock), so the runner proves the 19th/21st and 20th 23:30 Cairo. | Never UTC. |
| D-12 | Fund scope: sponsorships by FundId; payments by the tx fund; credits store FundId (payment's fund; a balance credit takes the fund of the sponsor's latest counted payment, else General). All reads through `ApplyFundScope`. | |
| D-13 (S8) | «بلا كافل» and waiting counts follow the Health rule; households counted org-wide (counts only), money fund-scoped. | Owner S8. |
| D-14 (M3) | Split/balance limits: available(month) = required − (counted + pending credits); a credit on a rejected or cancelled payment is void (frees the month). Pending shown «قيد الاعتماد». | Owner M3. |
| D-15 (M4) | Every legacy allocation path refuses/skips Model 2. Legacy sponsorship incomes still PendingApproval at cutover: `IsSponsorPayment = true`, no credit; approved later → land in the balance. Count/amount in the migration report. | Owner M4. |
| D-16 (M5) | Conversion caps each sponsor-month credit at that month's required; the excess stays in the balance (no credit row). KPI «المدفوع» = Σ per sponsor min(paid, required). Capped months reported. | Owner M5. |
| D-17 (M2) | The conversion migration checks itself in its transaction (per sponsor old collected vs Σ credits + balance); any difference ≠ 0 → RAISE EXCEPTION with counts only, nothing converted. `scripts/spm/dry-run.sh` takes `DB=…`. | Owner M2. |
| D-18 (S2) | Model-1 rows left after conversion: dashboard + sponsor details show «n كفالات بنظام قديم غير محسوبة في الشهر» linking to the Finance list filtered `model=1`. | Owner S2. |
| D-19 (S3) | Health proofs and the acceptance walk use a dev-only role made at runtime by `scripts/spm/dev-role.sh` (Beneficiaries View/Update + Finance.Sponsorships.View/Manage, no Members.Health). Never a migration or committed grant. | Owner S3. |
| D-20 (S5) | The generic transaction editor refuses amount/source edits on `IsSponsorPayment` transactions: 409 `Finance.SponsorPaymentLocked` «تُعدَّل دفعات الكفلاء من لوحة الكفالات»; reject or reverse and record again. | Owner S5. |
| D-21 (S6) | eslint boundaries forbid feature → feature imports (checked at S0). The household page opens Finance forms through route presets (`/finance/sponsorships?tab=dashboard&addHousehold=1&familyId=&needLineId=`, `?tab=sponsorships&new=1&familyId=&needLineId=`); the need dialogs live in `features/beneficiaries`. | Owner S6, R5-9 precedent. |
| D-22 (S7) | The fixed-command-count proof runs on a quiet API (no e2e in parallel); both counts quoted. | Owner S7. |
| D-23 | Payment month part uses `available` from the row (required − counted − pending); the API re-checks (M3). | One rule, server decides. |
| D-24 | Grace days for «متأخر» = the existing per-sponsor `SponsorSettings.GraceDays`, else the global `Finance.SponsorshipGraceDays` (seeded 0 by BS-A9); the plan's "default 10" is not imposed by rewriting the setting. | No settings rewrite; the owner can set 10 in Finance settings. Recorded as OPEN QUESTION Q1. |
| D-25 | The `SponsorshipNeedSponsored` inbox handler lives in Beneficiaries.Application (it needs the need-write helpers); the module scans that assembly with a second `AddModuleIntegrationEvents` call. | The registration decorates only its own scan (safe twice). |
| D-26 | «تغيير الحالة» to Waiting/Cancelled sends the fixed note «تغيير يدوي من بنود الكفالة» (the existing API requires a note ≥ 3 chars); the dialog has radios only (UI spec). | No API rule change. |
| D-27 | Dev-only clock: `?today=` / `?now=` honoured in Development only. | S4/R9 proofs (D-11). |
| D-28 | The F1 row (`SponsorListItem`) appends address, tax number and notes, so the sponsor dialog edits from that one row (agent B found that `PUT /api/suppliers` replaces every field). | F1: no suppliers-list read at all. |

## DEVIATIONS
| id | deviation | why |
|---|---|---|
| DV-1 | `fin.SponsorshipAmounts` (amount history) added beyond plan §5. | Amend from a month (D-5). |
| DV-2 | The «كُفل البند عبر SPN_…» trail is the line's status note + its audit row, not a FamilyEvent. | `ben.FamilyEvents` kinds are restructure-only (DB CHECK + insert-only); a new kind would need a schema change for a note. |
| DV-3 | Sponsorship numbers stay `SPN_…` (the existing sequence); the spec's «KF_…» is read as "the sponsorship number". | Renumbering existing sponsorships would rewrite data; one sequence for both models. |
| DV-4 | Plan code `SponsorIsVendor` is the existing `Sponsorship.SponsorNotDonor` (same meaning, already mapped in the web). | No second code for one rule. |
| DV-5 | Model-2 lifecycle reuses the existing routes (`/amend`, `/suspend` = pause, `/resume?month=`, `/cancel?lastMonth=`, `/complete` + new alias `/end?lastMonth=`). | Same routes and gates (plan §4.3 "same routes"); legacy bodies unchanged. |

## BLOCKERS
| error | attempts | files | skipped |
|---|---|---|---|

## SELECTOR / LABEL CHANGES
| old | new | file |
|---|---|---|
| CSV header ends with «تاريخ البدء,تاريخ الانتهاء,مفتوحة» | the three at positions 11-13, then «المبلغ الشهري (نظام الشهر)», «كفالات نظام الشهر» | API scripts/kproof/proofs/bs.mjs (A8.4) |
| role-claims invariant over every Beneficiaries.Update role | skips the runtime dev role `SPM-DEV-SocialWorker` (no Health on purpose) | API scripts/kproof/proofs/fam.mjs (A2.1) |
| sponsor dialog empty save «الهاتف مطلوب» | no phone error; hint «يفضل إضافة رقم للتواصل» (F3) | e2e/cloud/rd2-r6.mjs |
| sponsor tabs dues / payments / history | month / months / ledger (F2; old ids redirect) | e2e/cloud/rd2-r6.mjs |
| `/api/finance/sponsorships/dashboard` + `current-required` | `/api/finance/sponsorships/month` + `[data-kpi="required"]` | e2e/cloud/rd2-r6.mjs |
| «لمن: الأسرة» | «لمن: المستفيد» (F4) | e2e/cloud/fcw2.mjs |
| bsw5a, bsw5b, famw3, fu1, w10 | retired (they drove the replaced installment form / dashboard / tiles); successors spm-w1/w2/z + API spm 10/17 | e2e/cloud/*.mjs (exit 0 unless AMS_RUN_RETIRED=1) |

## OPEN QUESTIONS
| # | question | default used |
|---|---|---|
| Q1 | Plan §2 says grace "default 10"; the existing global default is 0 (BS-A9 D1a). | Kept the existing setting (0); set `Finance.SponsorshipGraceDays` = 10 in Finance settings if wanted. |
| Q3 | A converted (Model 2) sponsorship keeps its old installments in the drawer's schedule tab (read-only history); the legacy payment form is hidden. | Kept as history (plan §7.4). |
| Q2 | UI spec «BEN_ · village» in the wizard search: the finance household lookup returns name + number only. | Number shown; village shown where the API returns it (sponsorship needs lines carry `villageNameAr`). |
