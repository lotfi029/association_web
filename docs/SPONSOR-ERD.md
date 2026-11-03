# Sponsor (الكافل) and Sponsorship (الكفالة): ERD and table guide

**Source:**
- the API code at `fe3afe1`:
  - `Modules/Finance` (Sponsorships);
  - `Modules/Suppliers` (the sponsor itself);
  - `Modules/Beneficiaries`;
  - `Modules/Kitchen` (meal and season sponsors);
- `FINANCE-V2-RECOMMENDATIONS.md`, for the proposed P1 tables.

**Two parts:**
- **Part A:** what is built and running today;
- **Part B:** the P1 additions proposed in the v2 recommendations, not built yet. Every table there is marked *(proposed)*.

---

## 0. The idea in one paragraph

A **sponsor** «الكافل» is a donor: a person, an organisation or the government. The association has no separate sponsor table. A sponsor is a row in **Suppliers** whose type is not `Vendor`.

A sponsor can support the association in two ways:
1. **Money for a beneficiary** «كفالة»: a **Sponsorship** promises an amount every period. The system generates a **schedule of installments**. When the sponsor pays, the payment is an **income transaction** that, once approved, is **allocated** to the installments.
2. **The kitchen** «رعاية الوجبات / الموسم»: a sponsor can be attached to a **meal**, a **production order** (and through it to the **meal batch**), or to a whole **season** with a pledge.

Money only moves through approved transactions. A sponsorship and its schedule are **promises**: they never change a balance by themselves.

---

## Part A: As built

### A.1 ERD

