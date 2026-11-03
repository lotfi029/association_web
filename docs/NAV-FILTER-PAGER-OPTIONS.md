# Sidebar, filters, pagination: design options to choose from

> **Board:** `NAV-FILTER-PAGER-OPTIONS.html`.
> - Every option is live: try it, then switch its width («مكتب / لوحي 768 / هاتف 390»).
> - Press «اختر هذا» on one option per section, then «نسخ الاختيار» in the top bar and send me the text (e.g. `S3 · F2 · P4`).
>
> **Same base for all:** design system v2 tokens, Arabic RTL, the same 230 sample families. Business rules and permissions don't change.
>
> **After you choose:** I write the plan + Claude Code prompt that replaces the chosen pieces in `association_web` (`ui/` sidebar, filter bar, `ams-pager`). Every page then picks them up, and `BEN-SPONSOR-REDESIGN-PLAN.md` §3 (U2, U3) is updated.

---

## 1. Sidebar (navigation)

| Code | Option | Desktop | Tablet (768) | Phone (390) | Good for | Watch out |
|---|---|---|---|---|---|---|
| **S1** | Dark sidebar, collapsible, with flyouts (**current A**) | expanded; the edge button collapses it to icons | icons + a flyout on hover/click | burger → a drawer from the right | no retraining; badges visible | gets long when several modules are open; pages are hidden in icon mode |
| **S2** | Module rail + page panel (two tiers) | a dark 72 px rail (icon + short name) + a white panel with the chosen module's pages and «المثبّتة»; the panel can be hidden | the rail only; the panel pops over the content | **bottom tab bar** (الرئيسية, المستفيدون, المخزون, الحسابات, المزيد) + the module's pages as chips at the top | all modules always visible; best on phones | wider when the panel is open (296 px); a new pattern |
| **S3** | Light sidebar: search + pinned + accordion | white sidebar; «ابحث في القائمة» filters it live; «المثبّتة» (pin up to 5); one module open at a time; an active bar on the current page | icons + a tooltip | a light drawer | fastest access (search + pins); modern and calm | less navy brand colour on the side |
| **S4** | Top navigation + mega menu | no sidebar: the modules sit in a dark top bar; a module opens a large panel of its pages **with short descriptions**; the current module's pages show as tabs | module icons (only the current one is named) | burger → a full-screen menu with sections | the widest tables and reports; descriptions help new users | the biggest change; 8 modules crowd the bar |

## 2. Filters

| Code | Option | Applying | Multi-value | Phone | Good for | Watch out |
|---|---|---|---|---|---|---|
| **F1** | Visible toolbar + chips (**current, refined**) | instant | no (one value per select) | search + «فلاتر (n)» → a bottom sheet | the 3 most common filters in one click | crowded once there are many filters |
| **F2** | One «فلاتر» button → a popover panel + «تطبيق» | on «تطبيق» (shows «عرض 40 نتيجة» before applying, and «تغييرات غير مطبّقة») | yes (pill toggles) | the same panel as a bottom sheet | a clean toolbar; one server request; reports | two clicks for any filter |
| **F3** | Side facet panel with counts | instant | yes (checkboxes) | «فلاتر» → a full-screen panel | seeing the distribution before choosing (e.g. «المنيا 45»); exploring data | takes about 230 px from the table; the server must return counts |
| **F4** | Saved views + a «+ فلتر» chip builder | instant | yes | views and chips scroll sideways; menus open as sheets | daily cases in one click (أولوية عالية, قائمة الانتظار, دخل سالب, بدون كفالة); «حفظ كعرض» per user | the most work to build; saved views need per-user storage |

## 3. Pagination

| Code | Option | Desktop | Phone | Good for | Watch out |
|---|---|---|---|---|---|
| **P1** | Full numbered (**current A**) | first / previous / 1 … 4 5 6 … 23 / next / last + «اذهب إلى» + rows per page | two rows: the summary, then previous / numbers / next | long lists, reports, URL-shareable pages | many controls on one line |
| **P2** | Compact «صفحة [3▾] من 23» | the summary + previous / page select / next + rows per page | the same, arrows only | the simplest for non-technical users; a fixed width | no glance at the neighbouring pages |
| **P3** | «عرض المزيد» + progress bar | adds 10 rows under the current ones; a counter, a progress bar, «العودة للأعلى» | the same | phones and short lists; the user never loses their place | hard to reach the end of a long list; not for reports |
| **P4** | Hybrid: P1 on desktop and tablet, P3 on phones | numbered | load more | the best fit per device; reports stay numbered | two behaviours to test |

---

## My recommendation (your call)

| Area | Pick | Why |
|---|---|---|
| Sidebar | **S3**; **S2** if staff will use phones a lot | S3 keeps the familiar sidebar but adds search and pins, which suit a growing menu of 8 modules and 30+ pages. S2 is the strongest on phones. |
| Filters | **F2**, optionally with F4's saved-view tabs on the families and sponsorships lists | One clean toolbar pattern for every page; multi-select; one request per apply. The view tabs cover the daily cases. |
| Pagination | **P4** | Numbered where people work with reports, load-more where people use their thumbs. |

These can be mixed freely (e.g. `S1 · F4 · P2`).
