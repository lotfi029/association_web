# J design: Inventory and Kitchen (ERP Light, compact, responsive)

> **Canvas:** «تصميم J — المخزون والمطبخ (ERP Light)», https://claude.ai/artifact/BTpHcNzHiW3ou9WFZZANnd. It has 18 artboards:
> - a cover page;
> - 4 inventory desktop pages;
> - 4 kitchen desktop pages;
> - 3 tablet screens;
> - 6 phone screens.
>
> **Live:** INV-Docs and KIT-Orders (row → side column, ⤢ full screen, ×), the status filters on KIT-Orders, and the message list on INV-Create.
>
> **Base:** owner chose **direction J** (ERPNext × SAP Fiori) on 2026-11-16, with the **compact** size rules. Every desktop page is fluid: the same file reflows to tablet and phone by breakpoint.

---

## 1. Tokens (ERP Light, compact)

| Group | Value |
|---|---|
| Colours | canvas `#FAF9F6`, surface `#FFF`, borders `#E7E3DA` / `#ECE8DF`, text `#1C2422`, muted `#5E6966`, primary `#0E7C86` (hover `#0B626B`), navy headings `#0B3F52`, tint `#E6F4F3`, gold `#F2C14E` (charts only) |
| Status tones | ok `#F0FDF4/#15803D/#BBF7D0` · warn `#FFFBEB/#B45309/#FDE68A` · danger `#FEF2F2/#B91C1C/#FECACA` · info = tint `/#0B626B/#B5DEDA` · neutral `#F7F5F0/#45514E/#E7E3DA` |
| Type | Tajawal 13 body / 12 small / 14 section / 20 page title; Inter for numbers, codes and money (`dir=ltr`, tabular) |
| Shape | card radius 12, button radius 8, pill 999; buttons 34 (sm 28), inputs 34, table rows ≈36; page padding 14–18, gaps 10–12 |
| Shadow | cards: a soft 2-layer shadow; floating only (side column overlay, footer toolbar, popovers): the float shadow |

## 2. Shell: right-hand sidebar, nothing on the left (owner, 2026-11-16)

| Part | Desktop ≥ 1181 | Tablet 761–1180 | Phone ≤ 760 |
|---|---|---|---|
| **Sidebar (right)** | 228 px, white. The module group is open with page badges, and the user card is at the bottom | 64 px icon rail on the right | hidden; burger + **bottom module tab bar** |
| **Top bar** | global search **Ctrl K**, scope (المخزن / المطبخ), bell | same | search icon; scope as a chip |
| **Left side** | **no side panel.** Clicking a list row opens a **floating record window**; edits and posting actions open floating windows too | same | bottom sheet |

**Sidebar items**
- **المخزون:** مساحة العمل · المستندات · الأرصدة والدفعات · الأصناف · التقارير · **إعداد المخزون**.
- **المطبخ:** اليوم · خطط الإنتاج · أوامر الإنتاج · المواد والتوريد · الوجبات الجاهزة والصرف · الوصفات · **إعداد المطبخ**.

**Uniform sizes (owner, 2026-11-16).** Every button, badge and pill in the same position has one fixed size, with its text centred:

| Element | Size |
|---|---|
| Row action buttons (inbox, phone rows) | 96 px wide; 30 px (desktop) / 40 px (phone) high |
| Table row buttons | 80 px |
| Footer toolbar, save bar and inline-detail actions | ≥ 120 px, **in one row**, never stacked |
| Page-header actions | ≥ 104 px |
| Status pills | ≥ 72 px; in lists, inboxes and group headers 92 px, so «9 أيام», «[41] يوم», «مسودة», «مؤكد» line up |
| Count badges (master-data counts, tab counts, sidebar badges, connections) | a 44 px rounded badge, Inter 12 bold; sidebar badges 30 px |
| Section titles inside cards | 14 px / 800, with their link («كل الدفعات», «عرض الكل») on the same line, 12 px / 700 teal: same baseline, no extra space under the title |
| Favourite-report cards | equal height (min 96 px) |

**Connections («الارتباطات»): a columns × rows grid.**
- **Three columns:** الحركة · المطبخ · المصادر والاحتياج, separated by lines. Each has a grey header row (group · «العدد»).
- **Rows:** 34 px each, laid out as name | count | «+».
- **Count:** a centred 40 px badge in a fixed 52 px column.
- **«+»:** a 28 px button in a fixed 36 px column, empty where creation doesn't apply.
- **Alignment:** shorter columns are padded with blank rows, so all three line up.
- **Narrow screens:** below 900 px the columns stack and the blank rows are hidden.

**Section headers (all cards).**
- Every card section has a header bar: the title on the right (14 px / 800 navy) and its link, button or legend on the left, with a divider below.
- The content sits 14 px in from the edges.
- No title floats in the top corner.

**Floating windows for posting actions (owner, 2026-11-16).** Receiving and production never post inline; the button (with «…») opens a centred dialog. On a phone it opens as a bottom sheet with full-width buttons.