```mermaid
erDiagram
    SUPPLIERS ||--o{ SPONSORSHIPS : "sponsors (SponsorSupplierId)"
    SUPPLIERS ||--o| SPONSOR_SETTINGS : "has settings (SupplierId = PK)"
    BENEFICIARIES ||--o{ SPONSORSHIPS : "is sponsored (BeneficiaryId)"
    FUNDS ||--o{ SPONSORSHIPS : "money goes to (FundId)"
    TRANSACTION_CATEGORIES ||--o{ SPONSORSHIPS : "income category (CategoryId)"
    SPONSORSHIPS ||--|{ SPONSORSHIP_INSTALLMENTS : "schedule"
    SPONSORSHIPS ||--o{ FINANCIAL_TRANSACTIONS : "payments / disbursements (SponsorshipId)"
    FINANCIAL_TRANSACTIONS ||--o{ SPONSORSHIP_ALLOCATIONS : "is allocated by"
    SPONSORSHIPS ||--o{ SPONSORSHIP_ALLOCATIONS : "receives"
    SPONSORSHIP_INSTALLMENTS ||--o{ SPONSORSHIP_ALLOCATIONS : "is paid by (null = credit)"
    FINANCIAL_TRANSACTIONS ||--o{ MONEY_LEDGER : "posts (on approval)"
    SUPPLIERS ||--o{ FINANCIAL_TRANSACTIONS : "source of income (SourceSupplierId)"
    BENEFICIARIES ||--o{ FINANCIAL_TRANSACTIONS : "payee (PayeeBeneficiaryId)"
    SUPPLIERS ||--o{ MEALS : "default meal sponsor"
    SUPPLIERS ||--o{ PRODUCTION_ORDERS : "order sponsor"
    PRODUCTION_ORDERS ||--|| MEAL_BATCHES : "produces (sponsor copied)"
    SUPPLIERS ||--o{ SEASON_SPONSORS : "sponsors a season"
    SEASONS ||--o{ SEASON_SPONSORS : "has sponsors"

    SUPPLIERS {
        uuid Id PK
        varchar NameAr
        tinyint SupplierType "1 Vendor 2 DonorIndividual 3 DonorOrganisation 4 Government 5 Other"
        varchar Phone
        varchar Email
        varchar ContactPerson
        bool IsActive
    }
    SPONSOR_SETTINGS {
        uuid SupplierId PK "= the sponsor"
        int GraceDays "0..365"
        tinyint OverpaymentPolicy "1 Reject 2 Credit"
        uuid ModifiedBy
        timestamp ModifiedAtUtc
    }
    SPONSORSHIPS {
        uuid Id PK
        varchar20 Number UK "SPN_"
        uuid SponsorSupplierId "sup (no FK)"
        uuid BeneficiaryId "ben (no FK)"
        uuid FundId FK
        uuid CategoryId FK
        numeric Amount "per installment, > 0"
        tinyint IntervalUnit "1 Day 2 Week 3 Month 4 Year"
        int IntervalCount "1..366"
        tinyint Preset "Weekly Monthly Quarterly SemiAnnual Yearly Custom"
        date StartDate
        date EndDate ">= StartDate"
        tinyint Status "1 Draft 2 Active 3 Suspended 4 Completed 5 Cancelled"
        varchar500 Purpose
        varchar1000 Notes
        uuid CreatedBy
        uuid ActivatedBy
        timestamp ActivatedAtUtc
        date SuspendedFrom
        timestamp CancelledAtUtc
        varchar500 CancelReason
        timestamp CompletedAtUtc
        varchar500 CompleteReason
    }
    SPONSORSHIP_INSTALLMENTS {
        uuid Id PK
        uuid SponsorshipId FK
        int SeqNo "UX with SponsorshipId"
        date PeriodStart
        date PeriodEnd
        date DueDate
        numeric ExpectedAmount "> 0"
        numeric PaidAmount "0..Expected"
        tinyint State "1 Open 2 Suspended 3 Cancelled 4 Waived"
    }
    SPONSORSHIP_ALLOCATIONS {
        uuid Id PK
        uuid TransactionId FK "the income"
        uuid SponsorshipId FK
        uuid InstallmentId FK "null = credit"
        numeric Amount "> 0"
        timestamp AllocatedAtUtc
        bool IsReversed
        uuid ReversedByTransactionId FK
        timestamp ReversedAtUtc
    }
    FINANCIAL_TRANSACTIONS {
        uuid Id PK
        varchar Number "INC_ EXP_ REV_"
        tinyint Type "Income Expense Transfer Adjustment Reversal"
        numeric Amount
        uuid AccountId FK
        uuid FundId FK
        uuid SourceSupplierId "income from a donor"
        uuid PayeeBeneficiaryId "expense to a beneficiary"
        uuid SponsorshipId FK
        tinyint Status "Draft Pending Approved Rejected Cancelled"
    }
    MONEY_LEDGER {
        uuid Id PK
        uuid TransactionId FK
        uuid AccountId FK
        uuid FundId FK
        numeric SignedAmount "insert-only"
    }
    BENEFICIARIES {
        uuid Id PK
        varchar BeneficiaryNumber
        varchar FullNameAr
        bool IsActive
    }
    FUNDS {
        uuid Id PK
        varchar NameAr
        tinyint Kind "General Kitchen Other"
    }
    TRANSACTION_CATEGORIES {
        uuid Id PK
        varchar NameAr "e.g. كفالات"
        tinyint Direction
    }
    MEALS {
        uuid Id PK
        uuid SponsorSupplierId "default sponsor"
    }
    PRODUCTION_ORDERS {
        uuid Id PK
        uuid SponsorSupplierId "overridable while open"
    }
    MEAL_BATCHES {
        uuid Id PK
        uuid SponsorSupplierId "copied at produce"
    }
    SEASONS {
        uuid Id PK
        uuid KitchenId
    }
    SEASON_SPONSORS {
        uuid Id PK
        uuid SeasonId FK
        uuid SupplierId "sup (no FK)"
        tinyint Role "1 Main 2 Meals 3 InKind 4 Cash 5 Other"
        varchar ContributionAr
        numeric PledgedAmount "informational"
        varchar Notes
        bool IsActive
    }
```

**Schema notes:**
- Suppliers live in `sup`, beneficiaries in `ben`, Finance in `fin`, Kitchen in `kit`.
- There are **no foreign keys across schemas.** `SponsorSupplierId`, `BeneficiaryId` and `SupplierId` are plain ids, checked when written through each module's *Directory* (read contract).
- Inside `fin`, foreign keys are real and `Restrict`, so nothing is deleted.

