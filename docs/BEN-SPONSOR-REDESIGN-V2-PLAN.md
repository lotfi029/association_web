# Beneficiaries and sponsors redesign v2: the plan (adopted decisions)

> **What this is:** the redesign plan updated with your choices. It **replaces** `BEN-SPONSOR-REDESIGN-PLAN.md` wherever they differ. Anything not mentioned here (screens §4, the responsive contract §2, the acceptance items) stays as written in v1.
>
> **Design:** `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`. **Prompt:** `BEN-SPONSOR-REDESIGN-V2-PROMPT.md`.
>
> **Revision 2:**
> - the left facet panel is for **desktop only**; tablet and phone keep the previous filters;
> - **sponsorships stay in Finance**: their screens, filters and settings are not moved into this module.
>
> **Revision 3:** **forms (A6).** No more side drawers in this module:
> - **long forms** use a **side panel with steps (M6)**;
> - **short forms and confirms** use a **centered dialog (M1)**.
>
> See §5b. Design reference: `FORMS-PRESENTATION-OPTIONS.html` (M1, M6) and the prototype v2, where every module form is built this way.

---

## 0. Your decisions

| # | Decision | Effect |
|---|---|---|
| **A1** | **The sidebar stays as it is.** | No change to its look or behaviour (sidebar A: collapse, rail, flyouts, drawer). Only its **items** change: the group label and the new «إعدادات الوحدة» entry (A4). |
| **A2** | **Filters = option F3, panel on the LEFT, on DESKTOP ONLY (≥1200).** | On desktop: a facet panel with a count per value, multi-select and instant apply. It sits on the left of the list (the inline end in RTL), the results card on the right, with a «إخفاء/إظهار الفلاتر» button. **Tablet and phone keep the previous behaviour (v1 D10):**<br>• the rail band (901–1199): 3 inline selects + «فلاتر (n)»;<br>• the drawer width and phone (≤900): search + «فلاتر (n)» only.<br>«فلاتر» opens the filters as selects in the drawer (a bottom sheet on phones) with «عرض n نتيجة». **Both views share one filter state:** a group with several values chosen on desktop shows as «n قيم» in its select. Applied filters show as chips on every width. |
| **A3** | **Pagination stays as it is (pager A)**, but the **default page size becomes 20** (was 50). | Sizes offered: 20 / 50 / 100. A URL with no `pageSize` means 20. Old links with `pageSize=50` still open at 50. This applies **app-wide**, not only in this module. |
| **A4** | **Every Settings form that belongs to this module moves into the module.** | A new page, «إعدادات المستفيدين والكفلاء» (`/beneficiaries/settings/:section`), with a section list (§3). The main «الإعدادات» hub loses these panels and shows a «انتقلت» banner with a link. Old Settings URLs redirect. |
| **A5** | **Terminology:** «الأسرة» → **«المستفيد»** in the UI, and the head of the family → **«العائل»**. | The module is «المستفيدون والكفلاء»; the list is «المستفيدون»; a person in it is a «فرد» («أفراد الأسرة»). Glossary in §2. |
| **A6** | **Forms: M6 for long forms, M1 for the rest.** | **Long** (more than 6 fields, or a list inside): a side panel with steps, a vertical step list showing each step's state, a progress bar, checking at each «التالي», a review step, «حفظ الآن» when editing. **Short** (6 fields or fewer) and every confirm: a centered dialog. Applies to every form in this module (§5b). Finance's sponsorship forms and the filter sheet keep their current drawer. |

**Unchanged:**
- business rules, permission codes and grants, money logic;
- the database: no migration, no table rename. The API's `Family` / `Beneficiary` names stay (§2.3).

## 1. Module navigation (sidebar items only)

