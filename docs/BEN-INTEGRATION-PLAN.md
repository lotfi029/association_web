# Plan: connect «المستفيد» to Finance, Inventory, Sponsors and Kitchen

> **Goal:** everything that reaches a beneficiary (money, goods, meals, loans, sponsorship) goes **from** the beneficiary model (المستفيد › الفرد › بند الاحتياج) and comes **back** to it as one history. Fewer pickers, fewer screens to visit, no double data entry.
>
> **Inputs:** API code on branch `claude/ecstatic-darwin-eei3h0` (verified below), `REDESIGN-V2-IMPLEMENTATION-REVIEW.md`, FAMILY ERD, SPONSOR ERD.
>
> **Prompt for Claude Code:** `BEN-INTEGRATION-PROMPT.md`.

---

## 1. Today (verified in code)

| Module | What points at the beneficiary | Member (الفرد)? | Need line? | Notes |
|---|---|---|---|---|
| Finance · كفالات | `Sponsorship.FamilyId` + `BeneficiaryId?` | ✓ optional | ✗ | Validated by `FamilyLinkGuard` / `BeneficiaryLinkGuard`. |
| Finance · مصروفات | `FinancialTransaction.PayeeFamilyId?` (Expense only), `SponsorshipId?` | ✗ | ✗ | A payout to a household, never to a person. |
| Finance · قروض | `Borrower.FamilyId?` | ✗ | ✗ | **Borrower is a second person record** (own name, NID, centre, village). Duplicates `Beneficiary`. |
| Finance · تواصل | `ContactLog` (Borrower only; `ContactPartyType.Sponsor` exists, not built) | – | – | |
| Inventory · صرف | `Distribution.FamilyId`, `Source` + `SourceSupplierId?` (donor stock) | ✗ | ✗ | Items carry `BatchId` → batch → donor supplier. |
| Kitchen · توزيع وجبات | `MealDistributionLine.FamilyId?` (Beneficiaries mode) | ✗ | ✗ | Line knows its batch sponsor (`SponsorNameAr`). |
| Kitchen · رعاة | `SeasonSponsor.SupplierId`, meal/order sponsors | – | – | |
| Beneficiaries · الاحتياجات | `Need.FamilyId` + `BeneficiaryId?`, `NeedLine` | ✓ | – | Status changed **by hand**; `ProviderOrPlace` is free text. Nothing links a line to what fulfilled it. |

**Shared plumbing that already exists (reuse it):**
- `IFamilyDirectory` (`GetAsync`, `SearchAsync`, `GetBeneficiariesAsync`, `ResolveSurvivingFamilyAsync`), `FamilyRef` has `IsSuspended`.
- `FamilyLinkGuard`, `BeneficiaryLinkGuard` (advisory locks), `IFamilyUsageProbe`, `IBeneficiaryUsageProbe`, restructure blocker probes.
- Outbox + integration events (`FamilyMembersMoved`, `FamilyMerged`, `VendorReceiptConfirmed`).

**Web:** four different beneficiary pickers: `finance-beneficiary-picker`, `entity-picker` (inventory), kitchen lookups, `family-target-picker`, each with its own lookup endpoint.

## 2. The problems, in one line each

1. **The need has no outcome.** A researcher writes «يحتاج بطانية»; the storekeeper gives a blanket; the need line stays «مفتوح» until someone remembers to close it.
2. **No single "what did this household receive" view.** Money is in Finance, goods in Inventory, meals in Kitchen. The profile shows only distributions and meals.
3. **Person-level is half done.** Sponsorships can name «الفرد»; payouts, goods and meals can't.
4. **Four pickers, four lookups**, four sets of rules for inactive/suspended households.
5. **Borrowers are typed twice** (name + NID again) even when the borrower is already a registered member.
6. **Sponsors see only their cash.** In-kind donations (donor batches) and meal sponsorship are not tied back to the sponsor's impact.

## 3. Recommendations (ranked by value ÷ effort)

