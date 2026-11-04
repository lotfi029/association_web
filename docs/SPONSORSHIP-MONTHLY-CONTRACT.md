# SPM API contract (frozen at S2) — web ↔ API

Wire types: `src/app/data/finance/models/sponsor-month.model.ts`, `src/app/data/beneficiaries/models/sponsorship-need.model.ts`.
Clients: `data/finance/sponsor-month-api.service.ts` (`SponsorMonthApiService`), `data/beneficiaries/sponsorship-needs-api.service.ts`.
Months travel as ISO dates (first of the month, `2026-11-01`); `ams-field kind="month"` gives `YYYY-MM` → append `-01`.

| route | permission | body / params → answer |
|---|---|---|
| GET `/api/finance/sponsorships/month` | Finance.Sponsorships.View | `?month&fundId` → `SponsorMonthDashboard` |
| GET `/api/finance/sponsorships/month/sponsors` | View | `?month&fundId&search&status(Paid/Partial/Unpaid)&sort(remaining/required/name)&page(1-based)&pageSize` → `SponsorMonthRow[]` + `X-Total-Count`; each row in its own shown month unless `month` |
| GET `/api/finance/sponsors/{id}` | Suppliers.View OR Sponsorships.View | → one `SponsorListItem` (F1; money null without View) |
| GET `/api/finance/sponsors/{id}/month` | View | `?month` → `SponsorMonthDetail` (sponsor row, households, the month's credits) |
| GET `/api/finance/sponsors/{id}/months` | View | `?take=12` → `SponsorPastMonth[]` (months before the current, newest first) |
| GET `/api/finance/sponsors/{id}/ledger` | View | `?page&pageSize` → `SponsorLedgerLine[]` + `X-Total-Count` (newest first) |
| POST `/api/finance/sponsors/{id}/payments` | Finance.Sponsorships.RecordPayment | `SponsorPaymentRequest` → 201 `SponsorPaymentResult` |
| POST `/api/finance/sponsors/{id}/apply-balance` | Manage | `{month, amount, fundId?}` → 201 `{id}` |
| POST `/api/finance/sponsor-credits/{id}/cancel` | Manage | → 204 |
| POST `/api/finance/sponsorships` with `"model": 2` | Manage | `CreateMonthlySponsorshipRequest` → 201 `{id, number}` |
| POST `/api/finance/sponsorships/{id}/amend` | Manage | `{amount, effectiveDate: <month>, makeOpenEnded: null}` |
| POST `/api/finance/sponsorships/{id}/suspend` | Manage | `{fromDate: <month>}` (= «إيقاف مؤقت») |
| POST `/api/finance/sponsorships/{id}/resume?month=` | Manage | `{}` |
| POST `/api/finance/sponsorships/{id}/end?lastMonth=` | Manage | `{reason, waiveRemaining:false}` |
| POST `/api/finance/sponsorships/{id}/cancel?lastMonth=` | Manage | `{reason}` |
| GET `/api/finance/sponsorship-needs/waiting` | View | `?page&pageSize` → `WaitingSponsorshipNeed[]` + `X-Total-Count` |
| GET `/api/finance/sponsorship-needs/family/{familyId}` | View | → `FamilySponsorshipLine[]` `{lineId, beneficiaryId, beneficiaryNameAr, categoryId, categoryNameAr, needAmount, covered, uncovered, status, priority, since}` |
| GET `/api/finance/sponsorship-needs/waiting-counts?familyIds=a,b` | View | → `{ [familyId]: count }` |
| GET `/api/families/{id}/sponsorship-needs` | Inventory.Beneficiaries.View | → `FamilySponsorshipNeed[]` (money null without Finance view) |
| POST `/api/families/{id}/sponsorship-needs` | Inventory.Beneficiaries.Update | `{categoryId, beneficiaryId, monthlyAmount, priority}` → 201 (saved «انتظار») |
| POST `/api/need-lines/{id}/status` (existing) | Inventory.Beneficiaries.Update | `{status: Open/Waiting/InProgress/Cancelled, note}`; Waiting/Cancelled need a note ≥ 3 → the web sends «تغيير يدوي من بنود الكفالة» (D-26) |
| GET `/api/need-categories/tree` (existing) | Settings.View | nodes carry `isSponsorable` (roots); PUT/POST accept `isSponsorable` |
| Finance setting `Finance.Sponsorships.MonthSwitchDay` | Settings.Update | int 1–28, default 20 |

Need status words on sponsorship lines: Open «مفتوح» · Waiting «انتظار» · InProgress «مكفول» · Fulfilled «تم» · Cancelled «ملغى».
Legacy rows: `SponsorshipSummary` of a converted/new Monthly sponsorship has `preset: Monthly`; legacy rows are those whose installments
exist and that are not Monthly — the list item gains `model` (1/2) in S4 (API).

Error codes (map to fields/steps): `Sponsorship.AmountExceedsRemaining` (monthAmount), `Sponsorship.AmountExceedsPayment` (monthAmount),
`Sponsorship.AmountExceedsBalance` (amount), `Sponsorship.NeedNotInFamily` / `NeedNotSponsorable` / `NeedClosed` (need line, step 2),
`Sponsorship.SponsorNotDonor` / `SponsorInactive` (sponsor, step 1), `Sponsorship.BeneficiaryInactive` (household, step 1),
`Sponsorship.MemberNotInFamily` / `MemberInactive` (person), `Sponsorship.MonthBeforeStart` (month), `Sponsorship.ModelMonthly`,
`Sponsorship.CreditCancelled`, `Sponsorship.CreditNotFound`, `Finance.FutureDate` (date), `Finance.AccountInactive` / `FundInactive` (account),
`Need.NotSponsorable` (category). Every server `detail` is Arabic — show it as is.