| Dialog | Opened from | Contents | Footer |
|---|---|---|---|
| **إنتاج** | K2 inline detail, K1 «بانتظارك», P5 | planned servings, cost / serving, materials 4/4; **actual servings**; per material planned / **actual** / in kitchen; a variance warning; a note: FEFO consumption → a meal batch, shelf life | إلغاء · **إنتاج** |
| **استلام التوريد** | K2 (awaiting materials), K1 «بانتظارك» | KDL / KMR / source; «استلام الكل كما هو»; per line sent / **received** / **shortage reason** (required when short); a note that the waiting orders are re-checked for Ready | إلغاء · حفظ كمسودة · **إرسال الاستلام** |
| **إرسال الاستلام** (inventory receipt) | J2 inline detail, J1 «بانتظارك» | items, quantity, contribution kind; lines with batch / expiry; expiry warning; a note: posting is final, correct with a return or adjustment | رجوع · **إرسال** |

**Wording: documents are *submitted*, not approved or confirmed.**

| Before | After |
|---|---|
| تأكيد | **إرسال** |
| حفظ وتأكيد | **حفظ وإرسال** |
| تأكيد الصرف | **إرسال الصرف** |
| تأكيد الاستلام | **إرسال الاستلام** |
| اعتماد وتحويل إلى أوامر إنتاج | **إرسال وتحويل إلى أوامر إنتاج** |

- «اعتماد» stays **only** for a real manager approval: the stock-count difference above the threshold.
- Status pills are unchanged for now (مسودة / مؤكد / ملغى). If you want «مُرسَل» as the posted status, it would clash with the transfer status «مُرسل · بالطريق», so the transfer would need another word, e.g. «بالطريق».

## 3. Page types (used by both modules)

| Type | Pattern | Inventory | Kitchen |
|---|---|---|---|
| **Workspace** (ERPNext) | header with a role workspace «مساحة: … ▾» and shortcut chips with counts; KPI tiles (micro trend + target); «بانتظارك» inbox with inline actions; an alerts card; **favourite reports** cards + **master data** with counts | **J1** INV-Workspace | **K1** KIT-Today, plus a **production flow strip** (خطط → بانتظار المواد → جاهز → أُنتج → وجبات جاهزة → صُرف), each stage a link |
| **List + record window** (Fiori list report + quick view) | saved-view title ▾, filter chips + «+ فلتر», group by; click a row → a **floating record window** (780 px): header (type, number, status), KPIs, two columns (lines or materials · connections + comment), a footer with «فتح الصفحة كاملة», cancel, edit and the posting action («إرسال…», «إنتاج…», «استلام التوريد…»), which switches to that action's window | **J2** INV-Docs (grouped by type) | **K2** KIT-Orders (status filter chips with counts, grouped by status, a materials column 4/4; the inline detail shows the order flow بانتظار المواد → جاهز → أُنتج, the recipe materials vs kitchen stock, rejected / awaiting notes, and «إنتاج» enabled only for Ready) |
| **Object page** (Fiori + ERPNext) | header with key-value facets + KPI facets; sticky anchor bar; sections in two-column rows; connections; activity timeline; footer toolbar for finalizing actions | **J3** INV-Item (stock levels per warehouse: available / reserved / in transit / requested + a minimum marker, the balance chart, batches with FEFO, movements, connections) | **K3** KIT-Plan (meals with editable servings, a requirements table with **shortfall = needed − kitchen − in transit**, an outputs preview, the footer «اعتماد وتحويل إلى أوامر إنتاج») |
| **Create / edit** (Fiori create + ERPNext child table) | header fields in the page header; editable lines grid with errors in the cell; footer with a **message popover** linked to the cells; final action disabled until valid | **J4** INV-Create (receipt) | (same pattern for material requests, returns and write-offs; not drawn) |
| **Work list + action window** | a grouped list with progress bars; the row action opens a window | n/a | **K4** KIT-Meals (meal batches: produced / distributed / wasted / remaining, a use-by countdown; «صرف…» opens the distribution window with the FEFO allocation preview) |

## 3b. Setup pages moved out of Settings into each module

Both are pages in the module's sidebar, with tabs inside the page, inline editing, a **sticky save bar** («تغييرات غير محفوظة: n» · تجاهل · حفظ), and switches / steppers / segmented controls as typed editors.

