# Beneficiaries (families) + sponsors: the responsive redesign plan

> **What this is:** a redesign of every beneficiary and sponsor screen in `association_web`, so they all match the latest decisions and work on phone, tablet and desktop.
>
> **The design:** `BEN-SPONSOR-REDESIGN-PROTOTYPE.html`. Open it and use the «معاينة» switcher (bottom-left) for 390 / 768 / 1100 / 1440.
>
> **What it brings together:**
> - **Families:** `FAMILY-MODULE-PLAN.md` + `FAMILY-PROTOTYPE-DS.html` (already merged);
> - **UI redesign A:** sidebar A (collapse, rail, flyouts), pager A, report shell (`UIA-W-PLAN-REVISED.md`);
> - **BS changes:** priority, many case types, attachments, delete, open-ended sponsorships, dd/mm/yyyy (`BEN-SPONSOR-CHANGES-PLAN.md`);
> - **The sponsorship rules:** the late rule D1, advance payments, the dashboard D2–D7 (`SPONSOR-DASHBOARD-LATE-PLAN.md`);
> - **The sponsor model:** `SPONSOR-ERD.md` (sponsor = a non-Vendor supplier; kitchen meal, order and season sponsors).
>
> **The prompt:** `BEN-SPONSOR-REDESIGN-PROMPT.md`.

---

## 0. Scope

| Area | Screens |
|---|---|
| **Families** | the families list · «تسجيل أسرة جديدة» · the family page with 9 tabs (البيانات العامة, المستفيدون, الدخل والمصروفات, الاحتياجات, السكن, رأي الباحث, **الكفالات (new)**, المرفقات, السجل) · the waiting list |
| **Sponsors** | **the sponsors list (new page)** · **the sponsor profile (new)** with 6 tabs: الكفالات, المستحقات, المدفوعات, **رعاية المطبخ**, البيانات والإعدادات, السجل |
| **Sponsorships** | the sponsorships list · the sponsorship page (month grid, schedule, payments, payouts) · the create, payment, amend, suspend and cancel drawers · the sponsorship dashboard |
| **Shell** | the new «المستفيدون والكفالات» nav group, with sidebar A behaviour at every width |

**Out of scope:**
- no change to business rules, permissions or money logic;
- no new database table;
- the PDF/Word export (already built; only its menu moves);
- the Settings → «الأسر» pages (needs tree, lookups), which only get the shared responsive fixes.

## 1. Decisions (change any before running)

