# Review: the UIA-W execution plan (pager, sidebar, Reports)

**How I checked it:** I read the plan against `docs/UI-REDESIGN-A-PLAN.md` and the code on disk in `association_web`. The repo is on `master`, and I staged and read these files:
- `ui/paged-table`;
- `ui/icon`;
- `layout/shell/app-sidebar.scss`;
- `layout/search/search-dialog.ts`;
- the three report screens and their registries;
- `features/beneficiaries/needs`.

**Not verified:** I didn't build or run anything. Any claim about runtime behaviour below comes from reading the source.

---

## Verdict

**Approve, with corrections.** The structure is good:
- three revertible commits;
- risk-ordered steps;
- an adapter (`ReportViewModel`) instead of rewriting the registries;
- additive changes to `ams-table`.

The three contradictions it raised are handled sensibly, and I agree with dropping Ctrl+K: `search-dialog.ts:161` really does own Ctrl/Cmd+K.

There are **two factual errors in the pre-flight**, **two gaps that would block Phase R or S**, and a handful of smaller fixes. The revised plan (`UIA-W-PLAN-REVISED.md`) applies all of them.

| # | Finding | Severity |
|---|---|---|
| **V1** | Pre-flight 4 is wrong for `master`: Needs is **not** gone | High |
| **V2** | Pre-flight 1 and step P2: the `ams-paged-table` template bug is **already fixed** (W12) | Medium |
| **V3** | Phase R has no **filter model**. `ReportViewModel` covers output only, so the shell can't render chips or editors | High |
| **V4** | The flyout as described ("host-relative CSS") **will be clipped** by `.sb__scroll { overflow-y: auto }` | High |
| **V5** | The pager auto-hide rule changed to `totalCount ≤ pageSize`, which can strand a user on 100 rows | Medium |
| **V6** | Renaming `chef` to `chef-hat`, and using kebab-case for new icons, breaks the repo's camelCase icon convention | Low |
| **V7** | New `page`/`size` params could break URLs that the 18 `ams-paged-table` callers already sync | Medium |
| **V8** | Finance reports already sync filters to the URL. Moving to `f.<param>` breaks existing links and e2e | Medium |
| **V9** | `/reports?m=…` with no `r` used to open the first report; it now opens the catalog. The legacy redirects and e2e proofs depend on the old behaviour | Medium |
| **V10** | Kitchen's `summary()` is a sentence, not metrics. Mapping it into `metrics` would invent tiles | Low |
| **V11** | Phase S's commit title still says "quick nav", which was descoped | Low |
| **V12** | Process: one session with three commits and no stop between them, on a plan this big | Medium |

---

## V1 — Needs still exists on `master`

The pre-flight says Needs is *"confirmed fully removed already … no `needs-fulfilment` file or registry key exists anywhere."* On the `master` working tree (`.git/HEAD` → `refs/heads/master`):

- `features/inventory/reports/report-registry.ts:247` still declares `key: 'needs-fulfilment'`.
- `features/beneficiaries/needs/needs-page.html` still exists, with a 0-based `.pagination`.

Either the plan was made from another branch or worktree (the BS-W work), or `bs-baseline.ts` only records that the **API** routes are gone. Both cases are wrong for this session:
- If the API routes are gone, the needs page and the report are dead UI that will throw 404s.
- If they aren't gone, deleting the page here would be scope creep.

**Fix:**
1. Run `git branch --show-current` and `git log -1 --oneline` to confirm the base.
2. Then run `git grep -n "needs-fulfilment\|needs-page"`.
3. If the API routes are gone, add **commit P0** (`UIA-P0: remove dead Needs UI`). It removes the needs page, its route and nav entry, the registry entry, and their `data/` client and models. Do this before Phase P, so P doesn't migrate a pager that is about to be deleted.
4. If the API routes still exist, migrate needs-page as the ninth `.pagination` file.

## V2 — the `ams-paged-table` bug is already fixed

`ui/paged-table/paged-table.ts` already collects the caller's templates with `contentChildren(AmsCellTemplateDirective)` and passes them on through `[forwardedTemplates]`. Its doc comment reads: *"W12 fix: re-projecting them through `<ng-content>` doesn't work…"*

So "fix the projection bug" in step P2 would rework code that already works. It is also not why `app-list-pager` exists.

**Fix:** turn P2 into **"prove it"**. Write a spec showing that a caller's `amsCellTemplate` renders through `ams-paged-table`. Only if that spec fails, fix it and record why.

Then decide transactions and approvals on their merits:
- Move to `ams-paged-table` where the table is a plain `ams-table`.
- Use a bare `ams-pager` where the table needs something `ams-paged-table` doesn't expose.

## V3 — Phase R has no filter model

`ReportViewModel` is `{title, description, metrics, tables, notes}`, which is output only. But the shell is supposed to render filter chips, required-first ordering, «+ فلتر», pending vs applied state, and the right editor for each chip. The three registries describe filters differently:

| Module | Filter kinds today |
|---|---|
| Inventory | `checkbox`, `number`, `text`, `date`, and several select kinds (`optionsFor(kind)`), plus `required` |
| Kitchen | `date` and select kinds |
| Finance | `date`, `sponsor` (`ams-supplier-lookup-picker`), `beneficiary` (`ams-entity-picker` with server search), and select. Required filters come from `missing()`, and some are gated (`canLookupSuppliers()`). |

**Fix:** add a normalized filter definition. Each module adapts its filters to it, and the shell renders it:

```ts
interface ReportFilterVm {
  param: string;              // URL key becomes f.<param>
  label: string;
  required: boolean;
  kind: 'select' | 'date' | 'text' | 'number' | 'checkbox' | 'custom';
  options?: readonly FieldOption[];          // select
  display: (value: string | null) => string; // chip text: «المخزن: المخزن الرئيسي»
  editor?: TemplateRef<ReportFilterEditorCtx>; // 'custom' (sponsor / beneficiary pickers)
  visible?: boolean;                          // permission-gated filters
}
```

