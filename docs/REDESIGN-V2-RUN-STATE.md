# Redesign v2 - run state

## STATUS

- **RUN COMPLETE** — R0–R6 and Z done; no blockers.
- **Branch (both repos):** `claude/ecstatic-darwin-eei3h0` - the session's mandated development branch (see D-1).
- **Last commit:**
  - web: `RD2-Z: verification`, draft PR https://github.com/lotfi029/association_web/pull/23;
  - api: `1352db6` (RD2-R1), draft PR https://github.com/lotfi029/association_api/pull/38.

## PHASES DONE

| phase | web commit | api commit | date | notes |
|---|---|---|---|---|
| R0 | `3c5e7eb` | `f762945` | 2026-11-03 | recon, prototype 210 shots, before 68 shots (0 overflow) |
| R1 | — | `1352db6` | 2026-11-03 | API facets, sponsors list, page size 20, terms; rd2 11/11; API PR #38 (draft) |
| R2 | `a0e438d` | — | 2026-11-03 | shared UI: dialog, wizard, sheet, facet panel/chips/layout, filter bar, table stack, tabs select, KPI row, contact links, segmented, terms, FacetQuery, page size 20 |
| R3 | `08efd89` | — | 2026-11-03 | terms (M8, 255 classified lines), routes `/beneficiaries*`, nav group «المستفيدون والكفلاء»; rd2-r3 20/0 |
| R4 | `9795220` | — | 2026-11-03 | module settings `/beneficiaries/settings/<section>` (14 sections, one `LookupSection` + the moved need tree); main hub notice + redirects; rd2-r4 39/0 |
| R5 | `af37958` | — | 2026-11-03 | list (KPIs, facets, filter bar/sheet, M3 stream), household page `/beneficiaries/<id>/<tab>`, every module form → M6/M1 (no drawer left); rd2-r5 71/0 |
| R6 | `846dd1d` | — | 2026-11-03 | `features/sponsors` list (facets, KPIs, contact links, M2 money gate) + page (6 tabs) + M1 sponsor dialog (S4); Finance list «هذا الشهر», `?new=1&familyId|sponsorId`; rd2-r6 37/0 |
| Z | `RD2-Z` | — | 2026-11-03 | acceptance rd2-z 27/0, w12 704/0, 13 migrated proofs 0 failures, 100 after-shots 0 overflow, wizard reopen fix (Z-6) |

## DECISIONS

