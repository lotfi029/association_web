# Sidebar and pagination: review and redesign options

**Scope:**

- **Sidebar:** `layout/shell/app-sidebar.{html,scss,ts}`, `core/nav/ia.ts`, and the design artboard `design/v2/Sidebar.dc.html`.
- **Pagination:** `ui/paged-table`, `features/finance/transactions/list-pager.ts`, and every list page that has its own pager or none at all.

**Mockups:** `design/nav-pager-variations.html`.

- Switch between «القائمة الجانبية» and «الترقيم».
- For the sidebar, try 1440, 1100 (the icon rail) and 390 widths.
- For pagination, try desktop and phone.
- Gold numbers in the mockup point to the findings below.

**Not verified:** this review comes from reading the code. I did not run the app.

---

## Part 1 — Sidebar

### Today

- **Layout:** a dark sidebar 256px wide. It holds «الرئيسية», then five collapsible module groups with 27 pages between them, then «التقارير» and «الإعدادات», then a user card. The active page is shown in white, and open groups have a gold header.
- **Widths:** between 901px and 1199px it becomes a 72px icon rail. Below 900px it becomes a drawer opened from the topbar. The width alone decides this (`@media`).

### Findings

| # | Finding | Severity |
|---|---|---|
| ① | **The user can't collapse it on desktop.** At 1440px a wide finance or report table always loses 256px. | Medium |
| ② | **The icon rail can't be read.** Open groups still list their sub-pages, but as bare icons, and only the native `title` tooltip names them. Many icons repeat: `box` ×3 (الأصناف, المواد, الأصول), `dashboard` ×3, `heart` ×3, `users` ×3, `utensils` ×2 (الوجبات الجاهزة, الوجبات والوصفات), `building` ×2. On a 1100–1199px laptop the kitchen group is a column of icons with no labels. | High |
| ③ | **Badges disappear in rail mode** (`.sb__badge { display: none }`), so pending work can't be seen. | Medium |
| ④ | **No quick navigation:** no search, no pinned pages. Staff open the same two or three pages all day. | Low–Medium |
| ⑤ | **Mobile:** every move between pages means opening the drawer, scrolling and tapping. Cooks and storekeepers use phones. | Medium |

### Options

| | Idea | Best for | Cost |
|---|---|---|---|
| **A · Collapse + flyouts** | The current sidebar plus a collapse button whose state is saved. In rail mode, hovering or clicking a module icon opens a **flyout** that lists the pages by name with their badges. Every page gets a **unique icon**. A gold **dot** on a module means it has pending work. Adds «انتقال سريع» (Ctrl+K) and a «المثبّتة» section. | Fixing ①–④ with the least change | Changes `app-sidebar` only. The flyout needs keyboard handling and ARIA. |
| **B · Two levels** | A 72px dark **module rail** that is always visible (icon + short name), plus a light 228px **page panel** for the active module, which can collapse. | Answering "where am I?" at a glance, and room for future modules | 300px wide when open. Changes `shell` and the e2e nav hooks. |
| **C · Light and flat** | A white sidebar with every section always open (no accordion), small section captions, 34px rows, search at the top and a «المثبّتة» section. | Roles that see only one or two modules (most of them) | Long for Admin. Moves away from the dark v2 identity. |
| **D · Mobile bottom bar** | Below 900px: a bottom bar with الرئيسية, the role's main module, its key page, التقارير and «المزيد». «المزيد» opens a bottom sheet with a tile for every allowed page. | Phone users | Needs a "main module" chosen per role. It can be **combined** with A, B or C. |

**Recommendation: A + D.**

- A keeps the v2 identity and fixes ①–④ inside one component.
- D fixes the phone, which is where kitchen and store staff work.
- Consider B only if more modules are coming.

**Unique icon map:**

| Page | Today | Proposed |
|---|---|---|
| الموظفون | users | user |
| المستفيدون | heart | hand-heart |
| الوجبات الجاهزة | utensils | salad |
| المواد | box | package |
| مخزن المطبخ | building | store |
| الوجبات والوصفات | utensils | book |
| المطابخ والطاقم | settings | chef |
| الأصول الثابتة | box | monitor |
| الرواتب | users | banknote |
| الكفالات | heart | hand-heart |

The proposed names are Lucide icons. Add any that `ui/icon` does not have yet.

---

## Part 2 — Pagination

### Today: four patterns, plus lists with none

| Pattern | Where | Notes |
|---|---|---|
| `ams-paged-table` | 18 lists: inventory documents, adjustments, distributions, transfers, kitchen issues and kitchen returns; kitchen deliveries, distributions, extras, plans, requests, returns, waste and write-offs; finance entries, loans, loan collections and sponsorships | **Good**: a rows-per-page select, «عرض x–y من n», and icon arrows |
| `app-list-pager` ① | finance transactions, approvals | **A copy** of the `ams-paged-table` bar, using text buttons |
| `.pagination`, 0-based ② | employees, batches, stock, inventory transactions, inventory kitchen-requests, kitchen meal-batches, inventory reports, kitchen reports, needs | «صفحة x من y — n صف» with plain `<button>`s. No rows select and no range. |
| `.pager` with `ams-button` ③ | reconciliations, finance reports, leaves | 1-based, but each one is worded differently |
| **No paging** ④ | beneficiaries, suppliers, products, receipts, returns, kitchen production orders, purchase orders | The API returns the **whole array** and it all goes into one table. These lists grow fastest (beneficiaries especially). |

⑤ No pattern lets you jump to a page or go to the first or last page, and the page is not kept in the URL everywhere.

Small configuration lists (warehouses, categories, funds, accounts, finance categories, kitchens, seasons, lookups) are fine without paging.

### Options

| | Pager | Use for |
|---|---|---|
| **A · Numbered** | Rows per page · «عرض 41–60 من 248» · first/previous · `1 … 2 3 4 … 13` · next/last · «اذهب إلى» | Every main desktop table |
| **B · Compact** | «‹ [3] من 13 ›» with a range line | Automatically below 768px; tables inside drawers and detail pages |
| **C · Show more** | «عرض 40 من 248», a progress bar, «عرض 20 أخرى» | Mobile card lists, home activity, document history, comments |
| **D · Sticky + selection** | The pager sticks to the bottom of the table. When rows are selected it turns into «3 محدد — اعتماد · تصدير». | Only tables you can select rows in: finance approvals, inventory documents |

**Recommendation:** one `ams-pager` with `mode: 'full' | 'compact' | 'more'`.

- **Default:** `full`. It switches to `compact` automatically below `bp-tablet`. A drawer or detail page can force `compact`.
- **`ams-paged-table`** keeps its API and renders `ams-pager` inside it.
- **`app-list-pager`** is deleted.
- **The 12 custom pagers** move to `ams-paged-table` (or to `ams-pager` beside a custom table). Everything becomes **1-based**, with `page` and `pageSize` in the URL.
- **The 7 lists with no paging** get **client-side paging** (`clientPage(rows, page, size)`) now, with no API change. Server paging comes later, when the API adds `page`/`pageSize` to those endpoints.
- **D** waits until bulk actions exist.

---

## Decisions for you

1. Sidebar: **A + D** (recommended), B + D, or C + D?
2. The main module per role for the mobile bottom bar. Proposed: Storekeeper → المخزون, Cook and KitchenManager → المطبخ, Accountant → الحسابات, HR → الموارد البشرية, Admin → none (it shows التقارير instead).
3. Pinned pages: localStorage now, or an API per user (the same decision as favourite reports)?
4. Default rows per page: keep 20, or move to 50 for desktop?