| Page | Tabs | What each holds |
|---|---|---|
| **J5 إعداد المخزون** | المخازن وأمناؤها · التصنيفات والوحدات · الحدود الدنيا · أنواع المساهمة · الإعدادات | **Warehouses:** a table with type (عام / مطبخ), keepers, item count, an active switch; «تعديل…» opens a window for the name, address, keepers (chips + add by name), default for receipts, and close. Kitchen stores link to إعداد المطبخ.<br>**Categories / units:** two editable tables with an add row; units have a "fractions allowed" switch.<br>**Minimum levels:** a product × warehouse grid of editable inputs with the current balance and a warning when below; category filter; "apply value to selected".<br>**Contribution kinds:** عيني → المخزون / نقدي → المالية, locked.<br>**Settings:** receipt (default warehouse, batch / expiry required), distribution (FEFO / FIFO, allow entitlement override), count and alerts (approval threshold %, expiry alert days, below-minimum alert). |
| **K5 إعداد المطبخ** | المطابخ والطاقم · المواسم · مخزن المطبخ · إعدادات الإنتاج | **Kitchens:** a card per kitchen (capacity, linked store, manager, current season, active switch, staff with role pills, "add from employees"); a warning when no store is linked.<br>**Seasons:** a table (period, kitchens, servings, status) with «فحص الإغلاق» and «تقرير الموسم».<br>**Kitchen store:** managed from المطبخ / المخزون, the source warehouse for requests, who receives.<br>**Production settings:** the produce gate and shortfall-only requests (both **locked**, per KW), auto-close plan, default meal shelf life, auto write-off of expired meals, waste alert %, expiry alert hours. |

## 4. Other devices

| Screen | Size | What changes |
|---|---|---|
| **T1** inventory workspace, landscape tablet | 1180×820 | the same page with the right icon rail; KPIs 2–4 per row |
| **T2** kitchen production board | 1180×820 | **made for the kitchen counter**:<br>• three lanes: جاهز للإنتاج (a big 52 px «إنتاج» and material ticks), بانتظار المواد (what's missing + «استلام التوريد»), أُنتج اليوم (batch + use-by);<br>• a progress bar of servings;<br>• a clock;<br>• a 72 px rail on the right |
| **T3** product page, portrait tablet | 820×1180 | the same page with the right icon rail; sections stack to one column |
| **P1** inventory workspace | 390 | KPI chips scroll; inbox rows with 40 px buttons; a 2×2 quick-action grid; favourite reports |
| **P2** documents | 390 | saved-view title ▾, filter / group chips, rows grouped by type, sticky «حفظ العرض / + إنشاء» |
| **P3** product | 390 | KPI chips, a **section dropdown** instead of the anchor bar, stacked level bars, connection chips, sticky «استلام / صرف» |
| **P4** kitchen today | 390 | a servings progress bar, status KPI chips (ready / awaiting / ready meals / expiring), inbox with «استلام / إنتاج / إعادة», expiring meals with «صرف» |
| **P5** production order | 390 | KPI chips (servings, cost/serving, materials 4/4), materials with an **actual quantity per material** and a variance note, sticky «إنتاج ← الوجبات الجاهزة» |
| **P6** receive a kitchen delivery | 390 | «استلام الكل كما هو»; per line a received quantity, and where it is short, a **required shortage reason**; a note that the waiting orders are re-checked for Ready |

Touch targets on phone and tablet are at least 44 px (primary actions 48–52 px).

## 5. Kitchen flow as drawn (matches KITCHEN-WORKFLOW-PLAN KW)

1. **KPL plan.** K3 «اعتماد وتحويل إلى أوامر إنتاج» creates one KPO per meal, status «بانتظار المواد», and **one KMR material request for the shortfall**, submitted automatically. With no shortfall, the orders go straight to «جاهز».
2. **Inventory.** The storekeeper issues the request (it appears in the inventory «بانتظارك» and as a «صرف للمطبخ» document group).
3. **Delivery received.** P6 / K1 receive the KDL delivery, recording any shortage with a reason. This re-checks the waiting orders, which move to «جاهز للإنتاج».
4. **Produce.** «إنتاج» on Ready orders only (K2, P5, T2) creates a meal batch.
5. **Ready meals.** K4 shows the batch. Distribution is FEFO by use-by; expired batches are written off automatically.
6. **Plan closes.** It closes after the last order is produced.
7. **Rejected request.** The orders become «المواد مرفوضة» and «إعادة طلب المواد» sends a new request.

## 6. What the API must supply (unchanged from J)

1. `GET /api/inventory/documents` (DA-1), for J2 grouping across types.
2. Per-product **stock levels** (available / reserved / in transit / requested per warehouse) and `stock-transactions?productId=` (review H6), for J3.
3. `GET /api/search` (DA-2) for Ctrl K; `GET /api/activity` (DA-3) for the timelines.
4. Kitchen: the KW endpoints already planned (`release`, `re-request`, statuses, `KitchenDashboard` counts: AwaitingMaterials / Ready). The flow-strip counts for K1 come from the same dashboard. **Add:** today's produced / planned servings, and expiring meal batches within N hours.
5. Saved views and role workspaces: `localStorage` first.
6. Comments / @mentions: hide until a table exists.

## 7. Next step

When you say so, I'll write `INVENTORY-KITCHEN-J-PLAN.md` + `INVENTORY-KITCHEN-J-PROMPT.md` for Claude Code. They will cover:
- the shared `ui/` components (workspace blocks, list + column, object page, footer toolbar + message popover, flow strip, stack bars);
- the shell (top bar + module tabs / phone tab bar);
- the pages, in sessions;
- the 390 / 768 / 1180 / 1440 e2e sweep.