### A.2 The tables, one by one

#### 1. `sup.Suppliers`: the sponsor

| | |
|---|---|
| **What** | Every outside party the association deals with: shops it buys from (**Vendor**) and people or bodies that give (**DonorIndividual**, **DonorOrganisation**, **Government**, **Other**). |
| **Why** | Decision D-FIN-2: one directory of outside parties. The same donor can sponsor a child, give a general donation, sponsor a Ramadan season and fund a meal. One row gives one history. |
| **How to use** | • Create the sponsor in **Suppliers** with a non-Vendor type.<br>• **A Vendor can never be a sponsor** (`Sponsorship.SponsorNotDonor`), and an inactive one can't start a new sponsorship.<br>• Finance and Kitchen read it through `ISupplierDirectory`; they never write it. |

#### 2. `fin.SponsorSettings`: how this sponsor is treated

| | |
|---|---|
| **What** | One optional row per sponsor, keyed by the supplier id: **grace days** before an installment counts as late, and the **overpayment policy**. |
| **Why** | Sponsors behave differently. A company pays on the 10th each month (grace 10); a family pays when it can. One sponsor may overpay on purpose for months ahead. |
| **How to use** | • `GET/PUT /api/finance/sponsors/{supplierId}/settings`.<br>• No row means the defaults from Finance settings.<br>• **Reject:** a payment above what is still due is refused (409 `Sponsorship.Overpaid`).<br>• **Credit:** the excess is kept as **credit on that sponsorship** (an allocation with no installment) and is used on the next amend or resume. |

#### 3. `fin.Sponsorships`: the promise «الكفالة»

| | |
|---|---|
| **What** | «Sponsor S gives beneficiary B `Amount` every `IntervalCount × IntervalUnit`, from `StartDate` to `EndDate`, into fund F, under category C.» |
| **Why** | It is the contract the association follows up. It records who, for whom, how much, how often, which fund the money belongs to, and why (`Purpose`), and it gives the dues, the arrears and the reports. |
| **How to use** | • **Create** (Draft): `POST /api/finance/sponsorships`. Pick the sponsor, the beneficiary (must be active), the fund (default General), the category (default «كفالات»), the amount, a preset or a custom interval, and the dates. A Draft can be edited freely.<br>• **Activate:** generates the installment schedule (at most 600 installments) and records who activated it and when.<br>• **Amend** (Active only): change the amount or the end date. Future open installments are rebuilt; paid ones are untouched.<br>• **Suspend** from a date: future installments become Suspended, so they are no longer due. **Resume** reopens them, and any credit is applied.<br>• **Cancel** with a reason: unpaid future installments become Cancelled and the paid history stays. It is refused while a payment is still pending approval.<br>• **Complete** (by hand, with a reason, or automatically when everything is paid); **Reopen** brings a completed one back to Active.<br>• **Read:** list, detail, `GET /beneficiaries/{id}/sponsorships`, `GET /sponsors/{id}/sponsorships`. |
| **Rules** | `Amount > 0`, `EndDate ≥ StartDate`, `IntervalCount` 1–366 (all DB CHECKs). `Number` is unique (`SPN_`). Fund scope applies: a user without access to the fund gets 404. |

#### 4. `fin.SponsorshipInstallments`: the schedule «الأقساط»

| | |
|---|---|
| **What** | One row per period: the period start and end, the due date, the **expected** and **paid** amounts, and the state. |
| **Why** | It turns the promise into dated, checkable dues. It answers «what is due, what was paid, what is late» per month, per sponsor and per beneficiary. |
| **How to use** | • Never created by hand. It is built at **Activate** and rebuilt on **Amend**.<br>• `PaidAmount` is maintained **only by allocations**, never typed.<br>• The **displayed status** is computed, not stored:<br>&nbsp;&nbsp;– Unpaid: `Paid = 0`, not late;<br>&nbsp;&nbsp;– PartiallyPaid;<br>&nbsp;&nbsp;– Paid: `Paid = Expected`;<br>&nbsp;&nbsp;– **Overdue:** `DueDate + GraceDays < today` and not fully paid;<br>&nbsp;&nbsp;– plus the stored states Suspended, Cancelled and **Waived** (forgiven).<br>• Overdue and aging reports and the dashboard tile read this table. |
| **Rules** | `0 ≤ Paid ≤ Expected`, `Expected > 0` (CHECKs). `(SponsorshipId, SeqNo)` is unique. |