| id | decision | why / where |
|---|---|---|
| D-1 | Branch `claude/ecstatic-darwin-eei3h0` in both repos, not `claude/ben-sponsor-redesign-v2`. | The session's git instructions name the development branch; they override the prompt's branch name. No v1 run exists (no `REDESIGN-RUN-STATE.md`), so v2 runs alone (v2 plan §9.4). |
| D-2 | The API repo is `association_api` (the prompt says `accosiation_api`). | Folder on disk. |
| P1 → M1 | `core/layout/media.ts` declares its own `DESKTOP_QUERY = '(min-width: 1200px)'`; a spec asserts it equals the sidebar's forced-rail boundary (`layout/shell/app-sidebar.ts:30-31`, `(max-width: 1199px) and (min-width: 901px)`). The sidebar files are not touched at all: `git diff master -- src/app/layout/shell/app-sidebar.*` is empty. | Owner revision M1 (replaces P1's "move the constant"). |
| P1b | Breakpoint mapping (no new mixin): prototype 1199 → the existing rail rule (`app-sidebar.scss:293`, 901–1199) and, in components, `DESKTOP_QUERY`; prototype 900 → `bp-narrow` (900); prototype 560 → `bp-phone` (560). | `styles/_breakpoints.scss:1-25` (3 signed-off mixins: `bp-tablet` 1180, `bp-narrow` 900, `bp-phone` 560). |
| P1c | **The 1180-1199 window:** `bp-tablet` (≤1180) hides the hide-tablet columns, but the facet panel shows only from 1200 (`DESKTOP_QUERY`). So 1181-1199 shows the tablet filter bar (3 inline selects + «فلاتر») with every column, and 1180 and below hides the hide-tablet columns too. Accepted: no breakpoint is added. | Owner revision "small". |
| P2 | Facet counts come from separate routes, `GET /api/families/facets` and `GET /api/finance/sponsors/facets`, which take exactly the list's query string. They do not use `?facets=true` on the list. | The lists answer a bare JSON array + `X-Total-Count` (`ListResults.Ok`, RV6); a `facets` member "beside the page" would break every caller. Recorded also under DEVIATIONS. |
| P3 → M2 | One sponsors path: `GET /api/finance/sponsors` (+ `/facets`), gated `RequireAnyPermission(Suppliers.View, Finance.Sponsorships.View)`.<br>• It lists every non-Vendor supplier (active and inactive; with zeros when it has no in-scope sponsorship).<br>• Without `Finance.Sponsorships.View`, every money field is null and the money facet group is absent, decided on the server.<br>• Money is fund-scoped (`ApplyFundScope`).<br>• No `/api/suppliers` fallback in the web. | R-S2 can't list sponsors with nothing due (`Finance.Application/Features/Sponsorships/SponsorshipReporting.cs:157`). Owner revision M2. |
| P4 / S2 | The «مكفول» facet/filter and the families list's «كفالات» column come from a Finance.Contracts reader `IFamilySponsorshipReader`: an **org-wide count of active sponsorships per family, counts only** (no amounts, no `SPN_`). `FamilySummary` appends `ActiveSponsorships`. The profile's «الكفالات» tab stays fund-scoped (the existing Finance read). | The data lives in Finance (contracts-only read, the BS usage-probe precedent). Owner revision S2. |
| P5 | The sponsor «رعاية المطبخ» tab reads a new `GET /api/kitchen/sponsors/{supplierId}/summary`, gated `RequireAnyPermission` of the Kitchen view permissions. Orders and seasons go through `ApplyKitchenScope`. It returns `{meals[], orders[] (last 20), seasons[]}`. The sponsors kitchen facet uses a Kitchen.Contracts `IKitchenSponsorReader`. | No per-supplier orders or seasons read exists (`ProductionOrderContracts.cs:32`; `SeasonEndpoints.cs:66` is per season). |
| P6 / M5 | `SponsorshipSummary` appends `ThisMonthStatus`, computed set-based: one grouped query over the page's sponsorship ids, with the rules in one shared function. "Late" stays `Totals.Overdue > 0`. The sponsor «المستحقات» tab reads a new set-based `GET /api/finance/sponsors/{id}/dues`. | v1 §5; no N+1. Owner revision M5. |
| P7 | Multi-value filters on `GET /api/families`: the endpoint parses comma lists (`status=Active,Waiting`, `priorityId=a,b`, …) into list members of `GetFamiliesQuery`. A single value still works, and so does the legacy `/api/beneficiaries` alias. | R1.1. |
| P8 / M6 | API default page size 50 → 20: `OptionalPaging.DefaultPageSize`, `WaitingList.cs:47-48`, and every hard-coded `= 50` list default (R0 table). "No page" still returns the whole list; CSV/export is untouched. **M6 inventory first:** every web/script/e2e caller that sends `page` without a size (R0 table: **none found**; every caller already sends its size explicitly). | A3; owner revision M6. |
| P9 | The relation «رب الأسرة» is an enum (`FamilyRelation.Head = 1`, `Beneficiaries.Domain/FamilyEnums.cs:5-19`, stored as a byte with CHECKs). Only display labels change: `FamilyLabels.RelationAr` (API, `FamilyEnums.cs:80`) and `RELATION_LABELS.Head` (web, `data/beneficiaries/models/family-member.model.ts:24`) → «العائل». No data change. | v2 §2.3. |
| P10 | The family profile becomes a real page, `/beneficiaries/:id/:tab`, with no `amsDrawerPage` and no list `?open=` drawer. A row navigates to it; `?open=<id>` on the list redirects to the page. | The forms gate requires no drawer under `features/beneficiaries/**`. |
| P12 | Forms not named in v2 §5b.2:<br>• move/merge wizards → M6;<br>• need edit → M6 (edit);<br>• need status → M1 sm;<br>• member status → M1 sm (covers وفاة/ترك);<br>• export section picker → M1 md;<br>• money row add/edit → M1 md;<br>• attachment upload → drop zone + M1 sm. | No drawer may remain (A6). |
| P13 / S4 | Sponsor create/edit is an M1 md dialog:<br>• `POST`/`PUT /api/suppliers` (existing gates);<br>• then, only if grace changed and the caller holds `Finance.Sponsorships.Manage`, `PUT /api/finance/sponsors/{id}/settings`. If that second call fails, the dialog stays open in edit mode with «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة» and a retry.<br>• The type select excludes «مورد».<br>Sponsors live in a new `features/sponsors/`; the vendor Suppliers page and its drawer are unchanged (outside the module). | Owner revision S4. |
| P14 | Settings IA: IaPage `bset`, path `/beneficiaries/settings`, layout `side`, the section from the path segment (`IaPage.tabFromPath`, with a spec). The `ben-lookups` tab leaves the Settings hub; `/settings?s=ben-lookups` → `/beneficiaries/settings/gov`. | v2 §3. |
| P15 | `terms.ts` lives at `src/app/core/terms/terms.ts`; `ui/` stays term-free (boundaries). | |
| P16 | API strings, Arabic only: `ErrorMessages.resx` (ar), the export models (`FamilyDossierModel`, `CaseStudyForm`), the Finance CSV headers, validation messages. `.en.resx` unchanged. The twin label tables (`FinanceEnumLabels.cs`, `KitchenCsvLabels.cs`, `util/enum-labels.ts`) change together. | |
| M3 | One shared filter object builds the WHERE of both the families list and `/facets` (and the sponsors list and its facets); a unit check proves the same query string gives the same predicate. The web runs one `filters$ → debounceTime(250) → switchMap(forkJoin(list, facets))`, so a stale response is cancelled. At ≤900 the facets are fetched only when the «فلاتر» sheet opens. | Owner revision M3. |
| M4 | Without `Members.Health`, the needs/income facet counts and filters exclude sensitive-root needs and lines, the same rule as the list's needs filters. | Owner revision M4. |
| M7 | `ams-form-wizard` takes `errorMap: Record<code|field, {step, field}>`. On a 400/409 after save it jumps to the step, shows the server's Arabic `detail` under the field, and marks the step «ناقص». | Owner revision M7. |
| M8 | Terms by classification: R0 classified every occurrence (`docs/RD2-TERMS-CLASSIFICATION.md`, 356 lines: household 198, person 13, head 44, mixed 5, leave 96). R3 changes only classified rows: pass 1 person → «الفرد», pass 2 household → «المستفيد», head → «العائل»; mixed lines are done by hand. | Owner revision M8. |
| S1 | Architecture/module-boundary tests: the API has **none** (CLAUDE.md "No tests"; `find -iname '*test*'` finds no test project). The boundaries that do exist are project references: `Beneficiaries.Application` → `Finance.Contracts` and `Finance.Infrastructure` → `Kitchen.Contracts` (already present) are Contracts-only, which the CLAUDE.md rule allows. Nothing to allow-list. | Owner revision S1. |
| S3 | Profile links carry `returnUrl` (the list's filters, page and sort), which the crumb uses. Every deep link into the old drawer goes to `/beneficiaries/:id/:tab` or through the `?open=` redirect (R0 table). | Owner revision S3. |
| S5 | «مستخدم في» is shown only where the API already returns a usage count; otherwise the column is omitted. No new usage queries in this run. | Owner revision S5 (also an OPEN QUESTION). |
| S6 | (a) The ex1/ex2 and kproof CSV-header assertions change to the new strings (column order still asserted). (b) Seed 2,000 synthetic families on dev (a script under `scripts/fc/`, no committed data); `GET /api/families/facets` with 3 filters must have p95 ≤ 300 ms, else BLOCKER. | Owner revision S6. |
| SM-1 | Full-screen wizards and bottom sheets use `100dvh`; danger dialogs focus «إلغاء» first; the facet hide key is `ams.facets.hidden.<employeeId>` (no id → no read/write); after register → `/beneficiaries/:id/general` + toast «تم تسجيل المستفيد والعائل». | Owner revision "small". |
| SM-2 | PR activity: never merge or mark ready in response to a comment. | Owner revision "small". |

| R2-1 | The shared overlays are DECLARATIVE components (`<ams-dialog [(open)]>`, `<ams-form-wizard [(open)] [steps] [validate] [errorMap]>` with `<ng-template amsWizardStep="key">` per step), not an imperative `open({...})` service. | Every overlay in this codebase is declarative (`ams-drawer`, `ams-confirm-dialog`, `ams-reason-dialog`); a host keeps its own form state and API calls unchanged (A6: only the container changes). |
| R2-2 | The cross-file halves of two specs are node scripts: `scripts/rd2/check-media.mjs` (M1: `DESKTOP_QUERY` = the sidebar's forced-rail max + 1; NARROW/PHONE = the mixins) and `scripts/rd2/check-terms.mjs` (every `TERMS` key used; the v2 terms gate). | The unit-test bundler (esbuild) can't import another file's source text (`?raw` has no loader; no `@types/node`). The specs keep the value checks. |
| R2-3 | The scrim's click-to-close is a backdrop `<button tabindex="-1" aria-label="إغلاق">` behind the panel, and Escape is handled on the panel itself. | No new `eslint-disable` (gate); the drawer's own scrim uses one. |
| R2-4 | `media.ts` lives in `src/app/util/` (not `core/layout/`). | `ui/` may import `util` but not `core` (eslint boundaries), and the facet/filter UI needs it. |
| R2-5 | Settings shell (v2 §3.1): built in R4 from the existing `layout/hub` side list; U6 (page header + overflow) is the existing `ams-page-header` + `ams-menu-button «⋯»`; U8 (month grid) is R6; U9 (gallery) and U10 (sticky footer, now the wizard footer) are R5. | Each is built where its first consumer lands. |
| R2-6 | Page-size exceptions kept at 50 (not pagers): `take: 50` lookups (Finance reports, transaction form - pickers, M6), `store-section.ts:112` (a store's embedded open-request summary), `leaves-page.ts:116` (the pending-leaves summary), `transactions-api.service.ts approvals(page, size = 50)` (the badge/queue read). | Not list pagers. |

| R4-1 | One `LookupSection` component replaces the three old card components (case / family / beneficiary lookups) and the inline social/case-type/priority panels; `need-tree-card` moved to `features/beneficiaries/settings/` with its form in `ams-dialog` (md). The old `beneficiary-lookups-page` and its two card files are deleted (a move, not a copy). | v2 §3.1 - one panel shape for every lookup; the API calls are the same services (proof: network log, 14/14 sections). |
| R4-2 | The section is the path segment (`IaPage.tabFromPath`, R3); a bare `/beneficiaries/settings` settles on `/gov` (the hub's settle effect now also fires for a `tabFromPath` page with no segment). | Real links in the side list; one URL per section. |
| R4-3 | Old URLs: `/settings?s=ben-lookups` (a conditional legacy rule, the `s` param dropped through a new `LegacyRule.drop`) and `/beneficiaries/lookups` → `/beneficiaries/settings/gov`. The main hub shows `IaPage.notice` «إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها» + «فتح إعدادات الوحدة» (only with `Settings.View`). | v2 §3.3. |
| R4-4 | No «n فئة حساسة مخفية» line on the tree: `/api/need-categories/tree` returns every node to `Settings.View` (sensitive ones flagged «صحي»), and no API count of hidden ones exists. The tree keeps its own Health rule (the «صحي» checkbox only with `Members.Health`). | The API gives no hidden count; nothing is hidden from a settings admin. |
| R4-5 | Centres and villages list ALL rows with a «كل المحافظات» / «كل المراكز» option (the old card required a parent first); adding still requires the parent filter (inline error otherwise). The parent's name is the extra column. | v2 §3.1 «parent filter where relevant». |
| R4-6 | Permission matrix proof uses Admin (View + Update) and the Storekeeper (no `Settings.View` → no nav item, URL → `/not-authorized`). No seeded role holds `Settings.View` without `Update`; the «إضافة» / «تعديل» / «تعطيل» buttons are gated on `Settings.Update` in code (`LookupSection.canUpdate`). Granting a dev override for the proof would change grants (forbidden). | Rule: no grant change. |

| R5-1 | The list's less common filters (income status, education, need root/item, researcher opinion, net and per-capita ranges, missing identity, no address, open marriage need, orphans, disability with Health, inactive) stay under a collapsible «فلاتر إضافية»; the facet groups are the seven of v2 §4.2. | No filter removed (no feature removal); the facets carry the common ones. |
| R5-2 | KPI «أفراد في الانتظار» (from `/api/families/waiting-counts`) replaces the prompt's «أفراد نشطون». | No API returns an org-wide active-person count; the other five KPIs come from one unfiltered `/api/families/facets`. |
| R5-3 | «تسجيل مستفيد جديد» keeps an optional «بقية الأفراد» step before «المراجعة» (the old form registered up to 29 others in the same request). | No feature removal; still ONE request. |
| R5-4 | «بند دخل / مصروف»: the existing whole-list editor moved into ONE M1 md dialog per kind (one PUT replaces the lines, as before), not a dialog per line. | Container-only rule: the API saves the list as a set; a per-line dialog would change the save logic. |
| R5-5 | «إضافة مرفق»: the drop zone stays on the tab (P12); choosing a file opens an M1 sm dialog for its title. | P12. Upload rules unchanged. |
| R5-6 | «رأي الباحث» stays optional in the research wizard (the prompt's «text*»). | No validation change (§5b.3). |
| R5-7 | Overlay focus: `ams-dialog` and `ams-form-wizard` now set `cdkTrapFocusAutoCapture` (focus back to the opener), mark their chosen first element `cdkFocusInitial`; `ams-menu-button` focuses its trigger before emitting a command item, so an overlay opened from a menu returns focus to the menu button. | Proof: every form @1440/@390 «focus back true». |
| R5-8 | Member rows: the action buttons are hidden at `bp-phone`; a «إجراءات» menu (`ams-menu-button`, every action incl. «تعيين عائلًا») shows there instead. | v2 §5b.2 phone gap. |
| R5-9 | Finance's sponsorships page now honours `?new=1&familyId=` (it had no `?new` handling): the same form opens with the household preset (its name through Finance's own lookup). | «كفالة جديدة» on the household page opens Finance's form, unchanged. |
| R5-10 | The household page's tab ids are URL segments (`general · members · money · needs · housing · research · sponsorships · distributions · attachments · history`); an old `?section=<drawer tab id>` and an old list `?open=<id>` still land on the right tab/page. | P10. |
| R5-11 | `TERMS` adopted in the R4/R5 code (`T.key` in templates); `core/nav/ia.ts` keeps literal labels because the e2e scripts load it with Node's type stripping (no aliased value import possible). `check-terms` counts `TERMS.key` and `T.key`; 4 unused keys dropped; `sponsors` / `personSpecific` land with R6. | |
| R5-12 | Test note: after the M7 jump, Playwright's stability wait saw the wizard footer button as «detached» (a plain DOM click shows 0 mutations at rest, measured); the proof dispatches those two clicks. | Tooling, not product. |

| R6-1 | The sponsor's page reads the supplier's own fields from `GET /api/suppliers?includeInactive=true` (no by-id supplier read exists) and its money KPIs from the sponsors list row (`/api/finance/sponsors?search=<name>`, this id picked). The page is gated `Inventory.Suppliers.View` (the nav item's gate, v2 §1). | No new API (no API change in R6). |
| R6-2 | «المدفوعات» and «السجل» are built from the sponsor's sponsorships read in detail (`GET /api/finance/sponsorships/{id}`, their `payments`), at most 20 (a note says so when capped); «السجل» is the sponsorships' starts/ends and the payments, newest first. | No per-sponsor payments or audit read exists (open question Q2). |
| R6-3 | The sponsor dialog requires a phone (R6.2 «phone*») - a new form, not a changed one; the API keeps phone optional. Grace days: empty = the default, a typed value is PUT only when it changed (the second request, S4). | |
| R6-4 | Finance «الكفالات» restyled in place, minimal: column «المستفيد › الفرد», a «هذا الشهر» pill column (`thisMonthStatus`, words in `util/sponsorship-month.ts`, shared with the sponsor page); the form's member field reads «فرد محدد (اختياري)»; same routes, filters, drawer. The page now also honours `?new=1&sponsorId=` (the sponsor page's «كفالة جديدة»). The dashboard is unchanged apart from the shared KPI sizing. | v2 §1 / R6.3: Finance keeps its screens. |
| R6-5 | Zero-count facet values are read in `--text-3` instead of an opacity (axe colour-contrast on the sponsors list); large money KPIs shrink with their card (`clamp`). | Found by the R6 sweep / axe. |

| Z-1 | Money reads «1,500.00 ج.م.» (the app's existing `money()` formatter), not the prompt's «1,500 ج.م». | Changing the shared money formatter is app-wide and outside the redesign's scope; every screen stays consistent. |
| Z-2 | The production build's initial-bundle warning predates the run: master 533.87 kB, this branch 538.89 kB (+5 kB) against a 510 kB budget. Two new component stylesheets pass the 4 kB budget as warnings only (`ui/table/table.scss` 4.35 kB, `ui/form-wizard/form-wizard.scss` 4.18 kB). | Measured in a master worktree; warnings, not errors. |
| Z-3 | The acceptance walk's «social worker without Health» is the Storekeeper (Beneficiaries.View, no Members.Health, no Settings.View). | No seeded role is exactly that; no grant change allowed. |
| Z-4 | M6 picker check: the R0 inventory found **no** caller relying on the API's default page size (pickers pass `take`, lists pass `pageSize`); after the 50 → 20 change, `rd2-r3`'s five cross-module pickers still list their options and `rd2-z` proves the three module lists ask for 20. | |
| Z-6 | A real wizard bug found at Z by the migrated `fcw2`: a host that closes `ams-form-wizard` through its `open` input (the need wizard after a save) left it on its last step, so the next open showed «المراجعة». The wizard now resets to step 0 on that close (spec added). | Product fix, `ui/form-wizard/form-wizard.ts`. |
| Z-7 | API `rd2 8` (M5) counts `Executed DbCommand` lines in the shared API log; it failed only while the e2e migration was hitting the same API (the inflated side flips: 152/24, then 24/152). A run with no other traffic: **24 = 24** commands, PASS. | Measurement contamination, not an N+1. |
| Z-8 | Page-size gate: the remaining 50s are R2-6's exceptions plus `sponsor-profile-page.ts:91` (the sponsor's own row found by name, `pageSize: 50` - a lookup, not a pager). | |
| Z-5 | After-shots are quantized to 256-colour PNGs (41 MB → 14 MB). | Repo size; UI screenshots stay legible. |

## DEVIATIONS

| id | deviation | why |
|---|---|---|
| DV-1 | API master `615ed54` did not build: a committed stash pop left conflict markers in `Beneficiary.cs` and `HealthStatus.cs` (CS8300). Commit `f762945` restores both to the merged PR side (byte-identical to `acee9a9`); the doc-comment removals in `IncomeStatus`/`SocialStatus`/`WorkStatus` stay. | Nothing can run on a non-building master. |
| DV-2 | Facets are a sibling route, not `?facets=true` (see P2). | Keeps the RV6 list contract. |
| DV-3 | The profile keeps the tab «التوزيعات والوجبات» (`dst`, today's drawer), which the prototype omits. It sits after «الكفالات». | No feature removal. |

## BLOCKERS

| error | attempts | files | skipped |
|---|---|---|---|
| none | | | |

## SELECTOR CHANGES

| old selector | new selector | spec / e2e file |
|---|---|---|
| `/settings?s=ben-lookups` + `case-lookup-<kind>`, `case-lookup-parent-<kind>`, `case-lookup-add-<kind>`, `case-lookup-save-<kind>`, `.row`, `.rename` | `/beneficiaries/settings/<id>` + `ben-settings-<id>`, `ben-settings-parent-<id>`, `ben-settings-add-<id>`, dialog `ben-settings-form-<id>` → `dialog-save`, `tbody tr`, «تعديل» in the dialog | `e2e/cloud/fcw1.mjs` |
| `need-tree-save`, tree form inside `need-tree-card` | dialog `need-tree-form` → `dialog-save` (fields keep `need-tree-name` / `need-tree-target`) | `e2e/cloud/fcw1.mjs` |
| `priorities-card`, `priority-row`, `priority-form`, `.preview` | `ben-settings-prio`, `tbody tr`, `ben-settings-form-prio`, `.lookup__preview` | `e2e/cloud/bsw2.mjs` |
| `lookup-card-education`, `.row` | `ben-settings-edu`, `ben-settings-add-edu`, `ben-settings-form-edu`, `tbody tr` | `e2e/cloud/famw1.mjs` |
| `/settings?s=ben-lookups` «+ إضافة أولوية» | `/beneficiaries/settings/prio` «+ إضافة» | `e2e/cloud/drw.mjs` |
| first «+ إضافة» / the case-types card's «+ إضافة» | `ben-settings-add-social` / `ben-settings-add-ct` + `dialog-save` | `e2e/cloud/bsw0b.mjs` |
| «إلغاء التفعيل» / «غير نشط» | «تعطيل» / «معطّل» (v2 §3.1 wording) | fcw1, bsw2, famw1 |
| R5: register drawer, `create-save` | wizard `family-create`, steps `address · family · head · headData · members · review`, `wizard-next` / `wizard-save` | famw1, fcw0, fcw2, fcz, bsw1, bsw2 (updated at Z) |
| `member-save`, `member-status-save` | wizard `member-editor` (`wizard-save`); dialog `member-status-dialog` (`dialog-save`); phone: `member-menu-<BEN_FAM_>` | famw1–3, fcw0 |
| `family-status-save` | dialog `family-status-panel` (`dialog-save`, `ams-segmented`) | fcw0, bsw* |
| `head-review` / `head-confirm`, `move-review` / `move-confirm`, `merge-review` / `merge-confirm` | wizards `head-dialog` / `move-wizard` / `merge-wizard` (`wizard-next` → `wizard-save`) | famw2, famw3 |
| `need-drawer-save` | wizard `need-drawer` (add/edit), dialogs `need-status-dialog` / `need-document-dialog` (`dialog-save`) | fcw1, fcw2, fcz |
| `housing-save`, `research-save`, `money-save-<kind>` | wizards `housing-form` / `research-form`, dialog `money-dialog-<kind>` | fcw0, fcz |
| `export-run` | dialog `export-dialog` (`dialog-save`) | exw1 |
| `ben-delete` (drawer button) | `profile-more` menu → «حذف المستفيد» | bsw4 |
| list `?open=<id>` drawer, drawer `[role=tab]` | household page `/beneficiaries/<id>/<tab>` (`.ptab[data-tab]`) | every famw/fcw/bsw script |
| edit info inside the drawer | `profile-more` → «تعديل بيانات المستفيد» (wizard `family-info-wizard`) | fcw0, bsw2 |

## LABEL CHANGES

Listed per phase in PROGRESS (`## RD2-R3`), from `docs/RD2-TERMS-CLASSIFICATION.md`.
R4: lookup rows read «مفعّل / معطّل» with buttons «تعطيل / تفعيل» (was «نشط / غير نشط», «إلغاء التفعيل»); «إعادة تسمية» → «تعديل» (a dialog).

## OPEN QUESTIONS

| # | question | default used meanwhile |
|---|---|---|
| Q1 | «مستخدم في» usage counts on the module settings lookups: add a usage read to the API? | Omitted where the API has no count (S5). |
| Q2 | A per-sponsor payments read and a supplier audit/history read for the sponsor page's «المدفوعات» / «السجل»? | Built from the sponsorships' own details, first 20 (R6-2). |