| # | Recommendation | Value | Effort |
|---|---|---|---|
| **R1** | **One beneficiary picker + one lookup** (`المستفيد` → optional `الفرد` → optional `بند احتياج`) used by Finance, Inventory and Kitchen. One eligibility rule (inactive/suspended) everywhere. | High: removes 3 components and their bugs | S–M |
| **R2** | **«ما استلمه المستفيد» ledger**: one read on the profile that unions cash payouts, sponsorship, goods (valued), meals and loans; filters by module/month; KPI «آخر استلام». Built with the existing probe pattern, no data copied. | High: the question every manager asks | M |
| **R3** | **Need line → fulfilment link.** Payout, distribution, sponsorship (and optionally a meal line) can carry `NeedLineId`. Beneficiaries updates the line from events: linked → «قيد التنفيذ», confirmed and covered → «تم», cancelled/reversed → back. | High: needs close themselves; waiting list becomes real | M |
| **R4** | **Act from the profile.** Header + need line menu «تلبية»: «صرف عيني», «صرف نقدي», «كفالة جديدة», «إضافة لتوزيع وجبات». Each opens the owning module's existing form preset (`?new=1&familyId=&memberId=&needLineId=`), same as R5-9 already does for sponsorships. | High: one place to start, no module hunting | S |
| **R5** | **Member-level (الفرد) on payouts, distributions, meal lines**: nullable `BeneficiaryId`, validated by `BeneficiaryLinkGuard`, same as sponsorships. | Medium: orphans, students, patients get their own history | S (additive columns) |
| **R6** | **Borrower ↔ member.** Borrower gets `BeneficiaryId?`; typing a NID finds the member and fills name/centre/village/household; loans appear in the ledger and on the profile. Non-beneficiary borrowers still work. | Medium | S |
| **R7** | **Sponsor impact.** Sponsor page gains «التبرعات العينية» (receipts as donor → where the batches went: households count, items, value) and «الأثر» (households covered by cash + goods + meals). Build the sponsor contact log (`ContactPartyType.Sponsor`) for late follow-up. | Medium: retention of sponsors | M |
| **R8** | **Sponsorship disbursement run** (only if the association pays sponsorship money out to the household): «صرف كفالات الشهر» lists collected-not-disbursed sponsorships and creates Draft expenses (payee = household/member, `SponsorshipId`) for the normal approval flow. | High if used, zero otherwise | M |

**Not recommended:** a shared "beneficiary benefits" table written by every module (duplicated money, sync bugs). Read-time aggregation via contracts is enough at this size (2,000 households measured at 76 ms for facets).

## 4. Decisions (defaults used unless the owner overrides)

| # | Decision | Default |
|---|---|---|
| D1 | Member-level links (R5) | **Yes**, optional everywhere. |
| D2 | Need line auto-status (R3) | Link → «قيد التنفيذ». **One-time** line → «تم» when confirmed value/qty ≥ line total (else stays قيد التنفيذ with «تم جزئيًا» note). **Monthly/yearly** → stays «قيد التنفيذ» while a linked sponsorship is Active; back to «مفتوح» when it ends. Manual change still allowed and wins. |
| D3 | In-kind value in the ledger | Batch unit cost × qty; amount shown only with `Finance.*.View` or `Inventory.Reports.View`, otherwise qty only. |
| D4 | Disbursement run (R8) | **Off** (built behind a Finance setting `Sponsorships.DisbursementEnabled = false`) until the owner confirms the association pays out. |
| D5 | Migrations | Allowed, **additive and nullable only**, one per module, no data backfill except R6 NID matching (report only, no auto-link). |
| D6 | Health | A need line under a sensitive root is pickable and shown in other modules **only with `Members.Health`**; without it the link shows «بند احتياج محمي» and no category. |
| D7 | History after restructure | Confirmed rows stay on the household where they happened (ledger follows `ResolveSurvivingFamilyAsync` after merge). Draft rows block move/merge (existing blocker probes, extended to the new member columns). |

## 5. Design

