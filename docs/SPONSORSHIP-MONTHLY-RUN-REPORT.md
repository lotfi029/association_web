# Sponsorships by month — run report

## Summary
Sponsorships now run on a manual monthly model:

- a «بند كفالة» on the household;
- a sponsorship with a monthly amount from a start month (Model 2);
- each sponsor's month (required, paid through month credits that count only when the payment is approved, remaining, balance) and the shown-month rule with switch day 20.

The installment model stays as read-only legacy (Model 1).

**What was built:**

- **API:** additive migrations, plus a self-checking conversion that converted 41 dev sponsorships with difference 0; the month reads and money writes; a runner `spm` that passes 17/17.
- **Web:** the new «لوحة الكفالات» (cards/table, details, waiting needs); the seven forms; the Finance list and month actions; the sponsor page «الشهر / الأشهر السابقة / حركة الرصيد» (F1–F3); the household «بنود الكفالة»; the settings; F4.

**PRs (draft):** web https://github.com/lotfi029/association_web/pull/24 · API https://github.com/lotfi029/association_api/pull/39. CI is green on both heads (API `release` failed once on the first commit's formatting and has been green since).

## Coverage R1–R14
| # | requirement | delivered | evidence |
|---|---|---|---|
| R1 | need on the household (person optional) | `IsSponsorable` roots; «+ بند كفالة» saved «انتظار»; `GET/POST /api/families/{id}/sponsorship-needs` | spm 11; spm-w3 (1440/390); spm-z 1 |
| R2 | need → sponsorship, amount editable | «تحويل إلى كفالة» (3 amount options, «مبلغ آخر»), `markNeedSponsored` → «مكفول» (InProgress, M1) | spm 11; spm-w1; spm-z 1 «مغطّى 1,200.00 ج.م. من 1,500.00 ج.م. 80%» |
| R3 | add a household to a sponsor from the dashboard | M6 wizard, 3 steps, inline new need, «n بانتظار كافل», starts at step 2 when preset | spm-w1; spm-z 2 «غير مغطّى 300.00 ج.م.» → 100 % |
| R4 | manage from Finance | the dashboard, the list (monthly columns, «سجل قديم», `?model=1`), the Monthly form, month actions | spm 10; rd2-r6 37/0; spm-z 9 |
| R5 | everything manual | no schedule for Model 2; the need status changes only through the checkbox | spm 12 (still «انتظار» without the checkbox; a payment changes nothing); spm 16 (the legacy route refuses Model 2) |
| R6 | payment split month / balance | one income + 0–1 credit; ≤ payment, ≤ available (M3); «خصم من الرصيد»; «إلغاء الحساب» | spm 5–9; spm-w1; spm-z 4, 6 |
| R7 | dashboard totals | 5 KPIs (المطلوب · المتاح = paid + balances · المتبقي · لهم كفلاء · بلا كافل + waiting count) | spm 3, 4 (= SQL, 2 months); spm-w2 (screen = Σ cards = API = SQL: 42,220 / 38,470) |
| R8 | card per sponsor | cards/table, status, balance, last payment, «قيد الاعتماد» | spm-w2 (43 cards = API rows); spm-z 4 |
| R9 | shown month rule | `SponsorMonthRules.Shown`, per sponsor and on the dashboard total; org-local date (S4) | spm 1 (19/21 × paid/unpaid), spm 2 (20th 23:30 Cairo); spm-z 5 |
| R10 | sponsor details | «التفاصيل» dialog = sponsor page «الشهر» | spm-z 7 (households total = المطلوب) |
| R11 | responsive | 390/768/1100/1440, 0 horizontal overflow | spm-w2 (8 screens × 4 widths); spm-w3; spm-z 10 |
| R12 | sponsorships stay in Finance | same routes and IA; the household page links through route presets (D-21) | spm-w3; rd2-r6 |
| R13 | forms / page size / terms | M6 wizard + M1 dialogs; page size 20; terms المستفيد/الفرد/العائل; F4 | gates below (forms 0, page-size 0, terms 0, date 0, hex 0) |
| R14 | existing data kept, difference 0 | `SPMMonthlyConvert` checks itself (M2), caps (M5), marks pending incomes (M4) | `docs/SPONSORSHIP-MONTHLY-MIGRATION.md`; convert-proof 7/7; dev conversion 41 rows, difference 0, legacy md5 unchanged |

