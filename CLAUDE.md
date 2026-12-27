# association_web: working rules

This file lists only the rules that are still in force. The full history (every plan's notes, about 74 KB) is in the
`lotfi029/association_docs` repo, `engineering-history/web.md`.
- Read a section there only when you touch that area.
- Where the history disagrees with this file, **this file wins**.
- **All documentation lives in `lotfi029/association_docs`**: `architecture/web.md`, `modules/<module>/web.md` (pages,
  tabs, components, API clients), `operations/`. Party accounts are in `modules/finance/party-accounts/`. Never add a
  Markdown document to this repo; write it there.

This is the Angular 22 client for `association_api`. It is Arabic only and RTL, light theme only. Release it together
with the matching API change.

Base every pull request on `master`. When the work depends on an open pull request, wait until that one is merged.

Before you push, run `npm run check` (Git Bash on Windows): every check that CI runs. Its list is `scripts/check.mjs`; CI has no other.

## Structure

- `ng lint` enforces the boundaries `core` / `ui` / `util` / `layout` / `data` / `feature`. `ui` never imports `core` or
  `data`; pass formatters in instead.
- API clients live in `src/app/data/<module>/`.
- **One IA table:** `core/nav/ia.ts` defines the sidebar, the hub pages and their tabs.
  - A new screen is a tab on a page there, with its own route guard, plus one loader in `app.pages.ts`.
  - Never add a new top-level route.
  - Old URLs live on only as redirects (`core/router/legacy-routes.ts`, `legacy-map.ts`).
- **One component per job, never a second copy.** This covers forms, drawers, the pager (`ui/pager`), the report shell
  (`ui/report-shell`), the date field (`ams-field kind="date"`) and the confirm dialog.

## Rules

- **Names, never ids (R1).** Every id on screen resolves through `ReferenceStore`, the `resolve*` lookups (chunked
  ≤ 150) or the endpoint's own `*NameAr`. While a name is loading, show «—». A visible GUID fails the proofs.
- **One permission catalog (R2).** `core/permissions/permissions.ts` mirrors the API catalog, currently **170**. Add a
  new permission there before any screen gates on it. Every call is gated like its button, so no screen ever gets a 403.
- **Arabic labels have twins in the API.**
  - Web side: `util/enum-labels.ts` and `ui/status-flow/status-flow.ts` (`STATUS_MAP`).
  - API side: `FinanceEnumLabels.cs` and `KitchenCsvLabels.cs`.
  - Change a word in one, change it in the other.
- **Arabic only.** Latin text is allowed only inside `dir="ltr"` (codes, units) and in named stored data.
  `scripts/nameen-gate.sh` fails on any `*En` name field.
- **Show the server's text.** Show the server's Arabic `detail` for an error; never parse it. Never add `Domain.*`
  codes to `ar.json`.
- **Tokens only.** Colours come from `src/styles/_tokens.scss`, and `scripts/hex-gate.sh` must report 0. Fonts are the
  self-hosted IBM Plex Sans Arabic (text and figures).
- **Dates:** use `util/date.ts` only (`formatDateOnly`, `formatInstantCairo`, `<ams-date>`), with Latin digits.
  `scripts/date-gate.sh` fails on `| date`, native date inputs, `toLocale*`, or `Intl` outside `util/date`.
- **Money** inputs use `isMoney()` (`util/money.ts`). Show a figure only when the API sends it; a null means the caller
  may not see it, so show «—», never 0.
- **Resources:** use `safeHttpResource` / `safeRxResource` (`util/safe-resource.ts`); `scripts/resource-gate.sh` checks
  this.
- **Overlays.** Every drawer or dialog has `role="dialog" aria-modal`, traps focus and returns it to the opener, and
  registers Escape through `useOverlay`.
- **Owner UI preference:** records open in the floating side window (`ams-drawer`, SFW): it floats with a gap, sits left
  of the sidebar, resizes and becomes the bottom sheet on a phone. Confirm and reason dialogs (`ams-dialog`) are centred
  only in the modules that have not moved to the side window yet (next point). Every design must be responsive at every width. Dashboards have no charts.
  - BRD (Beneficiaries redesign, owner 2026-12-23): in «الأسر والكفالات» nothing is centred. Its routes provide
    `AMS_WINDOW_PLACEMENT` = `'side'` (`app.pages.ts`), so every dialog, quick form, step form, confirmation and reason
    there opens in the side window with no change at its use. The kitchen and the finance pages, and their records' pages,
    use the same switch (`SIDE_WINDOW_PAGES`); the other modules follow later. Proofs: `e2e/cloud/brd.mjs`,
    `kmenu.mjs`, `fin-menu.mjs`.
  - BRD: the family file (`/beneficiaries/<id>/<tab>`) has five tabs: `now`, `members`, `living`, `aid`, `records`
    (`profile/profile-text.ts`). The eleven old tabs are sections of these five and each old address (`/money`,
    `/lendings`, `/history`, …) still opens its section, so link to a section by its id. A new section joins one of the
    five; never add a sixth tab. «احتياج جديد» asks with `?new=need`, a restructure window with `?restructure=`.
  - BRD menu: four pages - «الأسر», «الاحتياجات», «الكفالات» (the sponsors are its tab `people`), «الإعدادات». The waiting list is a ready list
    of «الأسر» (`?f.onWaitingList=yes`). What a family waits for is said in one place: `familyWaits` (`family/family-now.ts`).
  - BRD: the needs page (`/beneficiaries/needs`) is three groups by whose turn a need is («جاهزة للتنفيذ», «ينقصها شيء
    منك», «عند غيرك»), 20 rows each with «عرض المزيد», and «عرض ما انتهى» (`?done=1`). It has a search and no other
    filter, no tabs and no checkboxes: «تنفيذ … معًا» sends every ready row to the one confirmation. A confirmation of
    many needs has its own page, `/beneficiaries/needs/execute?ids=`, opened by its window's «فتح كصفحة»
    (`ams-dialog` `pageLink`). Proof: `e2e/cloud/nwf.mjs`.
  - NWF windows are the SFW side window too: the need window, from the board and the family tab, keeps `?open=<id>`,
    resizes only by its edge or the arrow keys, and has a full page at `/beneficiaries/needs/<id>`.
  - A window that shows a document made for needs shows the need chip (`ui/need-chips`); a hidden need reads
    «احتياج محجوب» and is never a link.
- **Every create opens a window** (`ui/quick-create`). It shows the required fields first, and «المزيد من التفاصيل»
  shows the rest. It opens where its route says (`AMS_WINDOW_PLACEMENT`: at the side in the modules above, else centred);
  some finance creates (FRD) also name `placement="side"` with a `formKey`.
- **Finance menu:** «الحسابات» (`fov`), «الحركات» (`ftx`), «الخزائن والبنوك» (`facc`), «الصناديق» (`ffund`), «القرض الحسن»
  (`floan`). Proof: `e2e/cloud/fin-menu.mjs`. «إعدادات الحسابات» (`fset`, `/finance/settings`) is off the menu (`IaPage.unlisted`):
  «إعدادات الوحدات» and a link on every finance page (`HubPage`) open it. Its sections are the categories, the loan types with
  the loan days (set there only), the projects, the centres and villages, and the settings. Proof: `e2e/cloud/finset.mjs`.
- **Finance (FRD, direction C).** Lists lead with saved views (`ui/saved-views`, stored at
  `ams.views.<employeeId>.<page>.<tab>`) whose counts use the list's own fund and scope (`shared/view-counts.ts`), and a
  «الخطوة التالية» column from the pure `shared/next-step.ts`, each button gated like its call. «ماذا بعد؟» comes from
  `shared/effect.ts` with one accounts read per window. Hand-made tables add `ams-cards-phone` and a `data-label` per
  cell so they become cards below 560px.
- **Paging:** `PagingQuery` keeps `page` / `pageSize` in the URL. A screen that needs every row pages through
  (`util/page-through.ts`).
- **Auth.** The refresh token is an HttpOnly cookie and the access token is held in memory. Never write a token to
  storage. Only `RefreshCoordinator` calls `/api/auth/refresh`.
- **No approval screens (NOAPP).** Never call an approve, reject or pending route; the API answers 410.

## PTY (party accounts)

- **Screens.** `/finance/transactions?tab=parties` (`features/finance/party-accounts/`): the list with facets and KPI tiles, the
  account window (pockets, statement, waiting lines, move between pockets, close). The three party reports sit on the
  finance reports page. The register filters by party; the transaction drawer shows the document's party lines. The funds
  are on `/finance/funds` (`ffund`), the categories, the loan setup and the finance settings on `/finance/settings` (`fset`); the old
  `/settings?s=…` links redirect there, and an old `/finance/settings` link to a fund goes to `/finance/funds`.
- **The tab is any-of.** `parties` opens with `Finance.Transactions.View` **or** `Beneficiaries.Sponsorships.View`; the
  page guard is the union of its tabs' any-of. Every action (move, close, statement CSV) is gated like its button.
- **«—», never 0.** A sponsorship-only reader gets every amount null from the API: tiles, balances, pockets, statement
  and spending limits show «—». The KPI tiles read the facets' `totals` (one paged list call, no client sum).
- **SPN finance state.** The SPN payments and orders lists and the order window show the `financeState` pill
  (`financeStateVariant`, labels in `enum-labels.ts` `financeState`, twin of `FinanceEnumLabels.cs`). After a
  confirm / execute the screen re-reads the row and says whether it was posted or waits for posting.
- **Supplier types.** A rule refused with `SupplierType.RuleInUse` shows the server's sentence under the rule and
  «عرض الكل» (every number from the `numbers` extension) when there are more than 20.
- **Proof.** `e2e/cloud/pty.mjs`: Admin, the money reader, and `PtyReader` (`kproof.ptyreader`, no role, only
  `Beneficiaries.Sponsorships.View`) on desktop and phone. Supplier-type rules it changes are restored in a `finally`.

## Test data and proofs

- Send Arabic payloads from a UTF-8 file or from Node, never inline in a shell argument.
- Data created for a proof uses the `KPROOF-` prefix. Never delete data (BR-007).
- e2e proofs live in `e2e/cloud/*.mjs`. They check for no failed call, no GUID and no Latin text, and use
  `AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium` in the cloud. While building, run only the feature's proof.
- To run a proof away from the dev database, use the API repo's test stack, `scripts/kproof/stack/stack.sh`; see
  `association_docs/operations/development.md`.