- The shell owns the pending and applied state, and the URL.
- A module provides an `editor` template only for its custom pickers. Finance's sponsor and beneficiary pickers keep their own search logic.
- `requires` is derived from `required` on these filter definitions, so it lives in one place instead of two.
- Export reads the **applied** filters, never the pending ones.

## V4 — the flyout will be clipped

The sidebar's `.sb__scroll` has `overflow-y: auto` (`app-sidebar.scss:70`). Any panel positioned inside it, relative to the module icon, is cut off at the 72px rail edge. The `AmsMenuButton` pattern works because its host isn't inside a scrolling container.

**Fix:**
- Render the flyout **outside `.sb__scroll`**, as a sibling at the sidebar root, with `position: fixed`.
- Compute its top from the trigger's `getBoundingClientRect()` and clamp it to the viewport.
- Close it if `.sb__scroll` scrolls while it is open.
- The root items' tooltip needs the same treatment.

## V5 — pager auto-hide

The execution plan hides the pager when `totalCount ≤ pageSize`. With 60 rows and the size set to 100, the pager disappears, and with it the size select, so the user can't go back to 20.

**Fix:** hide it when `totalCount ≤ min(pageSizeOptions)`. That is the original plan §P.2 rule.

## V6 — icon names

`ui/icon`'s keys are camelCase: `chevronL`, `chartColumn`, `logOut`, `rotateCcw`, `circleCheck`. `banknote` already exists.

The plan's own icon map used Lucide's display names. They should be translated into the repo's convention:

| Plan name | Repo name |
|---|---|
| `hand-heart` | `handHeart` |
| `book-open` | `bookOpen` |
| `chef-hat` | keep the existing `chef` |
| `user`, `salad`, `store`, `monitor` | as written |

**Don't rename `chef`.** It is used across kitchen screens, and a rename buys nothing. `REPORT_CATEGORY_ICON.kitchen = 'chef'`.

## V7 — URL param names for paging

`paging-query.ts` introduces `page` / `size`. Some of the 18 `ams-paged-table` callers already sync paging to the URL; its doc comment says *"typically synced to query params by the feature"*. Some e2e specs and saved links depend on those names.

**Fix:**
- Inventory the existing names first, and add them to the pre-flight.
- Standardise on **`page` and `pageSize`**, which match the component inputs.
- `paging-query` also **reads** any older name once and rewrites the URL with `replaceUrl`.
- Only the pages that had no URL sync gain it as new behaviour.

## V8 — finance reports' existing URL filters

The plan itself notes that finance reports *"already URL-sync their own way."* Moving them to `f.<param>` without a fallback breaks:
- links that already exist;
- the R2W/FU e2e proofs.

**Fix:** when it loads, the shell maps legacy finance params to `f.<param>` once, using `replaceUrl`. Record the mapping in PROGRESS.

## V9 — `/reports?m=X` without `r`

Today `HubPage.sideActive()` falls back to `entries[tab][0]`, so `/reports?m=inventory` opens the first inventory report. After this change it opens the catalog filtered to inventory. That is the intended behaviour, but:
- `core/router/legacy-routes.ts` may redirect old module-report URLs (`/inventory/reports`, `/kitchen/reports`, `/finance/reports`) to `?m=` without `r`.
- The e2e report proofs may expect a report to be rendered.

**Fix:**
- List every legacy redirect that targets `/reports`.
- An old URL that named a specific report (`/inventory/reports/:key`) must still open that report, so it needs `r` set.
- A bare module URL opening the catalog is acceptable, and is recorded as a change.

Also decide the shape of the `r` branch. The plan makes "`r` present → report" *"orthogonal to the `layout` value."* Scope it instead to pages with `sideEntries`, which today means Reports only, so a stray `?r=` on Settings changes nothing.

## V10 — kitchen's `summary()`

Kitchen's report page renders `summary()` as one line of text (`data-testid="report-summary"`). Map it to `notes`, not `metrics`, and keep the test id.

## V11 — commit title

Name Phase S's commit `UIA-S: collapsible sidebar, rail flyouts, pins`. Don't keep a title that describes work that wasn't done; the plan reference goes in the commit body.

## V12 — process

The execution plan is about 30 steps across three phases, and it touches shared components (`ams-table`, `ams-paged-table`, the shell). Our pattern so far has been a review between phases, and that has caught real defects every time.

**Fix:**
- **Stop after each phase**: commit, write PROGRESS, and report the proofs.
- Start the next phase only on a "go".
- Add one gate between phases: re-run the **existing** e2e suites (`w0`–`w12`, `fu1`, and the report proofs), not only the new proofs.

---

## Also worth adjusting

- **Shell styling for collapse.** The sidebar's width follows its own state, but the shell's grid (`shell.scss`) also has to react. Put the collapsed state on the **shell** host (`.shell--rail`) so the two can't disagree.
- **Pins.** Read `userId` from the existing session or auth store. With no user id, don't read or write pins at all, so one user's pins never leak to another.
- **Printing paged reports.** Printing only the current page surprises people preparing board copies. Use the CSV export loop to fetch every row into the print view, up to the same 5,000-row pages, and show «جارٍ التجهيز للطباعة…». If that is too much for this session, print the current page and put «صفحة x من y» in the print header so it is never silently partial. Record which one was done.
- **Correctness check R8.** Also grep the three adapters for `reduce(` / `sum` over `rows`. That is how a client-side total sneaks in.
- **`ia.spec.ts` counts.** Recompute them once, at the end of S, as planned.