#### 5. `fin.SponsorshipAllocations`: which payment paid which installment

| | |
|---|---|
| **What** | A link row: «income transaction T paid X of installment I of sponsorship S». A row with **no installment** is **credit** (an overpayment kept under the Credit policy). |
| **Why** | One payment can cover several months (5,000 → five months of 1,000), and one month can be paid in pieces. Without this table you can't answer «this receipt paid which months?», and a reversal can't be undone precisely. |
| **How to use** | • Written **only when the income is approved**, **FIFO** over the open installments, oldest due first.<br>• Recording a payment: `POST /sponsorships/{id}/payments` (method, account, reference, one attachment). This creates a **Draft income** with `SponsorshipId`; it goes through normal approval, and only then is it allocated.<br>• **Reversal** of the income marks its allocations `IsReversed` (with the reversal transaction and the time) and lowers `PaidAmount` back. Rows are never deleted. |

#### 6. `fin.FinancialTransactions` (the sponsor-related part): the real money

| | |
|---|---|
| **What** | Every money document. For sponsors, four columns matter:<br>• `SponsorshipId`: this income (a sponsor payment) or expense (a payout to the beneficiary) belongs to a sponsorship;<br>• `SourceSupplierId`: the donor of an income, sponsorship or general;<br>• `PayeeBeneficiaryId`: an expense paid to a beneficiary;<br>• `Status`. |
| **Why** | Principle PR-46: **a sponsorship is not money until a payment is recorded and approved.** The transaction is the only thing that changes balances, through the insert-only `MoneyLedger`. |
| **How to use** | • A sponsor payment is an income with `SponsorshipId` (created by the payments endpoint).<br>• A payout to the sponsored person is an expense with `PayeeBeneficiaryId` and the same `SponsorshipId`. Today this is entered as a normal expense; a dedicated flow is in Part B.<br>• A general donation from the same donor is an income with `SourceSupplierId` and no `SponsorshipId`. |

#### 7. `fin.MoneyLedger`, `fin.Funds`, `fin.TransactionCategories`: context

- **`Funds`:** where the sponsorship money belongs (General, Kitchen, Zakat, …). The sponsorship's `FundId` becomes the fund of its payments.
- **`TransactionCategories`:** the income category («كفالات» is seeded and protected).
- **`MoneyLedger`:** one signed row per approved movement, insert-only. Balances are Σ ledger rows.

None of these are sponsor tables; they are listed only so the picture is complete.

#### 8. Kitchen: the meal sponsor «راعي الوجبة»

| Table / column | What | Why | How to use |
|---|---|---|---|
| `kit.Meals.SponsorSupplierId` | The usual sponsor of this meal. | Some meals are always funded by the same donor (e.g. Friday lunch). | Set on the meal (recipes page). It is the default for new production orders of that meal. |
| `kit.ProductionOrders.SponsorSupplierId` | Who sponsors **this** cooking. | A particular day can be sponsored by someone else. | Copied from the meal and **overridable while the order is open** (`SetProductionOrderSponsor`). |
| `kit.MealBatches.SponsorSupplierId` | The sponsor of the cooked batch. | Distribution and the sponsor reports must say «these meals were sponsored by X» even if the order later changes. | **Copied at Produce** and frozen. The Kitchen *sponsor reports* group by it. |
| `kit.SeasonSponsors` | A sponsor of a whole season (e.g. Ramadan), with a **role** (Main, Meals, InKind, Cash, Other), a description of the contribution and a **pledged amount**. | Seasons are often sponsored as a package; the board wants to see who backs each season. | Season page → sponsors. **The pledge is informational only:** it moves no money. Real money arrives as Finance income with `SourceSupplierId`. It can be deactivated, never deleted. |

