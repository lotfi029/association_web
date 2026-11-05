# Replacing the side forms (drawers): the options

> **DECIDED (owner):**
> - **M6** (side panel with steps) for **long forms**;
> - **M1** (centered dialog) for **every other form and the confirms**.
>
> Applied in `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html` and in `BEN-SPONSOR-REDESIGN-V2-PLAN.md` §5b (A6).

> **Board:** `FORMS-PRESENTATION-OPTIONS.html`.
> - Every option is live, with the same two forms: «إضافة فرد» (long, 13 fields) and «تغيير الحالة» (short, 2 fields), plus «تعديل» on any row.
> - Switch the width (مكتب / لوحي 768 / هاتف 390), press «اختر هذا», then «نسخ الاختيار» and send me the text.
>
> **Scope:** every form in the beneficiaries and sponsors module. The Finance sponsorship forms (كفالة جديدة, تسجيل دفعة…) stay as they are unless you say otherwise.
>
> **Confirm dialogs** (حذف…) stay small dialogs in every option.

---

## 1. The options

| Code | Option | Long form (e.g. a member) | Short form (e.g. status) | Phone | Good for | Watch out |
|---|---|---|---|---|---|---|
| **M1** | Centered modal | a large dialog (780) with numbered sections, scrolling inside | a small dialog (440) | long: full screen · short: a sheet from the bottom | the user never leaves the page; one component | very long forms scroll inside the dialog; no direct link |
| **M2** | Full page | its own page (with a link), section cards, a sticky save bar, «تغييرات غير محفوظة», confirm on leaving | a short page too | the same page, one column | the most room; shareable link; browser back | a page change even for a 2-field edit; the list is out of sight |
| **M3** | Inline | a form card opens inside the list; «تعديل» turns the row itself into a form | a bar under the page header | one column; the row becomes a form card | fastest entry, context visible | the page grows and shifts; crowded for the longest forms |
| **M4** | Wizard dialog | steps (الأساسية ← الهوية ← التعليم والعمل ← الصحة ← المراجعة), checked at each «التالي», jump to any step when editing | a small one-step dialog | full screen, «الخطوة 2 من 5» | non-expert users; the review step cuts mistakes | more clicks; reaching one field in step 4 means navigating |
| **M6** | **Side drawer + wizard** (your request) | a side panel sliding in (780), the page visible behind; inside it a vertical step list (each step shows مكتمل / مطلوب / اختياري / ناقص) + a progress bar; jump to any step; «حفظ الآن» when editing | a small side panel (440), one step | full screen, only the current step named + the progress bar; tablet (620) puts the steps across the top | the list stays in view; clear progress; closest to today's drawer | wider than today's drawer; more clicks than one long form |
| **M5** | **Hybrid by size** (recommended) | a full page (as in M2) | a small centered dialog (as in M1) | page / sheet from the bottom | each form where it fits its size; no scrolling dialogs, no pages for 2 fields | two patterns, but only two shared components |

## 2. The module's forms and where each option puts them

| Form | Fields | M1 | M2 | M3 | M4 | M6 | M5 |
|---|---|---|---|---|---|---|---|
| تسجيل مستفيد جديد (المستفيد + العائل) | 25+ | large dialog | page (as today) | inline card | wizard | drawer, 4 steps | **page (as today)** |
| تعديل بيانات المستفيد (address, case types, priority…) | 12 | large dialog | page | in the البيانات العامة tab | wizard | drawer, 3 steps | **page** |
| إضافة / تعديل فرد | 13 | large dialog | page | inline card / row | wizard | drawer, 5 steps | **page** |
| تغيير حالة المستفيد · وفاة / ترك · انتظار (with a reason) | 2–3 | small dialog | page | bar under the header | 1-step dialog | small drawer | **small dialog** |
| تعيين العائل (new head + reason + relations) | 3 + list | large dialog | page | inline card | wizard | drawer, 3 steps | **page** |
| بند دخل / مصروف | 4 | small dialog | page | inline row | 1 step | small drawer | **small dialog** |
| بند احتياج (root → person → item → cost…) | 12 | large dialog | page | inline card | wizard | drawer, 4 steps | **page** |
| مستند احتياج / مرفق (file + type + date) | 4 | small dialog | page | inline card | 1 step | small drawer | **small dialog** |
| السكن · رأي الباحث | 9 / 6 | large dialog | page | edit in the tab | wizard | drawer, 2 steps | **page** (or inline in its tab) |
| إضافة / تعديل كافل | 6 | small/large dialog | page | inline card | 1–2 steps | small drawer | **small dialog** |
| Settings value (governorate, case type, priority…) | 1–3 | small dialog | page | **inline row** | 1 step | small drawer | **small dialog** |
| شجرة الاحتياجات: a node | 5 | small dialog | page | in the node panel | 1 step | small drawer | **small dialog** |
| Filters on tablet/phone (not a form) | — | unchanged: the drawer/sheet from the filters decision | | | | | |

**The M5 size rule:**
- **5 fields or fewer → a small dialog**;
- **more than 5, or a list inside → a page.**

## 3. Shared rules (whatever you choose)

- **Accessibility:** focus goes to the first field. Errors show under each field with a red border, focus moves to the first error, and the error clears as you type. Esc closes; focus returns to the button that opened it.
- **Dialogs:** a sticky header and footer, with the primary «حفظ» first. Full screen on phones for long forms; a bottom sheet for short ones.
- **Pages:** a back crumb, a sticky save bar, «تغييرات غير محفوظة», confirm before leaving with unsaved changes, and their own URL (`/beneficiaries/:id/members/new`, `/…/members/:mid/edit`).
- **Inline:** only one form open at a time; save or cancel before opening another.
- **No business rule, permission or API change.** Only the container changes; the fields and validation stay the same.

## 4. Next

Tell me the code (e.g. `M6` or `M5`). **M6 + the M5 size rule** also works: short forms in a small side panel, long forms in the side panel with steps. I'll then:
1. update `BEN-SPONSOR-REDESIGN-PROTOTYPE-V2.html` so every form in the module uses it;
2. add it to `BEN-SPONSOR-REDESIGN-V2-PLAN.md` and the prompt (a new shared component: `ams-dialog` and/or `ams-form-page`; the drawers removed from the module).
