# Reports page — review and redesign options

**Scope:** `/reports?m=&r=` in `association_web` — the hub page (`layout/hub/hub-page.ts`, `layout/hub/hub-side.ts`) and the three screens it hosts: `features/inventory/reports/reports-page`, `features/kitchen/reports/reports-page` and `features/finance/reports/finance-reports-page`. I also compared them with the design artboard `design/v2/Reports.dc.html`.

**Mockups:** `design/reports-variations.html`. Open it in a browser and switch between the options and between desktop and 390px.

**Not verified:** I read the code; I did not run the app. Behaviour described here comes from the templates and the TypeScript.

---

## 1. What the page is today

- **Layout:** a 300px side list next to a report panel.
- **Side list:** 12 inventory, 11 kitchen and 12 finance reports, plus R1, plan and R2 as links. That is about 37 items in one scroll, with a name filter.
- **Report screens:** three separate implementations with three different shapes.

| | Inventory | Kitchen | Finance |
|---|---|---|---|
| Header | its own `h1` + description | its own `h1` + description | hard-coded «التقارير المالية» `h1` + module blurb, then a card titled with the report |
| Filters | apply on every change | apply on every change | apply on every change; pickers for sponsor and beneficiary |
| Required filters | `*` on the label; empty state says to fill them | none | «اختر … لعرض التقرير» |
| Export | its own row under the filters | its own row under the filters | button in the card header |
| Summary | none | one line of text | metric tiles + several tables + footers + notes |
| Table | `ams-table` | `ams-table` | raw `<table class="lines">` |
| Pager | 0-based, «صفحة x من y — n صف», plain buttons | same as inventory | 1-based, `ams-button`, no row count |
| Print | none | none (R1 and R2 have it) | none |

---

## 2. Findings

| # | Finding | Severity |
|---|---|---|
| ① | **Two headings.** The hub prints «التقارير» and its subtitle, then the screen prints its own `h1` straight under it. In finance the stack is three deep: hub, «التقارير المالية», then the card heading. That is two `h1`s on one page (a11y), and about 120px gone before the first filter. | High |
| ② | **Filters apply as you type and are not in the URL.** Every change fires a request, which is heavy on finance date ranges. Only `m` and `r` reach the URL, so a report link always opens with default filters. A refresh loses them, and you can't send a manager "the report I am looking at". | High |
| ③ | **Actions are in a different place on each screen.** Export sits under the filters in inventory and kitchen, and in the card header in finance. There is no print for list reports, even though the association prints for the board and for sponsors. | Medium |
| ④ | **Mobile:** below `bp-narrow` the side list becomes static and full-height, so the user scrolls past about 37 items before reaching the report. | High (mobile) |
| ⑤ | **Two pager styles** (0-based with plain `button`, and 1-based with `ams-button`). Two table implementations (`ams-table` and raw `table.lines`), so density, number alignment and card-mode on mobile differ by module. | Medium |
| ⑥ | **No overview.** Inventory and kitchen give a bare table with no totals or KPI row. Finance proves the pattern works (`v.metrics`) but it is not shared. | Medium |
| ⑦ | **Discovery.** The side list shows names only: no description, no hint that a report needs a choice (beneficiary assistance, batch traceability, account statement), and no favourites or recently used. Users who are not accountants have to open a report to learn what it is. | Medium |
| ⑧ | **A stale report.** `needs-fulfilment` («تلبية الاحتياجات») is still in the inventory registry, but the beneficiary Needs feature is being removed. Remove it in the same change, or it will 404 or show nothing. | Low (but certain) |
| ⑨ | **The design artboard and the build diverge.** The artboard has an explicit «تطبيق» / «عرض التقرير» and an empty "choose filters first" state. The build dropped both. | Info |

**Root cause of ①–⑥:** there is no shared report shell. Each module owns header, filters, actions, summary, table and pager. **Whatever option you pick, the first step is the same:** one `ams-report-shell` driven by the three registries.