| # | Decision | Why |
|---|---|---|
| D1 | **IA:** a new module group **«المستفيدون والكفالات»** (icon `handHeart`) holding الأسر والمستفيدون, قائمة الانتظار, **الكفلاء والمتبرعون**, الكفالات and لوحة الكفالات. Finance keeps one «الكفالات» shortcut to the same route. Old routes redirect through `legacy-routes.ts`. | The social worker and the accountant follow the same family–sponsor story. One place for it, and gating stays per page. |
| D2 | **Permissions don't change.** Each page and button keeps its current code: `Inventory.Beneficiaries.*`, `Members.Health`, `Finance.Sponsorships.*`, `Suppliers.*`, `Kitchen.*`. A page the user can't open isn't shown in the nav, the flyout or the tabs. | No widening. |
| D3 | **Sponsors page = a view over Suppliers** with type ≠ Vendor. «إضافة كافل» creates a supplier with a donor type. The Suppliers page stays for vendors and keeps its own list. | `SPONSOR-ERD` D-FIN-2: one directory of outside parties. |
| D4 | **The sponsor profile has contact buttons** (اتصال `tel:`, واتساب `wa.me`, بريد `mailto:`) at the top and in every sponsor row. | No notification service: staff contact sponsors by hand. |
| D5 | **The family page gets a «الكفالات» tab** and a «كفالة جديدة» button that presets the family. The sponsorship drawer offers «مستفيد محدد (اختياري)» from the family's active members. | A sponsorship may name one member (the hybrid model). |
| D6 | **The month grid** is the main view of a sponsorship. It shows the computed statuses مدفوع, مدفوع مقدمًا, مدفوع جزئيًا مقدمًا, مستحق, متأخر, لم يبدأ, موقوف, ملغى and معفى, using the D1 late rule and the sponsor's grace days. The schedule table stays below it. | It answers «which months are paid or late?» at a glance, on every width. |
| D7 | **The payment drawer previews the allocation** after approval («ستُغطّي: نوفمبر 1,000، ديسمبر 500 جزئي — مقدمًا») and the leftover that stays income. It is computed on the client from the installments the page already has, and **labelled as a preview**; the server stays the authority. | Fewer wrong payments, with no new endpoint. |
| D8 | **Responsive = the 3 approved mixins only** (`styles/_breakpoints.scss`). No new breakpoint. The prototype's 1199 / 900 / 560 container queries map to the existing rail rule, drawer rule and `bp-phone`. Record the exact mapping in R0. | `UIA-W` W1: don't add breakpoints. |
| D9 | **Tables stack into cards on phones** through an additive `stack` mode on `ams-table` / `ams-paged-table`. Columns can be marked `main` (card title), `end` (top corner), `wide` (full row), `hidePhone`, `hideTablet` or `hideDrawer`. Nothing becomes a horizontal scroll at 390. | One pattern for all ~25 tables, instead of per-page CSS. |
| D10 | **Filters on narrow screens:** at the drawer width and below, the toolbar keeps search + sort + «فلاتر (n)». The rest moves into a **bottom sheet**. Applied filters show as removable chips. | Toolbars with 5+ selects overflow at 768. |
| D11 | **Tabs on phones become a select** («القسم»). Tablet keeps the scrollable tab bar with a fade edge. | 9 tabs can't fit 390. |
| D12 | **KPI cards:** a grid down to tablet, a horizontal snap-scroll strip on phones. | 6–7 KPIs would take 4 rows on a phone. |
| D13 | **Page actions:** one primary button stays visible (full width on phones). Secondary actions go into «⋯» or a menu (تصدير, تغيير الحالة, حذف). | Headers stay one line. |
| D14 | **Drawers:** 560 on desktop; full screen at the phone width with a sticky footer; the filter drawer is a bottom sheet. Long forms (register) get a sticky save bar. | Thumb reach. |
| D15 | **The family delete action** is always visible in «⋯». When it isn't allowed, the dialog explains why: not Inactive, or linked (the server's `InUse` list). | BS-A4 rule, explained instead of hidden. |
| D16 | **Kitchen sponsor tab:** read-only, three short lists (meals sponsored by default, sponsored production orders, season sponsorships with the pledge «للعلم»). Each links to its kitchen page when the user has `Kitchen.*.View`; otherwise the tab is hidden. | `SPONSOR-ERD` §8. |
| D17 | **Health:** without `Members.Health` no medical need, line, document, attachment, health column or link is requested or shown. A count label («n احتياج طبي مخفي», «n مستند طبي مخفي») takes its place. | Already the rule (FAM rule 13); the redesign must not regress it. |
| D18 | **Numbers and dates:** money «1,500 ج.م», with Latin digits isolated LTR; dates dd/mm/yyyy through the existing `formatDate`; codes (BEN_, SPN_, INC_, NED_) LTR. | The BS-W0 rules, unchanged. |

## 2. The responsive contract (every redesigned page)

| Width (test widths) | Shell | Content |
|---|---|---|
| **≥1200** (1440) | sidebar expanded; the edge toggle collapses it to the rail (`ams.sidebar.collapsed`) | full tables; toolbars inline; tabs as a bar; KPI grid |
| **rail band** (1100) | rail with hover/focus flyouts (UIA-S) | columns marked `hideTablet` hidden; dashboard tiles 2 per row; forms 2 columns |
| **drawer** (768) | burger → off-canvas drawer with a scrim; Esc closes it and focus returns | filters → «فلاتر» sheet; columns marked `hideDrawer` hidden; secondary actions in «⋯» |
| **phone** (390) | as drawer, with a 56 px top bar; the date chip hidden | tables as cards; tabs → select; KPI strip; drawers full screen; one-column forms; primary action full width |

**Rules on every page at every test width:**
- `scrollWidth ≤ clientWidth` (except the intended scrollers: tab bar, segments, KPI strip, wide tables above the phone width);
- touch targets ≥ 32 px (40 px for primary actions on phones);
- no text cut without a tooltip or `title`;
- axe 0 serious issues.