## Phases
| phase | repo · commit | key proofs |
|---|---|---|
| S0 | web `c3d61af` (docs), state | baseline on master: fin5 + bs + fin9 66/67 (bs A6.1 environment); dry run difference 0 |
| S1 | api `902d43c` | convert-proof 7/7; dev conversion 41 rows, difference 0 |
| S2 | api `55739b9`, `72206bb`, `7206b4a`; web `d52fa46` | spm 16/16 → 17/17; quiet command count 26 = 26 |
| S3/S4 | web `41fb07a` (+ `f3447bd`) | spm-w1 60/0, spm-w2 48/0, spm-w3 65/0 |
| S5 | web `f3447bd`, `efa1637`; api `d10833b` | F4 check-terms twin check (positive control 1 hit); report CSV appends 2 columns |
| Z | web `bfe6986`…`86e64e9`; api `0b23d99`, `434d6af` | spm-z 51/0; regressions below |

## Migration
`docs/SPONSORSHIP-MONTHLY-MIGRATION.md`:

- **Result:** difference 0 for every sponsor (9); 3 Day/Week rows flagged (they stay Model 1); 0 roundings; 0 capped months and 0 pending incomes on seed data. `convert-proof` forces caps, pending incomes and a refusal (7/7).
- **Applied:** yes, on the dev database (41 converted, the migration's NOTICE «difference 0»). Legacy `SponsorshipInstallments` (364) and `SponsorshipAllocations` (127) are md5-identical before and after.
- **Validated on seed data only:** run `DB=<a production copy> scripts/spm/dry-run.sh` (API repo) before deploying.

## Rules proofs (runner spm)
| proof | result |
|---|---|
| 1 shown month 19/21 × paid/unpaid, per sponsor + dashboard | PASS |
| 2 20th 23:30 Cairo = day 20; 00:30 on the 21st = day 21 | PASS |
| 3 KPIs = Σ rows = SQL for 2 months | PASS |
| 4 المتاح = paid + balances; «بلا كافل» = SQL; waiting = SQL | PASS |
| 5 split limits + pending reservation (M3) | PASS |
| 6 a credit counts only after approval | PASS |
| 7 a rejected payment's credit is void | PASS |
| 8 reversal: the credit stops, the balance follows | PASS |
| 9 «خصم من الرصيد» / «إلغاء الحساب» | PASS |
| 10 pause / resume / end / amend by month | PASS |
| 11 coverage per line, a 2nd sponsor on an «مكفول» line (M1), NeedClosed / NeedNotInFamily | PASS |
| 12 the need status only through the checkbox | PASS |
| 13 redaction (Storekeeper) | PASS |
| 14 Health (dev role without Members.Health) | PASS |
| 15 fixed SQL command count, quiet API (S7) | PASS — pageSize 5 → 26, pageSize 50 → 26 |
| 16 the legacy route refuses Model 2 (M4) | PASS |
| 17 «الفرد»: MemberNotInFamily; stored and read back | PASS |

## Screens and responsive
Shots are in `docs/spm-shots/`, at 390 / 768 / 1100 / 1440:

- dashboard cards and table;
- details;
- each form;
- the Finance list;
- the sponsor page tabs;
- the household «بنود الكفالة»;
- the acceptance walk (`z-*`).

There is 0 horizontal overflow at every width checked (spm-w2: 8 screens × 4 widths; spm-w3; spm-z 10).

## Acceptance walk (plan §9)
`e2e/cloud/spm-z.mjs`: **51 steps, 0 failures**. Household BEN_0245 (KPROOF), today 03/11/2026.

| step | role | result (quoted) |
|---|---|---|
| 1 | Admin | «+ بند كفالة» 1,500 «انتظار» → «تحويل إلى كفالة» sponsor A «مبلغ آخر» 1,200 → «مكفول … مغطّى 1,200.00 ج.م. من 1,500.00 ج.م. 80% كفالات مرتبطة: SPN_000216 · KPROOF-SPMZ · 1,200.00 ج.م.» |
| 2 | Admin | wizard → sponsor B → BEN_0245 «1 بانتظار كافل» → step 2 «مغطّى 1,200.00 ج.م. · غير مغطّى 300.00 ج.م.», default «غير المغطّى من الاحتياج 300.00» → line «مغطّى 1,500.00 ج.م. من 1,500.00 ج.م. 100%» |
| 3 | Admin | «مستفيدون لهم كفلاء» 96 → 97, «مستفيدون بلا كافل» 1 → 0; the line no longer appears in «احتياجات بانتظار كافل» |
| 4 | Admin | «يُحسب لـنوفمبر 2026: 1,200.00 ج.م. · يُضاف للرصيد: 800.00 ج.م.»; before approval «قيد الاعتماد 2,000.00 ج.م.» with paid 0; after: «المطلوب منه 1,200.00 المدفوع 1,200.00 المتبقي 0.00 100% الرصيد 800.00»; «المتاح» 46,710 → 48,710 |
| 5 | Admin (API `?today=2026-11-21`) | A: «يُعرض ديسمبر 2026: نوفمبر 2026 مكتمل وتجاوزنا يوم 20»; B: «يبقى نوفمبر 2026: تجاوزنا يوم 20 لكن الشهر لم يكتمل»; dashboard: Stay (and Next once everyone paid — spm 1) |
| 6 | Admin | «خصم من الرصيد» 800 for December → A December «جزئي … المدفوع 800.00 المتبقي 400.00 67%» |
| 7 | Admin | «التفاصيل» = the card (1,200 / 1 / 1,200 / 0 / 0); table total «الإجمالي 1,200.00 ج.م.» = المطلوب |
| 8 | Accountant / dev social worker / Storekeeper | Accountant: dashboard and a payment (201). Social worker without Health: «بنود الكفالة» visible, no «علاج» name anywhere in the waiting list or dashboard («10 بند بانتظار كافل» vs Admin 21). Storekeeper: the dashboard URL goes to `/not-authorized`; `/sponsors` shows no «ج.م.» |
| 9 | Admin | legacy SPN_000067 opens «جدول الشهور» read-only («فبراير 2024 … متأخر»), with no month actions; migration report difference 0 |
| 10 | Admin @390 | 20 cards of 358 px at x = 16 (one per row), details as a bottom sheet, wizard full screen 390 × 844, overflow 0 |

## Regression
| check | result |
|---|---|
| ng lint | «All files pass linting.» |
| ng test | 81 files, 566 tests passed |
| ng build --configuration production | OK. Warnings: initial bundle 539.29 kB (538.89 before this run; 510 budget, pre-existing); `sponsorship-dashboard.scss` 4.88 kB style budget (new, warning) |
| gates | hex 0, date 0, NameEn 0, secret 0, terms 0 (27 keys, 0 enum-label twin hits), media ok, forms 0, page-size 0 |
| dotnet build -warnaserror, format, domain-throws, nameen, resx (0 missing), check-ledgers | all clean |
| API kproof (spm bs fam fc1 fc2 fc3 fcfix1 fcfix2 rd2 csv1 ex1 ex2 fin5 fin8 fin9 fin10 rv6) | 224/234, then re-runs after the fixes. Left: environment gaps only — bs A6.1 (no kitchen production order), fc1 1.5/1.9 (no pre-FamilyRenameV1 rows), rd2 10 (no 2,000-family seed), rv6 1 (only 7 newly paged lists have ≥ 2 rows in this DB). SPM-caused, fixed: bs A8.4 (column positions), rd2 8 (fixed count), fam A2.1 / bs A3.5 (dev role). ex2 needed dotnet on PATH (passes) |
| w12 all roles | **756 steps, 0 failures** (re-run). The first run had 3 failures, all the runtime dev role's English description on /roles; it is Arabic now |
| migrated web proofs | bsw0b/1/2/3/4, rd2-r3/r4/r5, exw1, fcw0/1, famw1/2, d7, w11: 0 failures. rd2-r6 37/0 and fcw2 57/0 after the label updates. bsw0: 1 pre-existing failure (transactions register date range; not touched by SPM). rd2-z: «عالية»+«القاهرة» has 0 rows in this DB (seed data). Retired (they drove the replaced installment UI): bsw5a, bsw5b, famw3, fu1, w10 |
| SPM web proofs | spm-w1 60/0, spm-w2 48/0, spm-w3 65/0, spm-z 51/0 |

## Decisions / Deviations / Blockers / Open questions
- **Decisions:** D-1 … D-28 (full text in the state file). The key ones:
  - D-2 sponsor-payment marker `IsSponsorPayment`;
  - D-3 credits counted on read;
  - D-8/M1 «مكفول» = InProgress;
  - D-9 inline need = two requests + an outbox event for the checkbox;
  - D-21 route presets;
  - M2–M5 conversion and limits;
  - S3 runtime dev role;
  - S7 fixed command count.
- **Deviations:**
  - DV-1 amount history table;
  - DV-2 the «كُفل البند» trail is the line note + audit, not a FamilyEvent;
  - DV-3 SPN_ numbers;
  - DV-4 SponsorNotDonor reused;
  - DV-5 the month actions reuse the existing routes;
  - five legacy web proofs retired (the UI they drove was replaced).
- **Blockers:** none.
- **Open questions:**
  - Q1: grace default — the plan says 10, the existing global setting is 0, kept;
  - Q2: village in the wizard's household search — the Finance lookup returns name + number only;
  - Q3: the drawer's legacy «المدفوعات» tab for a converted row (read-only history).
