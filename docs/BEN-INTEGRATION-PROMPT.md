# Prompt for Claude Code: beneficiary integration (I0 → Z)

> Paste into a new Claude Code session with both repos (`accosiation_api` / `association_api`, `association_web`). Plan: `docs/BEN-INTEGRATION-PLAN.md`. Review: `docs/REDESIGN-V2-IMPLEMENTATION-REVIEW.md`.

```
ROLE
You are continuing the Association app (.NET 10 modular monolith + Angular). The redesign v2 run is done (web PR #23,
API PR #38, both draft, branch claude/ecstatic-darwin-eei3h0). Now connect the beneficiary model
(«المستفيد» household › «الفرد» person › «بند الاحتياج») to Finance, Inventory, Kitchen and Sponsors.

READ FIRST
- docs/BEN-INTEGRATION-PLAN.md (the plan: §3 recommendations, §4 decisions D1–D7, §5 design, §6 phases, §8 acceptance)
- docs/REDESIGN-V2-IMPLEMENTATION-REVIEW.md (I0 fixes F1–F5, S1–S5)
- docs/REDESIGN-V2-RUN-STATE.md (decisions you must not undo), CLAUDE.md in both repos
- API: Beneficiaries.Contracts (IFamilyDirectory, FamilyLinks.cs guards/probes), Finance Sponsorship/FinancialTransaction/
  LoanSetup(Borrower)/ContactLog, Inventory Distribution, Kitchen MealDistributionLine, Outbox + Contracts/Events

BRANCH
New branch claude/ben-integration from claude/ecstatic-darwin-eei3h0 in both repos. One draft PR per repo.
State file: docs/BEN-INTEGRATION-RUN-STATE.md (STATUS, PHASES DONE, DECISIONS, DEVIATIONS, BLOCKERS, OPEN QUESTIONS),
updated at the end of every phase. Report: docs/BEN-INTEGRATION-RUN-REPORT.md at Z.

DEFAULTS (use them; record any deviation)
D1 member links yes (optional) · D2 need auto-status: link → «قيد التنفيذ»; one-time line «تم» when confirmed
value/qty ≥ line total; monthly/yearly «قيد التنفيذ» while a linked sponsorship is Active, back to «مفتوح» when it
ends; a manual change wins · D3 in-kind value = batch unit cost × qty, amounts only with a Finance view or
Inventory reports permission · D4 disbursement run behind Finance setting Sponsorships.DisbursementEnabled=false ·
D5 migrations additive + nullable only, one per module, no backfill · D6 sensitive need lines visible/pickable only
with Members.Health («بند احتياج محمي» otherwise; events never carry category names) · D7 confirmed rows stay on
their household (ledger follows ResolveSurvivingFamilyAsync), drafts block move/merge via the existing blocker probes.

PHASES (run in order, no stops; a failing gate = fix or record a BLOCKER and continue with what does not depend on it)
I0 Review fixes:
   F1 GET /api/finance/sponsors/{supplierId} (one row, same redaction) → sponsor page uses it; no suppliers-list or
      name-search read left.
   F2 GET /api/finance/sponsors/{supplierId}/payments and /history (set-based, fund-scoped, bare array +
      X-Total-Count) → «المدفوعات» / «السجل»; remove the per-sponsorship N calls and the 20 cap.
   F3 sponsor dialog: phone optional (hint «يفضل إضافة رقم للتواصل»).
   F4 NeedTarget labels API + web: Family «المستفيد», Beneficiary «فرد», Either «أيٌّ منهما»; add API enum label
      files to check-terms.
   S1 dev-only e2e role script (Beneficiaries + needs, no Members.Health), re-run the rd2-r5 needs checks with it.
   S2 add Ams.ArchitectureTests (NetArchTest): modules reference only other modules' *.Contracts; Domain → SharedKernel only.
   (F5 master build fix is the OWNER's: do not touch master.)
I1 BeneficiaryTarget(FamilyId, MemberId?, NeedLineId?) + BeneficiaryTargetGuard (composes FamilyLinkGuard +
   BeneficiaryLinkGuard + a need lock; states Ok/FamilyNotFound/FamilyInactive/FamilySuspended/MemberNotInFamily/
   MemberInactive/NeedLineNotInFamily/NeedLineClosed/NeedLineForbidden, one Arabic error each) + INeedDirectory.
   GET /api/beneficiaries/lookup?search&take&withMembers&withOpenNeeds gated RequireAnyPermission of the existing
   create/manage permissions of the consuming forms (read the real constants). Web ui/beneficiary-picker
   (ams-beneficiary-picker, value BeneficiaryTarget, «المستفيد › الفرد › البند», suspended/inactive disabled) replaces
   finance-beneficiary-picker, the inventory family entity-picker use and the kitchen family lookup. Old lookup
   endpoints stay as aliases (record them for removal).
I2 Additive migrations: fin.FinancialTransactions(PayeeBeneficiaryId, NeedLineId; Expense only), fin.Sponsorships
   (NeedLineId), fin.Borrowers(BeneficiaryId), inv.Distributions(BeneficiaryId, NeedLineId),
   kit.MealDistributionLines(BeneficiaryId); filtered indexes. Commands validate through the guard. Extend usage and
   restructure-blocker probes to the new member columns. Gate: the migration script has only ADD COLUMN / CREATE INDEX.
I3 BenefitRecorded integration event (Beneficiaries.Contracts/Events) published via the outbox on
   confirm/approve/cancel/reverse in Finance, Inventory, Kitchen. Beneficiaries handler applies D2, idempotent on
   EventId, writes a FamilyEvent «تلبية بند … من <number>». Move FamilyMembersMoved/FamilyMerged to
   Beneficiaries.Contracts (keep compiling callers). Proof runner: link → confirm → «تم»; cancel → back; replay = no change.
I4 IBenefitSource in Finance (approved expenses to the household, sponsorship payments, loans), Inventory (confirmed
   distributions, D3), Kitchen (confirmed meal lines). GET /api/families/{id}/benefits (+ /summary) merging only the
   sources the caller may read, each applying its own fund/warehouse/kitchen scope. Profile tab «التوزيعات والوجبات»
   → «ما استلمه المستفيد» (KPIs هذا الشهر · هذا العام · آخر استلام; chips نقدي · عيني · وجبات · كفالة · قرض; month
   groups; row opens the source). List facet + desktop column «آخر استلام» (هذا الشهر · خلال 90 يومًا · أكثر من 90
   يومًا · لم يستلم) via set-based LastDatesAsync, inside the M3 shared filter object. Gate: totals = SQL; p95 ≤ 300 ms
   on the 2,000-household seed.
I5 «تلبية» on need lines + profile «⋯»: «صرف عيني», «صرف نقدي», «كفالة جديدة», «إضافة لتوزيع وجبات», opening each
   module's existing form preset by ?new=1&familyId&memberId&needLineId (kitchen: today's draft distribution of the
   user's kitchen or a new one). Need line rows list their links and the remaining amount. e2e at 1440/390.
I6 Borrower ↔ member: NID typed in the borrower form → IFamilyDirectory member match → banner «هذا الشخص فرد في
   المستفيد BEN_… — ربط؟» → fills name/centre/village/household. docs/BORROWER-MATCH.md lists existing matches
   (counts + numbers only, no names, no auto-link). Loans show on the profile via the ledger.
I7 Sponsor page tabs «التبرعات العينية» (donor receipts → batches → distributions: items, households count, value per
   D3), «الأثر» (households covered by cash + goods + meals), «التواصل» (ContactPartyType.Sponsor, insert-only like the
   borrower log, follow-up date shown on the sponsorships dashboard «متأخرون»). Readers in each module's Contracts.
I8 «صرف كفالات الشهر» (Finance › الكفالات) behind D4: lists sponsorships collected this month and not yet disbursed,
   creates Draft expenses (payee household/member, SponsorshipId, NeedLineId if set) for the normal approval flow.
Z  ng lint/test/build, API build + arch tests, w12 all roles, every migrated proof, new runners (ben-i3/i4/i5/i7),
   shots 390/768/1100/1440 for the changed pages (0 overflow), acceptance walk = plan §8 (quote results per role).

RULES
- Contracts-only cross-module references; no cross-schema FKs; no new permissions; health rule D6 everywhere.
- UI follows the redesign v2 system: M6 for long forms, M1 for short; facets on the left ≥1200 only; page size 20;
  terms «المستفيد» / «الفرد» / «العائل» via terms.ts; dates dd/mm/yyyy; codes LTR.
- Additive migrations only; no data backfill; no seed data committed.
- Never merge, mark ready, push master/main, force-push, rebase shared branches, deploy, touch production, save
  credentials, or commit dumps/personal data. Do not react to PR comments by merging.
- Don't ask me questions: use the defaults, record OPEN QUESTIONS, keep going.

START I0 NOW.
```