## 3. Shared UI work (`ui/`, additive, each with a spec)

| # | Piece | What |
|---|---|---|
| U1 | `ams-table` **stack mode** | `[stack]="true"` and per-column `stackRole: 'main' \| 'end' \| 'wide' \| 'action'` + `hideAt: 'phone' \| 'drawer' \| 'tablet'`. Below `bp-phone`, each row is a card with `data-label` captions. Keyboard: Enter on a clickable row navigates. **Also through `ams-paged-table`** (template forwarding is proved by a spec, as in UIA-P). |
| U2 | `ams-filter-bar` | Slots: search, inline filters, sort, «فلاتر (n)» → `ams-sheet` at the drawer width. It emits chips; «مسح الكل» clears them. Filter state sits in the URL (`paging-query.ts` pattern), and `page` resets to 1. |
| U3 | `ams-sheet` | A bottom-sheet variant of the existing drawer (OverlayStack, `isTop()`, focus-return). |
| U4 | `ams-tabs` | The existing tab bar + a select fallback at `bp-phone`. Tabs keep the URL `/…/:tab`. Counts are shown. |
| U5 | `ams-kpi-row` | A grid that becomes a snap strip at `bp-phone`; tones `warn`, `danger`, `accent`. |
| U6 | `ams-page-header` | Title, subtitle, crumb, avatar slot, status-pill slot, a primary action and an overflow menu. At `bp-phone` the primary action is full width. |
| U7 | `ams-contact-links` | phone (`tel:`), WhatsApp (`wa.me/2…`), email, in compact (icons) and full form; Arabic `aria-label`s. |
| U8 | `ams-month-grid` | Input: installments + the status function. Tiles with month, paid/expected, a bar and a status label; the current month ringed; a legend. 3 columns at `bp-phone`. Status logic stays in the existing `monthStatus` / `monthLegend` (BS-W5b); **don't duplicate it**. |
| U9 | `ams-attachment-gallery` | The existing BS-W3 thumbnails, lightbox and file rows, restyled into a responsive grid (2 columns on phones). Reuses `BlobUrlCache`, `failed` and `withParsedBlobError` unchanged. |
| U10 | sticky form footer | `.form-footer--sticky` for long page forms (register, family edit). |

**No new colour or font.** Use the tokens only; the hex gate stays at 0. Add `--accent-*` **only if** the BS-W5b «مدفوع جزئيًا مقدمًا» accent token isn't already in the design tokens (check in R0).

## 4. Screens (the prototype is the reference; the labels are the prototype's)

### 4.1 Families

- **The list:**
  - header: «تصدير» menu (CSV, blank form PDF/Word) + «تسجيل أسرة جديدة»;
  - KPIs: total, active, waiting, active members, open needs, **sponsored families**;
  - the filter bar (governorate, status, priority, case type, «بها انتظار», + the existing FAM needs and money filters in the sheet); sort: priority, lowest net, needs cost;
  - columns: family (avatar, name, head, BEN_), status, priority, address (`hideTablet`), case-type chips (`wide`), members, net, per person (`hideDrawer`), open needs + waiting (`hideTablet`), **active sponsorships**;
  - pager A.
- **Register:** the FC-W0 form, re-laid out: g4 → g2 → g1, live NID derivation, a sticky save bar.
- **The family page:**
  - header: avatar, name, status, priority, BEN_, address, «منذ»; actions تغيير الحالة, تصدير ▾, **«كفالة جديدة» (primary)** and «⋯» (تعديل، حذف);
  - 7 KPIs, including **active sponsorships · x ج.م/شهر**;
  - the 9 tabs (D11).
