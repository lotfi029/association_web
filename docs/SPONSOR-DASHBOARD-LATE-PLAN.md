# Plan: review fixes + sponsorship late rule, dashboard and reports (BS-A8/9 API in ONE session, BS-W5b web)

**Repos and branches:**
- `accosiation_api`: branch `ben-sponsor-changes` (PR #30). **BS-A8 (the code-review fixes, §2.0) and BS-A9 (§2.1–2.4) run in ONE session**;
- `association_web`: branch `ben-sponsor-changes-web`, as part of BS-W5.

BS is not in production yet, so this changes the BS-A5 rules before release. No production data needs migrating.

## 0. The owner's decisions (2026-10-17, confirmed in Q&A)

| # | Owner's words | Rule |
|---|---|---|
| D1 | "Late only if the month started and the sponsor didn't pay" | An installment is **late** (متأخر) only when **its period has started** and it is **not fully paid**. A future month is never late. A month that is paid, including **paid in advance**, is never late. |
| D2 | Dashboard: "money expended in the last month" (confirmed: **show both**) | For the previous calendar month, side by side:<br>• **paid out** to sponsored beneficiaries;<br>• **collected** from sponsors. |
| D3 | Dashboard: "required money for the current running month" | **Required this month:** Σ of the installments due in the current calendar month, with collected and remaining. |
| D4 | Dashboard: "total expended for a duration I choose; default from the beginning of the year" (show both) | **Paid out** and **collected** in the range, defaulting to 1 January of this year → today. |
| D5 | "Create reports on these topics" | Four reports, each with CSV (§2.3). |
| D7 | "Keep the money in the account; the admin pays the beneficiaries" (confirmed) | Money **always** stays in the account. Allocating a payment to months is bookkeeping only, for the month status. Nothing is ever paid to a beneficiary automatically: payouts stay manual (an expense, or the payout batch) and go through approval. |
| D6 | "More than one sponsor: the metric in general, and list the sponsors with the required money" | The dashboard shows the **totals across all sponsorships**, plus a **table of sponsors**: what each one owes this month, has paid, has left, and has late from earlier months. |

### What D1 changes in BS-A5

For a sponsor who pays ahead to show as **not late**, the money has to reach the future months. So BS-A5's rule "a payment pays only the months that have started" is **replaced** by:

> **A payment pays the oldest unpaid installments first (FIFO by due date), started months first and then the coming months (an advance payment).** Only money beyond the whole generated schedule stays as plain income.

**Example** (1,000 a month, paid on 5 March):

| Payment | Result | Late? |
|---|---|---|
| 1,000 | March paid | Nothing |
| 6,000 | March … August paid | Nothing, until September starts unpaid |
| 600 | March 600 / 1,000 | March, from its start (+ grace days, see D1a) |
| Nothing paid | — | March (started); April isn't late until 1 April |

**D1a, grace days (confirmed: late from day 1):**
- **Rule:** the global grace default goes **7 → 0**, so a month is late from its first day.
- **Migration:** it updates the global setting only if it is still the seeded 7.
- **Per sponsor:** an administrator can still give one sponsor some grace.

**D1b, open-ended sponsorships:**
- The rolling schedule only reaches 12 months ahead.
- When a payment's leftover is larger than the generated rows, approval **generates more rows ahead to absorb it**, up to **60 periods ahead** and the 600-row cap.
- Only what remains beyond that stays as income.

## 1. Definitions (one place, used by the dashboard and the reports)

| Term | Definition |
|---|---|
| **Current month** | The calendar month of today (Cairo): `monthStart` = the 1st, `monthEnd` = the last day. |
| **Due in a month** | Installments with `DueDate` in that month and state Open (Suspended, Cancelled and Waived are excluded). It covers every preset: a weekly sponsorship has 4–5 rows in a month, a quarterly one only in the month its quarter starts. |
| **Required (month)** | Σ `ExpectedAmount` of the installments due in the month. |
| **Collected (month)** | Σ `PaidAmount` on those same installments, **advance payments included**. |
| **Remaining (month)** | Required − Collected. |
| **Late (arrears)** | Σ (Expected − Paid) of Open installments with `DueDate + grace <= today`. In the sponsor table it is split into **this month** and **earlier months**. |
| **Paid out** | Approved expenses whose payee is a beneficiary with at least one non-Draft sponsorship, minus their approved reversals, by document date (unchanged from BS-A5). |
| **Collected (range)** | Approved incomes with `SponsorshipId`, minus their approved reversals, by document date (BS-A5's `totalCollected`). |
| **Fund scope** | Every figure respects the caller's funds. `fundId` narrows it, and an out-of-scope fund → 404. |

---

## 2. Backend: one session, BS-A8 + BS-A9

### 2.0 Code-review fixes (from `BS-API-IMPLEMENTATION-REVIEW.md` v2)

H1 is decided by §0 and done in §2.1. L-B (the dashboard cards) disappears, because §2.2 replaces the cards. The rest:

| # | Fix | Proof |
|---|---|---|
| **M5** | **`SponsorshipScheduleJob`:**<br>• a `try/catch` around **each** `ExtendOneAsync`: log the id and the error, then continue;<br>• `LogRun` gets a failures count;<br>• if any failed, the next run is within `Finance:SponsorshipScheduleJobRetryMinutes` (default 5), not 24 h. | Force one candidate to throw (a test-only hook under the fast-job flag, or a broken row on dev, rolled back after). Every other candidate is extended, and the failed one is retried on the next cycle. |
| **M3** | **The usage probes return the cancelled share too.** The `InUse` detail reads «كفالات: 2 (منها 1 ملغاة)». The rule is unchanged: every status blocks.<br>Cancelled means: Sponsorship Cancelled; transaction Cancelled or Rejected; distribution, return and meal line Cancelled. | An inactive beneficiary whose only link is a cancelled sponsorship → 409 with that text. |
| **L-A** | **Upload vs delete:**<br>• the attachment upload takes the **shared** `BeneficiaryLinkLock` (`AcquireSharedXactAsync`, no active check) before `AttachmentLock`;<br>• the file commit happens after the transaction commits (the endpoint, like remove), not inside the handler. | Hold the exclusive key in psql for 3 s. The upload waits, then gets 201, or 404 if the delete went first, never a 500. |
| **L6** | The sponsorships CSV gets start date, end date (dd/MM/yyyy) and «مفتوحة» columns. | CSV header and one row quoted. |
| L3 | *Optional, only if it is small:* the same 413 handling on the Hr and Finance upload routes. | 11 MB → 413 with a code. |
| **M1** | **Release checklist** (`deploy/` or README):<br>1. production `pg_dump -Fc`, plus a `\copy (Id, BeneficiaryNumber, FullNameEn)` to CSV with the row count quoted, **before** migrating;<br>2. deploy with web BS-W0b, W1…W5;<br>3. after the merge: `DROP SCHEMA bs_snap CASCADE` on dev, and delete the scratchpad dumps and the CSV. | The file quoted. |

### 2.1 Allocation and the late rule (D1)

**Allocation, FIFO including advance:**
- **`SponsorshipAllocator.Allocate`:** remove the `PeriodStart <= asOf` filter, so the order is all Open installments with Remaining > 0, by `DueDate` then `SeqNo`. Keep the `asOf` parameter only for the existing future-date rule (400 `Finance.FutureDate`).
- **Open-ended (D1b):** in `TransactionApproval`, under the existing locks, if the plan leaves a leftover and the sponsorship is open-ended:
  1. call a new `SponsorshipScheduleExtender.ExtendToAbsorb(db, s, installments, leftover, maxAhead: 60)`;
  2. re-plan;
  3. the leftover after that stays income.

**Totals:**
- **`SponsorshipTotalsCalculator`:** for open-ended sponsorships, `Expected` and `DueToDate` still count started periods only, but **`Received` counts every installment's `PaidAmount`**, advance included. Today's code filters the rows first, which would hide advance money.
- **New field `Advance`:** = Σ Paid on installments whose period hasn't started. Show it on the sponsorship detail as «مدفوع مقدمًا».
- **`IsOverdue`:** Open, `PeriodStart <= today`, `DueDate + grace <= today`, `Paid < Expected`. A not-yet-started installment can never be overdue.
- **Grace (D1a):** a migration sets `Finance.SponsorshipGraceDays` to `0` where its value is still `7`.

**Checks and docs:**
- **`fin_sponsorship_check.sql`:** unchanged. A leftover beyond the schedule is still allowed.
- **CLAUDE.md `## BS`:** the allocation rule is replaced (FIFO with advance, D1b), and the BS-A5 line "a future period is never pre-paid" is removed.

### 2.2 Dashboard (D2, D3, D4, D6)

`GET /api/finance/sponsorships/dashboard?from&to&fundId`, permission `Finance.Sponsorships.View`.
- `from` defaults to **1 January of the current year** and `to` to **today**; `from > to` → 400.
- It **replaces** the BS-A5 shape. The web hasn't shipped it yet (BS-W5), so the contract diff goes in PROGRESS.

```jsonc
{
  "range": { "from": "2026-01-01", "to": "2026-10-17" },
  "paidOutInRange": 0,            // D4
  "collectedInRange": 0,
  "lastMonth": { "monthStart": "2026-09-01", "monthEnd": "2026-09-30", "paidOut": 0, "collected": 0 },   // D2 (both)
  "currentMonth": {                                                                          // D3
    "monthStart": "2026-10-01", "monthEnd": "2026-10-31",
    "required": 0, "collected": 0, "remaining": 0,
    "sponsorships": 0,            // with ≥ 1 installment due this month
    "sponsors": 0
  },
  "lateEarlierMonths": 0,         // arrears from installments due before monthStart
  "sponsors": [                   // D6, every sponsor with something due this month or late; sorted by totalDue desc
    {
      "sponsorSupplierId": "…", "sponsorNameAr": "مؤسسة عطايا الخيرية", "phone": "…",
      "sponsorships": 3,
      "requiredThisMonth": 900, "paidThisMonth": 300, "remainingThisMonth": 600,
      "lateEarlierMonths": 300,
      "totalDue": 900,            // remainingThisMonth + lateEarlierMonths
      "advance": 0,               // paid ahead for months not started
      "lastPaymentDate": "2026-09-05"
    }
  ],
  "sponsorsTotal": 0              // the list is capped at 20 here; the full list is report R-S2
}
```

**Rules:**
- **Names:** the sponsor's name and phone come from `ISupplierDirectory` in one batch call. No GUID is shown without a name.
- **Query count:** fixed, whatever the data size: one grouped query for the installments, one for the payments, one directory call.

### 2.3 Reports (D5): Finance reports hub, CSV in `dd/MM/yyyy`

| # | Report | Route | Filters (defaults) | Rows |
|---|---|---|---|---|
| R-S1 | «ملخص الكفالات الشهري» (monthly summary) | `GET /api/finance/reports/sponsorships/monthly` | `from` (1 Jan), `to` (today), `fundId` | One per month in the range: required, collected, remaining, late at month end, paid out, collected (cash in). A totals row. |
| R-S2 | «المطلوب من الكفلاء» (what sponsors owe) | `GET /api/finance/reports/sponsorships/sponsors-due` | `month` (current, `yyyy-MM`), `fundId`, `onlyWithDue` (true) | One per sponsor, with the dashboard's `sponsors[]` columns plus email; uncapped and paged. A totals row. |
| R-S3 | «مصروفات الكفالات» (paid out) | `GET /api/finance/reports/sponsorships/paid-out` | `from` (1 Jan), `to` (today), `fundId`, `beneficiaryId?` | One per expense: date, number, beneficiary, amount, category, account; plus subtotals per month and per beneficiary. Reversals shown as negative rows. |
| R-S4 | «الكفالات المتأخرة» (late sponsorships) | the existing `/reports/overdue-aging` | `fundId`, `sponsorId?` | The existing aging buckets, recomputed with the D1 rule; each row adds sponsor, phone, beneficiary, the late months (as dd/MM/yyyy dates) and the amount. |

**Every report:**
- `Finance.Reports.View`;
- CSV with `Finance.Reports.Export` (`?format=csv`), through `CsvFormat`;
- fund-scoped;
- set-based: no per-row query.

**Cross-check:** R-S1 for the current month must equal the dashboard's `currentMonth`, and its range totals must equal `paidOutInRange` and `collectedInRange`.

### 2.4 Proofs (`bs` runner, A9.x)

1. **D1, advance:** 1,000/month; pay 6,000 in month 1 → months 1–6 paid, overdue 0, `Advance` 5,000. Move the clock 2 months (or shift dates by SQL): still 0 late. At month 7, month 7 is late.
2. **D1, partial:** pay 600 in month 1 → month 1 late (grace 0) with 400 remaining; month 2 not late before it starts.
3. **D1b, open-ended:** pay 18 months' worth → 18 rows paid; the schedule grew past 12; nothing is left as income. Pay 70 months' worth → 60 ahead are paid and the rest stays income.
4. **Reversal:** reversing the 6,000 → every installment back to 0; `fin_sponsorship_check` 0 rows.
5. **Dashboard:**
   - defaults: `from` = 1 January, `to` = today;
   - `lastMonth.paidOut`, `lastMonth.collected`, `currentMonth` and `lateEarlierMonths` each equal SQL;
   - the `sponsors[]` row for a sponsor with 3 sponsorships equals SQL;
   - the sponsors are sorted by `totalDue`;
   - names are present.
6. **Reports:** R-S1, R-S2 and R-S3 totals equal the dashboard and SQL; each CSV has `dd/MM/yyyy` dates and no ISO date; an out-of-scope `fundId` → 404.
7. **Grace:** after the migration, the global grace is 0 where it was 7; a custom value stays.
8. **Regression:** an existing closed-ended sponsorship's schedule is unchanged; `bs` plus the full suite pass on dev and on a fresh database.

---

## 3. Frontend: BS-W5 addition (BS-W5b)

**Design reference:** the canvas «لوحة الكفالات – نموذج أولي», with two artboards: the dashboard, and a sponsorship's month statuses. Follow its layout, labels and statuses; the numbers in it are sample data.

**The sponsorship dashboard («لوحة الكفالات»):**
- **Filters:**
  - date range, defaulting to 1/1 → today;
  - fund.
- **Tiles (top row):**
  - «الشهر الماضي»: المصروف للمستفيدين and المحصّل من الكفلاء, side by side (with the month);
  - «المطلوب هذا الشهر», with collected and remaining and a progress bar;
  - «المتأخر من الشهور السابقة»;
  - «إجمالي المصروف في الفترة» and «إجمالي المحصّل في الفترة».
- **Sponsors table «الكفلاء – المطلوب»:**
  - columns: name, phone (call and WhatsApp links), number of sponsorships, required this month, paid, remaining, late earlier, total due, paid ahead, last payment;
  - sorted by total due;
  - «عرض الكل» opens report R-S2.
- **Sponsorship detail:**
  - «مدفوع مقدمًا»;
  - installments show «متأخر» only when they have started and are unpaid;
  - future months show «لم يبدأ» or «مدفوع مقدمًا».
- **Reports hub:**
  - the four reports, with their filters and CSV export;
  - dates as dd/mm/yyyy.

**Proof:**
- the tiles and table equal the API, and the API equals SQL (from A9.5);
- R-S2 «عرض الكل» opens with the same month;
- no ISO date or GUID on screen (`w12` sweep).

## 4. Order

```
API:  ONE session = BS-A8 (§2.0) + BS-A9 (§2.1–2.4), one commit → CI green → PR #30 stays draft
Web:  BS-W5 includes BS-W5b → BS-W6
Release: unchanged (R1): API and web together, after the production pg_dump and the FullNameEn CSV.
```

**Session rules:** one commit for the combined session (`BS-A8/A9: review fixes, late rule, sponsorship dashboard and reports`); the gates (build `-warnaserror`, format, NameEn guard, `check-resx` in both languages, readiness lock, lock-order check); push only after `bs` and the full suite pass on dev and fresh.