### 5.1 One reference: `BeneficiaryTarget`
`Beneficiaries.Contracts`:
```csharp
public sealed record BeneficiaryTarget(Guid FamilyId, Guid? MemberId, Guid? NeedLineId);
public enum TargetState { Ok, FamilyNotFound, FamilyInactive, FamilySuspended, MemberNotInFamily, MemberInactive, NeedLineNotInFamily, NeedLineClosed, NeedLineForbidden }
public static class BeneficiaryTargetGuard { Task<TargetState> CheckAsync(DbContext db, IFamilyDirectory dir, INeedDirectory needs, BeneficiaryTarget t, bool canSeeHealth, CancellationToken ct); }
```
It composes the existing `FamilyLinkGuard` + `BeneficiaryLinkGuard` (same advisory locks) + a new need lock. One Arabic error per state, in `ErrorMessages.resx`. Every module's create/update command calls it.

### 5.2 One lookup
`GET /api/beneficiaries/lookup?search&take&withMembers&withOpenNeeds` in Beneficiaries, gated `RequireAnyPermission(Finance.Transactions.Create, Finance.Sponsorships.Manage, Inventory.Distributions.Create, Kitchen.Distributions.Manage, Finance.Loans.Manage, Inventory.Beneficiaries.View)` (illustrative names: use the existing constants from each module's `*Permissions.cs`). Returns household (number, name, status, suspended, village), members (name, relation, age band), open need lines (category, remaining) filtered by D6. Old module lookups stay as thin aliases for one release, then removed.

Web: `ui/beneficiary-picker` (`ams-beneficiary-picker`), value = `BeneficiaryTarget`, shows «المستفيد › الفرد › البند», badges «موقوف/غير نشط» disabled. Replaces `finance-beneficiary-picker`, inventory `entity-picker` usage for families, kitchen family lookup.

### 5.3 Fulfilment links (additive columns)
| Table | New nullable columns |
|---|---|
| `fin.FinancialTransactions` | `PayeeBeneficiaryId`, `NeedLineId` (Expense only) |
| `fin.Sponsorships` | `NeedLineId` |
| `fin.Borrowers` | `BeneficiaryId` |
| `inv.Distributions` | `BeneficiaryId`, `NeedLineId` |
| `kit.MealDistributionLines` | `BeneficiaryId` (no need line for meals: too granular) |

Indexes on each new column (filtered `IS NOT NULL`).

### 5.4 Events → need status
Each module publishes through the outbox on confirm/approve/cancel/reverse:
```csharp
public sealed record BenefitRecorded(Guid EventId, DateTimeOffset OccurredAtUtc, string Module, string Kind, Guid SourceId, string Number,
    Guid FamilyId, Guid? MemberId, Guid? NeedLineId, DateOnly Date, decimal? Amount, decimal? Qty, bool IsReversal) : IIntegrationEvent;
```
(in `Beneficiaries.Contracts/Events`). Beneficiaries' handler applies D2 to the line (idempotent on `EventId`; writes a `FamilyEvent` row «تلبية بند … من صرف INV_…»). Also move `FamilyMembersMoved` / `FamilyMerged` from `Finance.Contracts` to `Beneficiaries.Contracts` (they are Beneficiaries' facts) with type-forward aliases.

### 5.5 Ledger read
`Beneficiaries.Contracts`:
```csharp
public sealed record BenefitRow(string Module, string KindAr, Guid SourceId, string Number, DateOnly Date, Guid? MemberId, Guid? NeedLineId, decimal? Amount, string? QtyText, string Status, string? SponsorNameAr);
public interface IBenefitSource { string Module { get; } bool CanRead(ClaimsPrincipal u);
  Task<IReadOnlyList<BenefitRow>> ReadAsync(Guid familyId, DateOnly? from, DateOnly? to, CancellationToken ct);
  Task<IReadOnlyDictionary<Guid, DateOnly>> LastDatesAsync(IReadOnlyCollection<Guid> familyIds, CancellationToken ct); }
```
Implemented in Finance (approved expenses to the household, sponsorship payments, loans disbursed), Inventory (confirmed distributions, valued per D3), Kitchen (confirmed meal lines). Endpoint `GET /api/families/{id}/benefits?from&to&module&page&pageSize` merges sources the caller may read (fund scope, kitchen scope, warehouse scope applied inside each source), bare array + `X-Total-Count`, plus `/benefits/summary` (totals per module, this month, last date).

List: new facet «آخر استلام» (هذا الشهر · خلال 90 يومًا · أكثر من 90 يومًا · لم يستلم) and column on desktop, set-based via `LastDatesAsync`.