- **The الكفالات tab:** the sponsorships table (number + purpose, status, sponsor, amount + preset, from/to or «مفتوحة», **this month's status**, late), + «كفالة جديدة» with the family preset.
- **The المرفقات tab:** a drop zone; the gallery (U9); file rows; the medical count label without Health.
- **The waiting list:** a segmented control (families / beneficiaries / need lines) with counts and days waited, as tables with the stack mode.

### 4.2 Sponsors

- **The list:**
  - header + «إضافة كافل»;
  - KPIs: active sponsors, active sponsorships, monthly commitment, collected this month / required, arrears (danger), paid in advance (accent);
  - filters: search (name, phone), type, «عليه متأخرات»;
  - columns: sponsor (avatar, name, type, contact person), status, **contact (U7)**, active sponsorships, monthly commitment (`hideTablet`), this month paid / required, late, last payment (`hideDrawer`);
  - sorted by total due.
- **The profile:**
  - the header with type, contact person and «منذ»;
  - actions «تسجيل دفعة» + «كفالة جديدة» (with the sponsor preset);
  - the contact bar (U7, full);
  - 6 KPIs;
  - tabs: الكفالات · المستحقات (open installments due up to next month: period, status, for whom, required, remaining; plus the grace note) · المدفوعات (INC_, status, amount, sponsorship, method) · رعاية المطبخ (D16) · البيانات والإعدادات (supplier fields, grace days, the advance rule in words) · السجل.

### 4.3 Sponsorships

- **The list:**
  - status segments with counts (الكل، مسودة، نشطة، موقوفة، مكتملة، ملغاة);
  - search (SPN_, sponsor, family); preset; fund; «متأخرة فقط»; CSV;
  - columns as in the family tab, plus the sponsor;
  - pager A.
- **The sponsorship page:**
  - header: SPN_, status, sponsor link, family › member link;
  - actions by status: Draft تفعيل/تعديل · Active تسجيل دفعة + إجراءات ▾ (تعديل المبلغ، إيقاف، إكمال، إلغاء) · Suspended استئناف/إلغاء · Completed إعادة فتح;
  - banners: Draft explanation, suspended-from, **pending payment not yet allocated**;
  - 6 KPIs (installment, due to date, collected, late, advance, paid out);
  - **the month grid (U8)**; details; the payments table; the payouts table («يدوي عبر مصروف معتمد»).
- **The drawers:**
  - **new:** sponsor (active donors only), family, optional member, amount, fund, preset segments, start date (`ams-field kind="date"`), **no end date** (a read-only note), purpose;
  - **payment** (D7);
  - amend, suspend from, cancel (with reason, and the pending-payment rule in words).

### 4.4 The dashboard (BS-W5b content, new layout)

- **Filter card:** from (1/1) / to (today) / fund / «تطبيق».
- **Tiles** (12-column grid, 3 per row → 2 → 1):
  - required this month with a progress bar, collected and remaining;
  - late from earlier months (danger);
  - last month: collected / paid out;
  - the range: collected / paid out;
  - active sponsorships / sponsors + advance.
- **«الكفلاء — المطلوب»:** the table with contact links, sorted by total due; a row opens the sponsor's المستحقات tab; «عرض الكل» opens R-S2 with the same month.
- **All numbers come from the API** (no `reduce` over rows in the component; the grep proof from UIA-R).

## 5. API touches (only if R0 proves a gap; additive, read-only)

| Gap | Fix (smallest) |
|---|---|
| The sponsors list needs, per sponsor: active count, monthly commitment, this month required/paid, late, advance, last payment | Prefer **R-S2** (`/finance/reports/sponsorships/sponsors-due?onlyWithDue=false`, paged) joined with the supplier directory on the client. **Only if R-S2 can't list sponsors with nothing due:** add `GET /api/finance/sponsors/summary` (`Finance.Sponsorships.View`, fund-scoped, set-based, the same definitions as `SPONSOR-DASHBOARD-LATE-PLAN` §1). |
| The family «الكفالات» tab | Use the existing per-family sponsorships read (renamed in FC-A1). Add `thisMonthStatus` and `late` to its DTO **only if** they aren't there (computed with the same calculator as the detail). |
| The kitchen tab | If no per-sponsor read exists: `GET /api/kitchen/sponsors/{supplierId}/summary` → `{meals[], orders[] (last 20), seasons[]}` (`Kitchen.*.View`), from `Meals.SponsorSupplierId`, `ProductionOrders.SponsorSupplierId` and `SeasonSponsors`. |
| The sponsor's open dues | Use `GET /sponsors/{id}/sponsorships` + each detail's installments if the count is small (≤ 10). Otherwise add `GET /api/finance/sponsors/{id}/dues`. |

**Every API addition:**
- `build -warnaserror`, format, resx, the `bs` + `fin5` suites, plus a proof that it equals SQL;
- its own commit on `claude/ben-sponsor-redesign` in `accosiation_api`.

**No migration.**

## 6. Phases (one session, one branch per repo)

| Phase | Repo | Content |
|---|---|---|
| **R0** | both, read only | Reconnaissance: the current web files for every screen in §4; the `_breakpoints.scss` mixins and the mapping (D8); the `ams-table` / `ams-paged-table` API; the overlay/drawer primitives; the BS-W5b status helpers; the IA entries and legacy routes; the e2e selectors that the redesign touches; the §5 gaps (decide each, with file:line); the accent token; a screenshot baseline of every in-scope page at 390/768/1100/1440 into `docs/redesign-shots/before/`. Write `docs/REDESIGN-RUN-STATE.md`. |
| **R1** | web (+api if §5) | Shared UI U1–U10 with specs, then the §5 API reads if any. |
| **R2** | web | IA (D1), nav group, legacy redirects, `ia.spec` (unique icons per module), flyout and pins still pass. |
| **R3** | web | Families: list, register, family page and all 9 tabs, waiting list. |
| **R4** | web | Sponsors: list, profile, 6 tabs, the «إضافة كافل» drawer. |
| **R5** | web | Sponsorships: list, page, month grid, all drawers (payment preview D7), dashboard. |
| **Z** | both | The full regression, the after-screenshots, the acceptance walk, the report. |

**Commits:** one per phase, pushed; a draft PR per repo; PRs stay draft.

## 7. Gates (end of every phase)

- **Web:**
  - `ng lint` (no boundary errors, no new `eslint-disable`), the production build, all specs;
  - the hex, date and NameEn gates = 0;
  - axe 0 serious issues on every touched page;
  - **the responsive sweep** at 390 / 768 / 1100 / 1440 over every route in §4 and every tab: `scrollWidth ≤ clientWidth`, no element outside the viewport except the allowed scrollers;
  - w12 for all roles (0 × 403, no GUID, no ISO date on screen);
  - the existing e2e suites (fam*, fc*, bsw*, uia*, w10, w12), adjusted only where the DOM legitimately changed, **old selector → new selector listed**.
- **API (only if §5 was used):** build, format, resx, `bs`, `fin5`, the new endpoint's SQL proof.
- **Health proof (R3–R5):** a user without `Members.Health` → 0 medical requests in the network log, and the hidden-count labels show.

## 8. Acceptance (on dev, through the real login)

1. At 390, a social worker can open the families list, filter by priority through the sheet, open a family, switch tabs with the select, add an attachment and see it as a thumbnail, **with no horizontal scroll anywhere**.
2. At 768 the drawer nav opens and closes with Esc. At 1100 the rail flyout opens on the last module without clipping. At 1440 the collapse is remembered after a reload.
3. From a family: «كفالة جديدة» → the sponsor and member chosen → saved as a Draft → activated → the month grid shows 12 months ahead, the first one «مستحق».
4. Paying 6,000 on 1,000/month shows 6 months «مدفوع / مدفوع مقدمًا»; the preview in the drawer said the same before saving. A started unpaid month shows «متأخر» from day 1.
5. The sponsors list sorts by total due, and calling or WhatsApp-ing a sponsor works from the row and from the profile.
6. The kitchen tab of a meal sponsor lists their meals, orders and seasons.
7. The dashboard tiles equal the API, and the API equals SQL (the BS-A9 proof re-run).
8. The Accountant, the Storekeeper and a role without Health: 0 × 403, and no medical data anywhere.

## 9. Before you start (your part)

1. Both repos on a clean, pulled `master`; the dev API + DB running; the test users for every role.
2. Copy into `association_web/docs/`: this plan, `BEN-SPONSOR-REDESIGN-PROTOTYPE.html`, `FAMILY-PROTOTYPE-DS.html`, `SPONSOR-DASHBOARD-LATE-PLAN.md`, `SPONSOR-ERD.md`, `UIA-W-PLAN-REVISED.md`.
3. Put the `.claude/settings.json` from the prompt file in the parent folder.
4. Start Claude Code in the parent folder and paste the prompt. Expect a long run.