---

## 3. The options

All four keep the three registries, the permission gates (`anyOf`, `Reports.Export`), Arabic-only text and the R1/R2 pages unchanged.

### A — Catalog, then a full-width report

- **Landing:** search, module chips, «المفضّلة», «استخدمتها مؤخرًا», then one card grid per module. Each card shows the name, a one-line description and badges («يحتاج اختيار», «يُفتح من سجله»).
- **Open a report:** a full-width page with a breadcrumb back. Header and actions, chip filters with «تطبيق», KPI row, table, pager.
- **Best for:** non-expert users, wide finance tables, mobile.
- **Cost:** one extra click to move between reports. Favourites need storage (localStorage first, an API later).

### B — The current layout, made better (lowest risk)

- **Side list:** still there, but it collapses to a 52px rail, shows ★ on favourites, and becomes a dropdown on mobile.
- **One report header card:** breadcrumb, title, description, then «نسخ الرابط» / «طباعة» / «تصدير CSV» in the same place for every report.
- **Filter bar:** chips with «+ فلتر», an "unapplied changes" hint and «تطبيق».
- **Then:** KPI row, table, pager.
- **Best for:** fixing ①②③④⑤ with the smallest change. It builds on `hub-side`.
- **Cost:** the long list stays long.

### C — Report picker (command palette)

- **No side list.** Module chips sit next to a big report combobox with search (Ctrl+K), and the actions sit beside it.
- **Filters:** a 4-column grid, with required fields tinted and «عرض التقرير».
- **Best for:** the cleanest, widest screen, and power users.
- **Cost:** reports are harder to discover, and the keyboard habit is unlikely among association staff.

### D — Summary first

- **Landing:** a monthly KPI board per module, for example stock value, items below minimum, meals this month, cost per meal, waste %, fund balances, sponsorship collection % and loans outstanding.
- **Drill-down:** each card links to its detailed report, which uses the B or A layout.
- **Best for:** the manager and the board.
- **Cost:** needs new aggregate API endpoints. It overlaps «الرئيسية» and the module dashboards. It is the most expensive option.

### Recommendation

**B now, with A's catalog as the empty/landing state** — that is, when `r` is absent, or from a «كل التقارير» button.

- You get the shared shell and fixes ①–⑥ in one web-only session.
- The catalog gives descriptions and favourites without losing fast switching.
- D can come later as a separate API + web feature if the board asks for it.

---

## 4. Shared changes (needed for any option)

1. **`ui/report-shell`** — `ams-report-shell`: the header (title, description, «آخر تحديث»), an actions slot, the filter bar, a metrics slot, a body slot, and a pager with one style (1-based, «١–٥٠ من ٢٤٨ صف»).
2. **Filters in the URL** (`f.<param>`), plus «تطبيق». Required filters block «تطبيق» and name what is missing. «نسخ الرابط» copies the URL.
3. **Print:** an A4 stylesheet shared with R1/R2 (`report-common.scss`). The header prints with the association name, the report title, the filters used and the date.
4. **One table:** finance moves to `ams-table`, which needs footer rows and multiple tables added. Numbers stay right-aligned and tabular, and the table switches to card mode below `bp-narrow`.
5. **Metrics:** an optional `metrics(rows|summary)` on each registry entry. Inventory and kitchen get 2–4 tiles each. The tiles must come from the API `summary` or totals, never from summing one page on the client.
6. **Registry metadata:** `requires: string[]` (drives the badge), `printable`, `group`. Drop `needs-fulfilment`.
7. **Remove the duplicate headings:** the hub renders one `h1`, and the shell renders the report title as `h2`.

---

## 5. Decisions for you

1. Which option: **B + A-landing** (recommended), A, B, C, or D?
2. Favourites: localStorage now (per browser), or an API per user?
3. Should finance's module blurb («كل التقارير من سجل الحركات المعتمدة…») move into each finance report's description, or into the finance group header?