### A.3 Life of a sponsorship, using the tables

```mermaid
sequenceDiagram
    actor ACC as Accountant
    actor FM as Finance Manager
    participant SP as Sponsorships
    participant IN as Installments
    participant TX as FinancialTransactions
    participant AL as Allocations
    participant LG as MoneyLedger
    ACC->>SP: Create (Draft): sponsor, beneficiary, fund, 1,000 / month, Jan–Dec
    ACC->>SP: Activate
    SP->>IN: 12 rows: Expected 1,000, Paid 0
    ACC->>TX: Record payment 3,000 (Draft income, SponsorshipId)
    FM->>TX: Approve
    TX->>LG: +3,000 to account/fund
    TX->>AL: FIFO: Jan 1,000, Feb 1,000, Mar 1,000
    AL->>IN: Paid = 1,000 for Jan, Feb and Mar
    Note over IN: April passes due + grace with Paid 0, so it shows as Overdue
    ACC->>TX: Expense 1,000 to the beneficiary (PayeeBeneficiaryId, SponsorshipId)
    FM->>TX: Approve, so the ledger gets −1,000
```

**Example readings:**
- *What does sponsor X still owe?* Σ `Expected − Paid` over open installments of X's active sponsorships.
- *Which months did receipt INC_000231 pay?* The `SponsorshipAllocations` rows with that `TransactionId` and `IsReversed = false`.
- *Who sponsored the meals distributed today?* `MealBatches.SponsorSupplierId` of the batches allocated to today's distributions.

---

## Part B: Proposed P1 additions *(not built)*

These come from `FINANCE-V2-RECOMMENDATIONS.md` §5.2–5.7. They close the "money after it is received" gaps without changing the money engine.

```mermaid
erDiagram
    SPONSORSHIP_TYPES ||--o{ SPONSORSHIPS : "TypeId (new column)"
    FUNDS ||--o{ SPONSORSHIP_TYPES : "DefaultFundId"
    TRANSACTION_CATEGORIES ||--o{ SPONSORSHIP_TYPES : "DefaultCategoryId"
    SUPPLIERS ||--o{ DONOR_CREDITS : "DonorSupplierId"
    FINANCIAL_TRANSACTIONS ||--o{ DONOR_CREDITS : "source / applied by"
    SPONSORSHIPS |o--o{ DONOR_CREDITS : "applied to"
    FINANCIAL_TRANSACTIONS ||--o{ PAYMENT_ALLOCATION_TARGETS : "chosen months"
    SPONSORSHIP_INSTALLMENTS ||--o{ PAYMENT_ALLOCATION_TARGETS : "InstallmentId"
    SPONSORSHIP_INSTALLMENTS ||--o{ SHORTFALL_COVERAGES : "gap of"
    FUNDS ||--o{ SHORTFALL_COVERAGES : "SourceFundId"
    SHORTFALL_COVERAGES ||--o| FINANCIAL_TRANSACTIONS : "cover expense"
    SPONSORSHIPS ||--o{ STAFF_NOTIFICATIONS : "about"

    SPONSORSHIP_TYPES {
        uuid Id PK
        varchar30 Code UK
        varchar150 NameAr "كفالة يتيم، أسرة، طالب علم، علاجية، أرملة"
        uuid DefaultFundId FK
        uuid DefaultCategoryId FK
        numeric DefaultAmount
        bool IsActive
    }
    DONOR_CREDITS {
        uuid Id PK
        uuid DonorSupplierId "sup"
        numeric Amount "signed: + excess, − applied"
        tinyint Kind "1 Excess 2 Applied 3 Reversed 4 Refunded"
        uuid SourceTransactionId FK
        uuid AppliedSponsorshipId FK
        timestamp AtUtc
    }
    PAYMENT_ALLOCATION_TARGETS {
        uuid TransactionId PK
        uuid InstallmentId PK
        numeric Amount
    }
    SHORTFALL_COVERAGES {
        uuid Id PK
        uuid SponsorshipId FK
        uuid InstallmentId FK
        numeric GapAmount
        numeric CoveredAmount
        uuid SourceFundId FK
        uuid SourceAccountId FK
        tinyint Kind "1 Grant 2 RecoverableAdvance"
        varchar500 Reason
        tinyint Status "Draft Approved Recovered Cancelled"
        uuid CoverTransactionId FK
    }
    STAFF_NOTIFICATIONS {
        uuid Id PK
        tinyint Kind "UpcomingDue Overdue EndingSoon Completed"
        uuid SponsorshipId FK
        uuid InstallmentId
        date ForDate "UX kind+sponsorship+installment+date"
        bool IsDismissed
    }
```

