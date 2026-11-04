# Plan (rev. 2): sponsorships by month — need → sponsorship → sponsor's month

Approved by the owner 2026-11-03 (prototype «لوحة الكفالات», written out in docs/SPONSORSHIP-UI-SPEC.md). One session, S0 → Z. Replaces the installment model of BS-A5/A8/A9 for sponsorships (schedule builder, installments, automatic allocation, advance credit, late rule D1, ThisMonthStatus, the current «لوحة الكفالات»). Builds on branch claude/ecstatic-darwin-eei3h0 (redesign v2, draft PRs web #23 / API #38).

## 0. Coverage (requirement → § → proof)
- R1 Sponsorship need on the HOUSEHOLD (person optional) → 3.1, 5 → e2e spm-w1
- R2 Need → sponsorship, choose sponsor, change the amount → 3.1 → e2e + runner
- R3 From the dashboard add a household to a sponsor, show its need, keep or change the amount, add a need inline → 3.2 → e2e
- R4 Manage from Finance too (list, form, dashboard) → 4.3, 4.1 → e2e
- R5 Everything manual: no schedule, no automatic need status (only the user's checkbox) → 1, 3, 6 → runner
- R6 Payment of any amount; user splits month / sponsor's balance; balance used only by «خصم من الرصيد» → 3.3, 6 → runner
- R7 Dashboard totals: المطلوب · المتاح · المتبقي · مستفيدون لهم كفلاء · مستفيدون بلا كافل (+ needs waiting) → 4.1 → totals = SQL
- R8 A card per sponsor: required from him, households he covers, paid, remaining (+ balance, last payment, status) → 4.1 → cards = API = SQL
- R9 Current month only; after the 20th, once the current month is paid, the next month (dashboard and each sponsor) → 2 → runner (19th/21st × paid/unpaid)
- R10 Same insight when a sponsor is chosen (details) → 4.1, 4.2 → e2e
- R11 Responsive 390/768/1100/1440 → 4, 9 → shots, 0 overflow
- R12 Sponsorships stay in Finance; household page links to them → 4.3, 4.4 → e2e
- R13 Forms M6 (long) / M1 (short); page size 20; terms المستفيد / الفرد / العائل → 4 → gates
- R14 Existing data keeps its history and totals → 7 → migration report, difference 0

Confirmed: المتاح = paid for the shown month + Σ sponsors' balances (both parts shown). مستفيدون بلا كافل = households with ≥ 1 non-cancelled sponsorship need and NO active sponsorship in the shown month.

## 1. Words
- بند كفالة: need line on the household under a needs-tree category flagged «قابل للكفالة», monthly amount, person optional; status by hand: مفتوح · انتظار · مكفول · ملغى.
- الكفالة: sponsor × household (person optional) × المبلغ الشهري, from a start month, optional end month, optional link to one بند كفالة; amount may differ from the need.
- المطلوب (sponsor, month): Σ monthly amounts of his sponsorships active that month (paused months and months after end count 0).
- المدفوع (sponsor, month): Σ month credits for that sponsor and month (from payments or the balance); only credits whose payment transaction is approved count; pending shows «قيد الاعتماد».
- المتبقي: max(المطلوب − المدفوع, 0).
- رصيد الكافل: Σ approved sponsor payments − Σ non-cancelled credits; never spent automatically.
- المغطّى (need line): Σ monthly amounts of active sponsorships linked to it that month.
- المتاح: dashboard paid for the month (all sponsors) + Σ balances (> 0).
- مستفيدون لهم كفلاء: distinct households with ≥ 1 active sponsorship in the month.

## 2. Shown month (one shared function)
ShownMonth(today, switchDay, remainingCurrent):
- cur = month(today)
- if today.Day > switchDay and remainingCurrent == 0 → next(cur), reason «يُعرض <next>: <cur> مكتمل وتجاوزنا يوم <switchDay>»
- else if today.Day > switchDay → cur, reason «يبقى <cur>: تجاوزنا يوم <switchDay> لكن الشهر لم يكتمل»
- else → cur, reason «الشهر الحالي، ويُعرض التالي بعد يوم <switchDay> إذا اكتمل الدفع»

Notes:
- switchDay = Finance setting «يوم الانتقال للشهر التالي» (default 20, 1–28).
- Dashboard: remainingCurrent = total المتبقي of all sponsors for the current month (fund-scoped). Each sponsor: his own المتبقي, so cards can show different months; a card on the next month shows a purple month chip «دفع <cur> كاملًا».
- «متأخر» hint: shown month is current, nothing paid, today > the sponsor's grace days (existing SponsorSettings.GraceDays, default 10). Hint only.
- Month switcher: view any month; «عرض يدوي» + «العودة إلى <default>»; not stored.
- Earlier unpaid months appear only on the sponsor page «الأشهر السابقة».

## 3. Flows (all manual)
### 3.1 From the need (household page «الاحتياجات»)
1. «+ بند كفالة» (M1 sm): نوع الكفالة (categories flagged قابل للكفالة), الفرد (optional), المبلغ الشهري *, الأولوية; saved «انتظار». The existing need wizard also accepts these categories.
2. Need card: status pill, priority, person, monthly amount, since date; bar «مغطّى X من Y»; linked sponsorships (KF_ number · sponsor · amount); actions «تغيير الحالة» (M1 sm) and «تحويل إلى كفالة».
3. «تحويل إلى كفالة» (M1 md): summary (household · need amount · covered · uncovered); الكافل * (excludes «مورد»); المبلغ الشهري options «المتبقي غير المغطّى» (when partly covered) · «مبلغ الاحتياج كاملًا» · «مبلغ آخر» (input); الفرد · الصندوق * · من شهر * · إلى شهر (optional); ☑ «تعليم البند "مكفول"» (ticked); note: no schedule, no automatic status. Save → Active sponsorship (model 2).

### 3.2 «إضافة مستفيد لكافل» (M6, 3 steps)
From the dashboard, a sponsor card/details, the Finance list or the household «الكفالات» tab. Starts at step 2 when sponsor and household are preset.
1. الكافل والمستفيد: sponsor select; household search (name / BEN_ / village) with «n بانتظار كافل» badges.
2. البند والمبلغ: summary; household's بنود كفالة (amount, covered, uncovered, status) + «بدون بند» + «+ إضافة بند كفالة جديد» (inline M1, saved with the sponsorship); the same 3 amount options; الفرد, من شهر.
3. المراجعة: all values; warning when amount ≠ need amount; ☑ «تعليم البند "مكفول"».
One request creates the optional new need and the sponsorship; wizard errorMap maps server errors to steps.

### 3.3 Money (manual)
- «تسجيل دفعة» (M1 md): الكافل *; summary (his month, required, remaining, balance); المبلغ * (any); التاريخ *; الحساب *; طريقة الدفع; المرجع; الصندوق; «يُحسب لشهر» (default his shown month) + «المبلغ المحسوب للشهر» (default min(payment, remaining), editable, ≤ payment, ≤ remaining); live line «يُحسب لـX: … · يُضاف للرصيد: …». Creates ONE income transaction (source = sponsor, existing transaction workflow) + 0–1 month credit; the credit counts when the transaction is approved; reversal reverses its credit.
- «خصم من الرصيد» (M1 sm): month + amount ≤ min(balance, remaining) → credit with source «من الرصيد».
- Undo: a credit can be cancelled from «حركة الرصيد» («إلغاء الحساب») → back to the balance. A payment is undone only by the existing transaction reversal.
- Payouts to households are out of scope (existing expense with payee household + SponsorshipId unchanged).

## 4. Screens (details in docs/SPONSORSHIP-UI-SPEC.md)
- 4.1 Finance › «لوحة الكفالات» replaces today's dashboard: header, month bar, 5 KPIs + progress, «الكفلاء» cards/table with search/status/sort/page 20, «التفاصيل» dialog, «احتياجات بانتظار كافل». Not reachable without Finance.Sponsorships.View (as today).
- 4.2 Sponsor page (features/sponsors): «المستحقات» → «الشهر» (same as details); «الأشهر السابقة» (12 months: المطلوب, المدفوع, المتبقي, status); «حركة الرصيد» (payments approved/pending/reversed, credits by month + source, balance after each line, page 20). Review fixes F1–F3 here.
- 4.3 Finance «الكفالات» (same routes and filters): list columns الرقم · الكافل · المستفيد › الفرد · بند الاحتياج · المبلغ الشهري · من شهر / إلى شهر · الحالة · هذا الشهر; legacy (model 1) rows «سجل قديم». Form (model 2): الكافل, المستفيد, الفرد, بند الاحتياج (prefills the amount), المبلغ الشهري, من شهر, إلى شهر, الصندوق, الفئة, ملاحظات; no frequency/preset/installments; presets ?new=1&familyId=&sponsorId=&needLineId= work. Actions, month-based: تعديل المبلغ (from a month), إيقاف مؤقت / استئناف, إنهاء, إلغاء; none changes the need status. Legacy rows keep the old installments view read-only.
- 4.4 Household page: «الاحتياجات» section «بنود الكفالة» above the other needs; «الكفالات» tab with «+ اختيار كافل». Coverage from Finance via a contract reader (counts and amounts only).
- 4.5 Settings: needs tree toggle «قابل للكفالة»; Finance «يوم الانتقال للشهر التالي» (default 20); grace days stay per sponsor.
- 4.6 Readers (S0 recon, S5 update): every reader of installments/allocations (reports hub + CSV, family dossier export, sponsor page, ThisMonthStatus, notifications/badges, search, kitchen/sponsor summaries) moves to the monthly model or is marked legacy-only. CSV column order unchanged; new columns appended.

## 5. Data (additive; legacy rows untouched)
- ben.NeedCategories: IsSponsorable bool not null default false.
- fin.Sponsorships: Model smallint not null default 1 (1 legacy, 2 monthly), MonthlyAmount numeric(18,2) null, StartMonth date null, EndMonth date null, NeedLineId uuid null (+ filtered index).
- fin.SponsorshipPauses (new): SponsorshipId, FromMonth, ToMonth null.
- fin.SponsorMonthCredits (new): Id, SupplierId, Month (1st day), Amount > 0, Source (1 Payment, 2 Balance, 3 Opening), TransactionId null, IsCancelled, CancelledAtUtc, CancelledBy, CreatedBy, CreatedAtUtc; index (SupplierId, Month); insert-only except the cancel flag.
- fin.FinancialTransactions: sponsor payment = Income with SourceSupplierId = sponsor, SponsorshipId null, plus a sponsor-payment marker (IsSponsorPayment bool or a category flag; decide in S0).
- Finance setting Sponsorships.MonthSwitchDay = 20.
- Contracts (no cross-schema FK): Beneficiaries.Contracts.ISponsorshipNeedDirectory: GetForFamilyAsync(familyId), GetWaitingAsync(page, pageSize), GetHouseholdsWithNeedsAsync() (ids for «بلا كافل»), CheckAsync(lineId, familyId) → Ok / NotInFamily / NotSponsorable / Closed / Forbidden (sensitive roots need Members.Health), CreateNeedLineAsync(...) for the inline need (one transaction via contract if the pattern exists, else two requests + rollback; DECISION in S0). IFamilySponsorshipReader (exists) gains CoverageAsync(needLineIds, month) and ActiveForFamiliesAsync(familyIds, month), implemented by Finance.

## 6. API
- GET /api/finance/sponsorships/month?month=&fundId= (Finance.Sponsorships.View): shown month + reason + KPIs.
- GET /api/finance/sponsorships/month/sponsors?month=&search=&status=&sort=&page=&pageSize= (same): bare array + X-Total-Count; each row its own shown month unless month is given.
- GET /api/finance/sponsors/{id} (Suppliers.View or Finance.Sponsorships.View): F1, money null without Finance view.
- GET /api/finance/sponsors/{id}/month?month= ; /months?take=12 ; /ledger?page=&pageSize= (Finance.Sponsorships.View).
- POST /api/finance/sponsors/{id}/payments (Finance.Sponsorships.Manage + the transaction create permission): payment + split.
- POST /api/finance/sponsors/{id}/apply-balance ; POST /api/finance/sponsor-credits/{id}/cancel (Manage).
- POST /api/finance/sponsorships (model 2) / PUT draft fields (Manage): optional newNeed block, markNeedSponsored.
- POST /api/finance/sponsorships/{id}/amend · pause · resume · end · cancel (Manage): month-based.
- GET /api/finance/sponsorship-needs/waiting?page=&pageSize= (View, via contract).
- GET /api/families/{id}/sponsorship-needs (Beneficiaries view) + coverage from Finance.
- POST /api/families/{id}/needs (existing) accepts sponsorable categories.
- PUT /api/finance/settings (existing): MonthSwitchDay.

Rules: one shared SponsorMonthRules class (ShownMonth, Required, Paid, Remaining, Balance, Covered, IsActiveIn(month) with pauses), unit-tested if a test project exists, else proven by the spm runner. Set-based queries: fixed SQL count per request whatever the page size (log proof). Fund scope as today. Money redaction where non-Finance users can see a sponsor. Arabic error codes mapped to fields: AmountExceedsRemaining, AmountExceedsPayment, AmountExceedsBalance, NeedNotInFamily, NeedNotSponsorable, NeedClosed, SponsorIsVendor, MonthBeforeStart.

## 7. Migration (dry run first)
1. Monthly amount: Month×1 → Amount; Month×N → Amount ÷ N (2 decimals, rounding listed); Year×N → Amount ÷ (12N); Day/Week → stay model 1, listed for the owner.
2. Start/End month from dates; Suspended → a pause from SuspendedFrom; Cancelled/Completed → end month = month of cancel/complete.
3. Paid allocations (not reversed) on an installment → a credit (Source Payment) in the installment's due month, same transaction; credit allocations (advance) → stay in the balance (no credit row).
4. Converted rows → Model = 2; installments and allocations kept read-only (legacy view).
5. Report docs/SPONSORSHIP-MONTHLY-MIGRATION.md (counts/numbers only, no names): per sponsor old total collected = Σ credits + balance → difference must be 0; per month old collected vs new المدفوع; flagged rows; rounding. Dev copy first. Difference ≠ 0 = BLOCKER for the data phase (UI continues on seed data, migration not applied).

## 8. Phases
S0 recon + dry run · S1 data · S2 API (+F1, F2) · S3 web forms · S4 web screens (+F3) · S5 household page, settings, readers, F4 · Z verification. Gates as in the run prompt.

## 9. Acceptance walk (quote per role in the report)
1. Household → «+ بند كفالة» 1,500 → «تحويل إلى كفالة» → sponsor A, 1,200 → line «مغطّى 1,200 من 1,500», status «مكفول».
2. Dashboard → «+ إضافة مستفيد لكافل» → sponsor B → same household → step 2 shows «غير مغطّى 300» → keep 300 → line 100 %.
3. Dashboard: «مستفيدون لهم كفلاء» +1, «مستفيدون بلا كافل» −1, the waiting list no longer shows the line.
4. A pays 2,000 → 1,200 for November, 800 to the balance → card: المطلوب 1,200 · المدفوع 1,200 · المتبقي 0 · الرصيد 800; «المتاح» +2,000; counts only after approval (before: «قيد الاعتماد»).
5. Date 21 November: A's card shows December (purple chip); B (unpaid) November; dashboard stays November with «يبقى…»; after every sponsor pays, the dashboard shows December with «يُعرض…».
6. «خصم من الرصيد» 800 for December → A December: المدفوع 800, المتبقي 400.
7. «التفاصيل» on A = same figures; households total = المطلوب.
8. Accountant: everything. Social worker without Health: household needs, no medical names in waiting lists. Storekeeper: no Finance dashboard; sponsor list without money.
9. Migration report: difference 0; flagged rows listed; a legacy sponsorship opens its old installments read-only.
10. Phone 390: one card per row, details and wizard full screen, no horizontal scroll.
