# association_web: working rules

This file lists only the rules that are still in force. The full history (every plan's notes) is in the
`lotfi029/association_docs` repo, `engineering-history/web.md`.
- Read a section there only when you touch that area.
- Where the history disagrees with this file, **this file wins**.
- **All documentation lives in `lotfi029/association_docs`**: `architecture/web.md`, `modules/<module>/web.md` (pages,
  tabs, components, API clients), `operations/`. Party accounts are in `modules/finance/party-accounts/`. Never add a
  Markdown document to this repo except CODING_STANDARDS.md, the review standards; write it there.
- **Review standards:** `CODING_STANDARDS.md` holds what a reviewer judges by reading. Read it before you review a change, or
  write a call whose answer may be lost.

This is the Angular client for `association_api`. It is Arabic only and RTL, light theme only. Release it together
with the matching API change.

Base every pull request on `master`. When the work depends on an open pull request, wait until that one is merged.

Before you push, run `npm run check` (Git Bash on Windows): every check that CI runs. The list is `scripts/check.mjs`.

Make a worktree with `npm run worktree:make <branch>` and remove it with `npm run worktree:remove <branch>`, never by hand.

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
- **One permission catalog (R2).** `core/permissions/permissions.ts` mirrors the API's catalog. Add a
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
  only on the pages that have not moved to the side window yet. A page has moved when its route provides
  `AMS_WINDOW_PLACEMENT` = `'side'` (`app.pages.ts`): every dialog, quick form, step form, confirmation and reason there
  opens in the side window with no change at its use. «الأسر والكفالات», the kitchen, the finance, the inventory and the
  supplier pages, their records' pages, «الموظفون» and «الأدوار والصلاحيات» have moved (`SIDE_WINDOW_PAGES`); «الأقسام»
  stays centred. Proofs: `e2e/cloud/brd.mjs`, `kmenu.mjs`, `fin-menu.mjs`. Every design must be responsive at every width.
  Dashboards have no charts.
  - **Beneficiaries redesign (BRD, NWF):** before you change a page or a window of «الأسر والكفالات», or a window in any module that shows a document made for needs, read "Working rules" in `association_docs/modules/beneficiaries/redesign.md`.
- **Every create opens a window** (`ui/quick-create`). It shows the required fields first, and «المزيد من التفاصيل»
  shows the rest. It opens where its route says (`AMS_WINDOW_PLACEMENT`: at the side in the modules above, else centred);
  some finance creates (FRD) also name `placement="side"` with a `formKey`.
- **«الإشعارات» (association_docs#293):** the bell counts what the person has not read. The live counts are in the menu and on «الرئيسية», never on
  the bell. A person the API has not opened it for (`notificationsBell` in the preferences) has no bell, and nothing is asked for them. What a kind
  opens is in `notification-kinds-<module>.ts` at the app root. A request the page sends by itself carries `sessionNeutral()`, so it never renews or
  ends the session. Proofs: `e2e/cloud/ntf.mjs`, `ntf-walk.mjs`; the live counts, against the API's own lists (`waitlib.mjs`): `waiting.mjs`.
- **Web push (association_docs#306).** `PushDevice` alone holds the state of this browser. `public/push-sw.js` only shows a push and answers a press: never give it a `fetch` handler or a copy of the app.
  - A press on a push may leave any page. A window or page with typed work must say so (`[dirty]`, or `tellChosen` for a control made of buttons), and `mayLeave` answers `false` only while it saves.
  - In the app on an iPhone's home screen there are no tabs, no back button and no download: save every file through `saveBlob`, and ask `hasTabs()` before a link opens a second tab.
  - On an iPhone or an iPad, in any browser, `Paper.print()` hands a PDF of the server to the share sheet: a new print button gives it one.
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
- **Sponsors and families in finance:** before you change a finance page or its old addresses, an amount a reader may not see, the SPN `financeState` pill, or the supplier type rules, read "Working rules: sponsors and families" in `association_docs/modules/finance/README.md`.

## Test data and proofs

- Send Arabic payloads from a UTF-8 file or from Node, never inline in a shell argument.
- Data created for a proof uses the `KPROOF-` prefix. Never delete data (BR-007).
- e2e proofs live in `e2e/cloud/*.mjs`. They check for no failed call, no GUID and no Latin text, and use
  `AMS_CHROMIUM_PATH=/opt/pw-browsers/chromium` in the cloud. While building, run only the feature's proof.
- To run a proof away from the dev database, use the API repo's test stack, `scripts/kproof/stack/stack.sh`; see
  `association_docs/operations/development.md`.
