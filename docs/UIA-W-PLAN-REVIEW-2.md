# Review 2: the UIA-W revised execution plan

**What I checked:** the revised plan, against the `association_web` code on `master`:
- `eslint.config.js`;
- `src/styles/_breakpoints.scss`;
- `layout/shell/shell.scss` and `app-sidebar.scss`;
- `ui/icon`;
- `ui/paged-table`;
- `finance/transactions/list-pager.ts`.

**Not verified:** I didn't build or run anything.

## Verdict

**Approve, after eight more corrections.** V1–V12 are all handled correctly. A fresh pass against the lint rules and the breakpoint file turned up two problems that would **fail the gate as written** (W1, W2), one that would **break e2e** (W3), and five smaller ones. The revised plan has been updated in place to **v2**, with each change tagged `[W#]`.

| # | Finding | Severity | Where |
|---|---|---|---|
| **W1** | The pager's breakpoints at 1100 and 768 don't exist. `_breakpoints.scss` defines only **1180, 900 and 560**, signed off by the owner, and says *"do not add or change a breakpoint"* | High | P step 3 |
| **W2** | `core/reports/report-view-model.ts` would import `FieldOption` and `TableColumn` from `ui/`. The ESLint boundaries say **core → core and util only**, so `ng lint` fails | High | R, view models |
| **W3** | The flyout items and pinned items would **duplicate `data-nav-id`**. e2e `querySelector` could match a hidden copy and fail to click it | High | S step 7 |
| **W4** | `.shell--rail` is said to apply *"when collapsed **or** the width is 901–1199"*. A CSS class can't express a width, so it needs JS or two rule sets that drift apart | Medium | S step 3 |
| **W5** | `requires` is described as *"derived from the view model's filters"* and also as *"read by the catalog without loading data."* Both can't be true, because finance builds its filters inside its own screen | Medium | R, view models |
| **W6** | Deleting `app-list-pager` removes `data-testid="list-pager"`, which the finance e2e proofs may use | Low–Medium | P step 3 |
| **W7** | Catalog search uses a plain `includes`, so «اصناف» won't find «الأصناف». Users rarely type the hamza | Low | R step 5 |
| **W8** | Typo in the copy you pasted: «تغييرات غير مطبّقة»**؛** (an Arabic semicolon) in a bullet list | Trivial | R step 4 |

### W1 — breakpoints

`_breakpoints.scss` defines only these three:

| Mixin | Width |
|---|---|
| `bp-tablet` | ≤ 1180 |
| `bp-narrow` | ≤ 900 |
| `bp-phone` | ≤ 560 |

The file says the owner signed off on these. The pager now uses:
- **everything above 1180;**
- **«اذهب إلى» hidden at `bp-tablet`;**
- **two rows at `bp-phone`.**

1100 and 768 stay as **test widths** in the responsive sweep only.

The sidebar's existing 901–1199 `@media` rule predates this and stays as it is. This plan adds no new breakpoint.

### W2 — layer boundaries

`eslint.config.js` sets these rules:
- `core → core, util`;
- `ui → ui, util`;
- `feature → core, ui, util, data`.

So the view-model types move to **`ui/report-shell/report-view-model.ts`**, and the adapters stay inside each feature.

The other new files are fine:
- `core/paging/*` imports only Angular and `util`;
- `util/safe-storage.ts` and the new `util/arabic-normalize.ts` import nothing from the app.

The gate now explicitly says there are no `boundaries/dependencies` errors and no new `eslint-disable` for them.

### W3 — duplicate hooks

Today each `data-nav-id` sits on exactly one link, and a collapsed group's link is kept but hidden. The flyout and the pins would render the same pages a second and third time.

- The copies use `data-flyout-nav-id` and `data-pin-nav-id`.
- Add a spec that asserts every `data-nav-id` value appears once.
- In rail mode, e2e navigation goes through the flyout, using the new hook.

### W4 — one rail look, two triggers

The user's choice is a class, `.shell--rail` on the shell host. The width uses the existing `@media` rule. Put both in **one SCSS mixin** included under each, so they can't drift apart. Don't measure the width in JS.

### W5 — where `requires` lives

`requires` is a **static field on each registry entry**:
- the catalog badge reads it before any screen loads;
- each adapter sets `ReportFilterVm.required` from it.

A spec per registry checks two things: every name in `requires` is a real filter `param`, and inventory's old per-filter `required` flags equal the new `requires`.

### W6 — keep `list-pager`

Put `data-testid="list-pager"` on the `ams-pager` root.

### W7 — Arabic search

Add `util/arabic-normalize.ts`, with a spec:
- أ, إ and آ become ا;
- ة becomes ه;
- ى becomes ي;
- tashkeel and tatweel are stripped.

Apply it to both the query and the text before matching.

### W8 — typo

Use a normal `;` at the end of that bullet, or drop the trailing punctuation.

---

## Still correct, no change

- **Phase order** P0, P, S, R, with a stop after each.
- **P0 runs only if** the Needs API routes are confirmed gone in `accosiation_api`.
- **The pager hide rule:** hidden when `totalCount ≤ min(pageSizeOptions)`.
- **The flyout** sits at the sidebar root with `position: fixed`, outside `.sb__scroll`.
- **Icons** in camelCase, keeping `chef`.
- **URLs:**
  - legacy paging params are mapped and rewritten with `replaceUrl`;
  - legacy finance filter params map to `f.<param>`;
  - full-width `r` handling is scoped to Reports.
- **Kitchen's `summary()`** goes to `notes`.
- **Gate:** the old e2e suites run after every phase.