| Table *(proposed)* | What | Why | How to use |
|---|---|---|---|
| **`SponsorshipTypes`** | A lookup of kinds of sponsorship (orphan, family, student, medical, widow, project), each with a default fund, category and amount. | Reports and filters by type («كم كفالة يتيم نشطة؟»), and faster data entry. | Choose the type first when creating a sponsorship; its defaults pre-fill the form. Existing rows get «غير مصنف». |
| **`DonorCredits`** | An insert-only movement list of a **donor's** spare money: + an excess payment, − applied to an installment, ± reversed or refunded. | Today's credit is stuck on one sponsorship. A donor with two sponsorships should be able to use the excess on the other one (PR-09). | Under policy *AutoApplyNext*, approval puts the excess here and applies it to the donor's next due installment anywhere. Under *KeepAsDonorBalance*, it waits. Balance = Σ Amount. |
| **`PaymentAllocationTargets`** | The months a payment is **meant** for. | The sponsor says «this is for March and May», not FIFO (PR-06). | Optional when recording a payment. On approval, the chosen installments are paid first and the rest goes FIFO. |
| **`ShortfallCoverages`** | The association's decision to pay a beneficiary's gap from its own fund when the sponsor didn't pay: a grant or a recoverable advance. | The child still needs this month's support. The decision must be explicit, approved and traceable (R-A11). | The Finance Manager decides per line in the payout batch, choosing the fund, account, kind and reason. It creates a **separate expense draft**. The installment stays overdue: the sponsor is not forgiven. |
| **`StaffNotifications`** | In-app reminders: upcoming due, overdue, ending soon, completed. | Staff should hear about renewals and arrears before the sponsor goes quiet (PR-40–42). | A daily job writes them, one row per event thanks to the unique key. They appear in Home «بحاجة إلى إجراء» and can be dismissed. |

**Column changes to existing tables (proposed):**
- `Sponsorships`: `+ TypeId`; `EndDate` becomes nullable, with `+ IsOpenEnded` (a rolling 12-month schedule); preset `+ OneTime`.
- `SponsorSettings`: `+ CreditPolicy`.
- `FinancialTransactions`: `+ ExpenseClass` (General / Fund-specific / Sponsorship-related); `+ ShortfallCoverageId`.

**Computed, not stored (proposed R-A4), the designated balance of a sponsorship:**
- Received = approved incomes with `SponsorshipId`;
- Disbursed = approved expenses with `SponsorshipId`;
- Committed = pending ones;
- **Available = Received − Disbursed − Committed.**

It is shown on the sponsorship, on the beneficiary, and in the payout batch.

---

## Quick reference

| Question | Read |
|---|---|
| Who is the sponsor? | `sup.Suppliers` (non-Vendor) |
| What did they promise? | `fin.Sponsorships` |
| What is due, and when? | `fin.SponsorshipInstallments` (status computed with `SponsorSettings.GraceDays`) |
| What did they actually pay? | `fin.FinancialTransactions` (Income, Approved, `SponsorshipId`) |
| Which payment paid which month? | `fin.SponsorshipAllocations` |
| What did the beneficiary receive? | `fin.FinancialTransactions` (Expense, `PayeeBeneficiaryId`) |
| Who sponsored a meal or a season? | `kit.ProductionOrders` / `kit.MealBatches` / `kit.SeasonSponsors` |