| Item | Route | Gate (unchanged codes) |
|---|---|---|
| **المستفيدون والكفلاء** (group, `handHeart`) | — | any child visible |
| المستفيدون | `/beneficiaries` | `Inventory.Beneficiaries.View` |
| قائمة الانتظار (badge) | `/beneficiaries/waiting` | `Inventory.Beneficiaries.View` |
| الكفلاء والمتبرعون | `/sponsors` | `Suppliers.View` |
| **إعدادات الوحدة** | `/beneficiaries/settings/:section` | the lookup permission found in R0 (`Settings.View`); shown if the user can open at least one section |

**Sponsorships stay in Finance (owner's decision; replaces v1 D1):**
- «الكفالات» and «لوحة الكفالات» keep their current Finance routes, nav place and gates. **They don't move into this module.**
- They are still restyled (v1 §4.3–4.4), with the new labels (§2).
- The sponsorships list keeps its **previous filters**: status segments + inline selects (preset, fund, «متأخرة فقط») + search. No facet panel.
- The sponsorship defaults (grace days, default fund, category) stay in **Finance settings**.
- The links between the modules stay as plain links: the beneficiary «الكفالات» tab, the sponsor profile and «كفالة جديدة» open the Finance pages and drawers.

**Redirects (`legacy-routes.ts`, query kept):**
- `/families/*` → `/beneficiaries/*`;
- the old settings URLs → their new section.

## 2. Terminology (A5)

### 2.1 Glossary: every screen, menu, toast, error, CSV header and export

| Concept (API name) | Old UI | **New UI** |
|---|---|---|
| Household (`Family`) | الأسرة / الأسر | **المستفيد / المستفيدون** (record names such as «أسرة محمد أحمد» stay data) |
| Household number (`FamilyNumber`, BEN_) | رقم الأسرة | **رقم المستفيد** |
| Person (`Beneficiary`) | المستفيد / المستفيدون | **الفرد / أفراد الأسرة** |
| Head (`IsHead`) | رب الأسرة | **العائل** |
| Relation value «رب الأسرة» | رب الأسرة | **العائل** (display label; see 2.3) |
| Register | تسجيل أسرة جديدة | **تسجيل مستفيد جديد**: sections «بيانات المستفيد» + «العائل» |
| Set head | تعيين ربًّا / تغيير رب الأسرة | **تعيين عائلًا / تغيير العائل** |
| Family statuses | نشطة، موقوفة، غير نشطة | **نشط، موقوف، غير نشط** (قائمة انتظار unchanged) |
| Waiting list tabs | الأسر · المستفيدون · بنود الاحتياج | **المستفيدون · الأفراد · بنود الاحتياج** |
| Sponsorship «for whom» | الأسرة › المستفيد | **المستفيد › الفرد** («فرد محدد (اختياري)») |
| Export menu | ملف الأسرة | **ملف المستفيد** |

### 2.2 Other modules

These say **«المستفيد»** where the household is meant:
- the finance payee and borrower;
- inventory distributions and returns;
- kitchen meal lines;
- reports, the global search group and home.

Write the list **old → new (file:line)** in PROGRESS.

### 2.3 Where the rename stops

- **Labels only.** The API contracts, DB names and permission codes stay as they are. Arabic resx labels are changed in the API **only** for user-facing text that the API itself produces: error `detail` messages, the export templates (`ملف المستفيد`, `العائل`) and CSV headers. **CSV column order is unchanged.**
- **Relation «رب الأسرة»:** if R0 finds it stored as an **enum**, change the display label only. If it is stored as **Arabic text**, map it at display (`العائل`) and **don't change the data** (no migration). Record which case it is.
- **The web data layer** keeps the API names (`family`, `beneficiary`). Only templates, labels and routes change. Add one `terms.ts` constant map, so a future wording change is one file.

## 3. Module settings (A4)

### 3.1 The page

A section list (sticky, on the right) + a panel. Below the drawer width the list becomes a select («القسم»). Each lookup panel works the same way:
- search; a parent filter where relevant;
- table: name, status (مفعّل/معطّل), an extra column, «مستخدم في» (usage count);
- «إضافة» / «تعديل» drawer; «تعطيل / تفعيل»;
- **never delete**.

### 3.2 Sections

| Group | Section | Moved from (R0 confirms) | API (unchanged) |
|---|---|---|---|
| العنوان الموحّد | المحافظات (+ NID code) · المراكز والأقسام (filter by governorate) · القرى والشياخات (filter by centre) | Settings → الأسر | address lookups CRUD |
| بيانات المستفيد | أنواع الحالة · الأولويات (rank + colour token) · حالات الدخل | Settings → beneficiaries / BS-W2 priorities | existing |
| بيانات الأفراد | الحالة الاجتماعية · التعليم · العمل · الحالة الصحية | Settings → FAM lookups | existing |
| الدخل والمصروفات | أنواع الدخل · أنواع المصروفات | Settings → الأسر | existing |
| الاحتياجات | **شجرة الاحتياجات** (the existing tree editor, moved as is) · أنواع المستندات | Settings → الأسر | existing |

**Not moved:** the sponsorship settings stay in Finance settings, and the Finance hub card says so.

### 3.3 Rules

- **Move, don't copy.** Reuse the existing panel components under the new route and **remove** their registration from the main Settings hub. One component, one place.
- **Gates unchanged:** each section keeps the permission it had. A user without it doesn't see the section, and the nav item hides when no section is visible.
- **The main «الإعدادات» hub** shows the banner «إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها» + «فتح إعدادات الوحدة». The other modules' cards are unchanged.
- **Health:** the needs tree keeps hiding sensitive roots without `Members.Health` («n فئة حساسة مخفية»).

## 4. Facet filters (A2)

### 4.1 Component `ams-facet-panel` (in `ui/`)

**Inputs:**
- `groups: {key, label, options:{value,label}[], collapsed?}[]`;
- `selected: Record<key, string[]>`;
- `counts: Record<key, Record<value, number>>`.

**Output:** `selectedChange`.

**Rendering:**
- a sticky card on the **left** (the inline end);
- collapsible groups (`<details>`); a count beside each value; values with 0 results dimmed but selectable;
- «مسح الكل».

**Companions:**
- `ams-facet-chips`;
- a `facetLayout` wrapper: a grid with `minmax(0,1fr) 252px`, the results first in the DOM, `hidden` toggled by «إخفاء الفلاتر» and remembered per user in safe-storage `ams.facets.hidden`.

**Desktop only.** The panel renders only at desktop width (above the rail band, using the existing mixins only). Below it:
- the `facetLayout` collapses to one column and the panel isn't rendered;
- the **previous filter UI** (v1 D10/U2/U3) takes over, fed by the same state and the same facet counts:
  - in the rail band, `ams-filter-bar` with the first 3 groups as inline selects;
  - «فلاتر (n)» → `ams-sheet` with every group as a select (the counts in the options, «n قيم» when a group has several values) and «عرض n نتيجة».
- The chips show on every width.

**State:** in the URL as `f.<key>=a,b` through `paging-query.ts`; `page` → 1 on change.

**Accessibility:**
- checkboxes with labels;
- the group's `summary` is a button;
- the count is read as «n نتيجة»;
- axe clean.

### 4.2 Lists and their facets

| List | Facet groups |
|---|---|
| المستفيدون | الحالة · الأولوية · المحافظة (the governorate list stays short: the panel shows the governorates; centre and village are added as **dependent groups** once one governorate is chosen) · نوع الحالة · الكفالة (مكفول / غير مكفول) · الاحتياجات (مفتوحة / بها انتظار; medical roots **never** without Health) · الدخل (صافي سالب / بلا دخل) |
| الكفلاء والمتبرعون | نوع الكافل · الحالة · المستحقات (متأخرات / مطلوب هذا الشهر / مدفوع مقدمًا) · رعاية المطبخ (only with Kitchen view) |
**No facets:**
- the waiting list keeps its 3 segments;
- the **sponsorships list (Finance) keeps its previous filters**.

### 4.3 API support (R1, additive, read-only)

- **Multi-value filters** on the 2 list endpoints (families and the sponsors source; `status=1,2`): add them where R0 finds single values only. Old single-value calls keep working.
- **Counts:** `?facets=true` returns `facets: {key: {value: count}}` beside the page.
  - Each group's counts apply **every other** active filter and the search, never its own.
  - Set-based: one grouped query per group, no per-row work.
  - The same permission and fund scope as the list.
  - Health-gated groups are absent without the permission.
- **Proof:** for 3 filter combinations, each count equals SQL, and selecting a value returns exactly that count of rows.

## 5. Pagination (A3)

- Change the default to **20** in:
  - `ams-pager` / `ams-paged-table`;
  - `core/paging/paging-query.ts`;
  - every list that hard-codes 50 (grep `pageSize`, `50`, `size = 50`);
  - **and** the API's default `PageSize` where a list endpoint defaults to 50 (R0 lists them; changing an API default is a one-line change per endpoint).
- No other pager change (A1/A3: "as it is").
- **Proof:** the grep table before/after; a list opened with no query requests `pageSize=20`; `?pageSize=50` is still honoured.

## 5b. Forms (A6)

### 5b.1 Two shared components (in `ui/`, both on the existing OverlayStack, `isTop()` and focus-return)

**`ams-dialog` (M1)**

| Item | Spec |
|---|---|
| Sizes | `sm` 460 / `md` 620, centered on a scrim |
| Header | title + subtitle (the record, e.g. «أسرة محمد أحمد») + ✕ |
| Body | scrolls inside the dialog |
| Footer | the primary «حفظ» first, then «إلغاء». A `danger` variant for confirms («حذف نهائي»). |
| Phone (`bp-phone`) | a bottom sheet, full width, max 92% height, the primary button full width |
| Keyboard | Esc closes; focus starts on the first field and returns to the opener |

**`ams-form-wizard` (M6)**

| Item | Spec |
|---|---|
| Panel | slides in from the inline start (the right), width 800 (min 94%); the page stays visible under a scrim |
| Header | title + subtitle + «الخطوة n من m»; a progress bar under it |
| Step list (vertical, 210 px) | number/✓, name, and a state: مطلوب · اختياري · مكتمل · ناقص (red) · قبل الحفظ. **Clicking a step jumps to it:** backwards always, forwards only through valid steps, any step when editing. |
| Steps | a typed `steps: {title, fields/template, required: [field, message, test?]}[]` + an optional review step (a 2-column `dl` of the entered values) |
| Footer | «التالي» / «السابق» / «حفظ» on the last step; **«حفظ الآن»** when editing; «إلغاء» |
| Validation | the current step on «التالي»; every required step on «حفظ» (it jumps to the first invalid step). Errors show under each field with a red border; focus moves to the first error; an error clears as you type. |
| Animation | the panel slides in **only on open**, not on every step |
| Drawer width (≤900) | panel 640; the steps become a horizontal strip across the top |
| Phone | full screen; only the current step is named; the primary button full width |

**Shared field helpers:** an `ams-field` error state, the `nid` field with live derivation (date of birth · age · gender), a segmented control, a multi-checkbox. Reuse what exists; add only what is missing.

### 5b.2 Every form in the module

| Form | Type | Steps / fields |
|---|---|---|
| **تسجيل مستفيد جديد** (replaces the register page; `/beneficiaries/new` opens the panel on the list) | M6 | العنوان · بيانات المستفيد · العائل · بيانات العائل · المراجعة. **One request** on save (unchanged API). |
| تعديل بيانات المستفيد | M6 (edit) | بيانات المستفيد · العنوان · المراجعة |
| إضافة / تعديل فرد | M6 (edit for تعديل) | البيانات الأساسية · الهوية · التعليم والعمل · الصحة (Health only, otherwise a note) · المراجعة |
| تغيير العائل | M6 | العائل الجديد (a warning under 18) · السبب (kind, old head stays/deceased/left, text) · صلات الأفراد (prefilled) · المراجعة |
| إضافة بند احتياج (and «+ بند» on a need) | M6 | الفئة والفرد (only eligible people; «مستبعَد n …» with the rule) · البند · الكمية والتكلفة (unit and cost prefilled from the node; Waiting → the existing waiting prompt after save) · المراجعة |
| السكن | M6 (edit, no review) | المسكن · الحالة والأجهزة |
| رأي الباحث والمراجع | M6 (edit, no review) | رأي الباحث · توصية المراجع |
| تغيير حالة المستفيد | M1 sm | status (segments) + reason |
| وضع في الانتظار / إنهاء الانتظار | M1 sm | reason / confirm |
| وفاة / ترك الأسرة | M1 sm, danger | kind + date + reason |
| بند دخل / مصروف | M1 md | type · for whom · amount · linked need line · note |
| مستند احتياج · مرفق | M1 md / sm | type · line · date · note · file (upload rules unchanged) |
| إضافة / تعديل كافل | M1 md | name · type · phone · email · contact · grace days |
| Settings value (every lookup in §3) · needs-tree node / root | M1 sm | as today's fields |
| Every confirm (حذف المستفيد, حذف المرفق, «لا يمكن الحذف» with the blockers) | M1 sm, danger | — |
| **Not changed:** the Finance sponsorship forms (كفالة جديدة, تسجيل دفعة, تعديل المبلغ, إيقاف, إلغاء) and the tablet/phone filter sheet | current drawer | — |

**Phone gap closed:** «تعيين عائلًا» is also in each member's «⋯» menu, since the row button is hidden on phones.

### 5b.3 Rules

- **No field, validation, API or permission change.** Only the container changes.
- **Remove the module's uses of the side drawer** (grep for the drawer component under `features/beneficiaries/**`, `features/sponsors/**` and the settings sections). Finance keeps it.
- **Unsaved changes:** closing a wizard with edits asks «تجاهل التغييرات؟». A dialog with edits does the same.
- **e2e:** keep the existing `data-testid`s on the form roots and the fields. The open/close selectors change and are listed under `## SELECTOR CHANGES`.

## 6. Phases (one session; branch `claude/ben-sponsor-redesign-v2` in each repo touched)

| Phase | Repo | Content |
|---|---|---|
| **R0** | both, read only | v1 R0 items, plus: the Settings inventory (every panel, route, component and permission that §3 moves), where `SponsorshipGraceDays` is edited today, the storage of the relation «رب الأسرة», multi-value support and default `PageSize` per list endpoint, every hard-coded page size of 50 in the web, every UI string for الأسرة / رب الأسرة / المستفيد (counts per file), and the export and CSV strings in the API. Baseline screenshots. |
| **R1** | api | §4.3 facets + multi-value (families and sponsors); §5 the API default page sizes; §2.3 the user-facing API strings (errors, export, CSV headers); the v1 §5 read gaps if R0 still finds them. Gates + SQL proofs. |
| **R2** | web | Shared: `ams-facet-panel` (desktop) + chips + layout, and the previous filter bar + sheet (v1 U2/U3) for tablet/phone on the same state; the pager default of 20; `terms.ts`; the settings page shell (section list / select); **`ams-dialog` (M1) + `ams-form-wizard` (M6) with their specs (§5b.1)**. Plus v1 U1 and U4–U10 if not already present. |
| **R3** | web | Terminology sweep (§2) across the whole app + the `/beneficiaries` routes + redirects + the nav items (§1; Finance nav untouched). |
| **R4** | web | The settings move (§3): sections, redirects, the main hub banner (the sponsorship settings stay in Finance). |
| **R5** | web | Beneficiaries screens (v1 §4.1) with the filters (§4), the new labels, the «إعدادات الوحدة» links, and **every beneficiary form moved to M6 / M1 (§5b.2)**; the settings sections' forms (R4) to M1. |
| **R6** | web | Sponsors (v1 §4.2, with filters §4, sponsor form → M1) in this module; sponsorships + dashboard (v1 §4.3–4.4) restyled **in place in Finance**, with their previous filters and their current drawers. |
| **Z** | both | Full regression, the responsive sweep, after-screenshots next to the prototype v2, the acceptance walk, the report. |

**Commits:** one per phase; draft PRs; never merge.

## 7. Gates

The v1 §7 gates still apply, plus:
- **terms gate:** `rg -n "رب الأسرة|الأسر والمستفيدون|تسجيل أسرة" src` = 0 (allowed only in `terms.ts` comments and the redirects);
- **settings gate:** no module panel registered under the main Settings hub (grep the hub's section registry);
- **page-size gate:** no `50` default left (the grep list is empty or justified);
- **the facet proofs (§4.3)** and a filter e2e per list (beneficiaries, sponsors):
  - 1440: tick 2 values in the left panel → the chips show, the counts update, the rows equal the count;
  - 1100: the panel isn't rendered; the inline select and «فلاتر» apply the same filters;
  - 390: «فلاتر» → the sheet → «عرض n نتيجة» → the same rows.
  - **The same URL gives the same rows at every width.**
- **Finance nav diff:** «الكفالات» and «لوحة الكفالات» are still in Finance with their old routes.
- **forms gate:** `rg` for the side-drawer component under the module's feature folders = 0. Every form in §5b.2 has an e2e at 1440 and 390:
  - open, save empty → errors under the right fields (and, in a wizard, the step marked «ناقص»);
  - fill, save → the row or record updates;
  - Esc closes and focus returns.
- **Wizard specs:** jump rules, «حفظ الآن», the review step, animation only on open, and a phone layout without horizontal scroll.

## 8. Acceptance (adds to v1 §8)

1. The sidebar looks and behaves exactly as before; its group reads «المستفيدون والكفلاء» and has «إعدادات الوحدة».
2. On the beneficiaries list at 1440 the filters are on the **left**, with counts. Ticking «عالية» + «المنيا» shows 2 chips and the matching number of rows. At 1100 and 768 there is no left panel (the previous filter bar instead), and at 390 «فلاتر» opens a bottom sheet. The same filters give the same rows everywhere.
2b. «الكفالات» and «لوحة الكفالات» are still under «الحسابات», with the old routes and the old filters, restyled. The sponsorship settings are still in Finance settings.
3. Every list opens at 20 rows per page.
4. No screen says «رب الأسرة» or «الأسر والمستفيدون». The family page says «العائل» and «أفراد الأسرة». Finance, inventory and kitchen pickers say «المستفيد». The PDF export says «ملف المستفيد».
5. Every lookup in §3 is edited from «إعدادات الوحدة». The main Settings hub has none of them, only the banner. Old settings links land on the right section. The sponsorship settings are unchanged in Finance.
6. Roles without a section's permission don't see it; without Health the sensitive needs roots stay hidden.
7. **Forms:**
   - «تسجيل مستفيد جديد», «إضافة فرد», «تعديل بيانات المستفيد», «تغيير العائل», «إضافة بند احتياج», السكن and رأي الباحث open as the side panel with steps;
   - every other form and every confirm opens as a centered dialog (a bottom sheet on phones);
   - no side drawer is left in the module;
   - the Finance sponsorship forms are unchanged.

## 9. Before you start

1. Both repos on a clean, pulled `master`; the dev stack up; test users for every role.
2. Copy into `association_web/docs/`:
   - this plan;
   - `BEN-SPONSOR-REDESIGN-PLAN.md` (v1, for §2 and §4);
   - `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html`;
   - `FORMS-PRESENTATION-OPTIONS.html` (M1 and M6);
   - `FAMILY-PROTOTYPE-DS.html`;
   - `SPONSOR-DASHBOARD-LATE-PLAN.md`;
   - `SPONSOR-ERD.md`;
   - `UIA-W-PLAN-REVISED.md`.
3. The `.claude/settings.json` from the prompt, in the parent folder.
4. **If the v1 run already started:** let it finish and run v2 on top of its branch (R0 reads its RUN-STATE). If v1 never ran, run **only** v2 (it includes v1).