### 5.6 Screens
- Profile tab «التوزيعات والوجبات» → **«ما استلمه المستفيد»**: KPI row (هذا الشهر · هذا العام · آخر استلام), module chips (نقدي · عيني · وجبات · كفالة · قرض), month groups, row → opens the source document in its module.
- Profile header «⋯» + need line menu **«تلبية»** (R4) → module forms preset by query: Finance expense `?new=1&familyId&memberId&needLineId`, Inventory distribution same, Kitchen «إضافة لتوزيع» (opens today's draft distribution of the user's kitchen or creates one), sponsorship (exists).
- Each module form: the new picker; after save, toast «تم الربط ببند الاحتياج».
- Need line row shows its links («صرف INV_… · 12/10/2026») and remaining amount.
- Sponsor page: tabs «التبرعات العينية», «الأثر», «التواصل» (R7).
- Loans: borrower form NID → member match banner «هذا الشخص فرد في المستفيد BEN_… — ربط؟» (R6).
- Finance (D4 on): «صرف كفالات الشهر» page under الكفالات.

## 6. Phases

| Phase | Content | Gate |
|---|---|---|
| **I0** | Review fixes F1–F4 + S1–S2 (`REDESIGN-V2-IMPLEMENTATION-REVIEW.md`). | Sponsor page = 2 requests; arch tests green; terms gate incl. API `NeedEnums`. |
| **I1** | `BeneficiaryTarget` + guard + `INeedDirectory`; lookup endpoint; `ams-beneficiary-picker`; replace the 3 module pickers. | Same lookup in 4 forms; suspended household refused with the same Arabic error in 4 modules. |
| **I2** | Migrations 5.3; member + need line on payout, distribution, sponsorship, meal line, borrower; blocker probes extended. | Additive only (`migrations script` diff shows ADD COLUMN / CREATE INDEX only). |
| **I3** | `BenefitRecorded` events + Beneficiaries handler (D2); move restructure events. | Proof: distribution linked to a one-time line → confirm → line «تم»; cancel → «قيد التنفيذ». Replayed event = no double change. |
| **I4** | `IBenefitSource` ×3, ledger endpoints, profile tab, «آخر استلام» facet. | Ledger total per module = SQL; no-Finance user sees qty without amounts; p95 ≤ 300 ms (2,000 households). |
| **I5** | «تلبية» actions + presets in Finance/Inventory/Kitchen forms. | e2e: from a need line to a confirmed distribution in ≤ 4 clicks + form, line closes. |
| **I6** | Borrower ↔ member (R6) + NID match report (`docs/BORROWER-MATCH.md`, no auto link). | Report lists matches; linking shows loans on profile. |
| **I7** | Sponsor impact + sponsor contact log (R7). | Donor batch → distributions → households count = SQL. |
| **I8** | Disbursement run behind setting (D4). | Off by default; on: Draft expenses only, approval unchanged. |
| **Z** | w12 all roles, migrated proofs, shots 390/768/1100/1440, report. | 0 failures, 0 overflow. |

## 7. Rules for the run
- No cross-schema FKs; only `*.Contracts` references (arch test from I0).
- Permissions: no new permission; each ledger source checks its own existing view permission and scope.
- Health: D6 everywhere (lookup, ledger, need links, events never carry category names).
- Terms: «المستفيد» household, «الفرد» person, «العائل» head; `check-terms` covers new strings.
- Never merge, push master, force-push, deploy, touch production, commit data or credentials.

## 8. Acceptance (owner walk)
1. Open a household → «تلبية» on an open «بطانية» line → Inventory form opens preset → confirm → the line reads «تم» and the ledger shows the distribution with its value.
2. Finance expense to «الفرد» (an orphan) linked to a school-fees line → approve → line «تم»; the orphan's row in the ledger shows the person.
3. List facet «لم يستلم منذ 90 يومًا» → same rows at 1440 / 390.
4. Storekeeper sees goods + meals in the ledger, no amounts; Accountant sees cash, no medical line names.
5. Borrower NID of a member → banner → link → loan appears on the profile.
6. Sponsor page → «التبرعات العينية» shows where their donated items went (counts, no names without Beneficiaries.View).
