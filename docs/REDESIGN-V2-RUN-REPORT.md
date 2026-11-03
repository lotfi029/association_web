# Redesign v2 — run report

## Summary

- The beneficiaries («المستفيد» = the household) and sponsors screens follow prototype v2 and decisions A1–A6 at 390 / 768 / 1100 / 1440.
- A new module group «المستفيدون والكفلاء»: المستفيدون · قائمة الانتظار · الكفلاء والمتبرعون · إعدادات الوحدة.
- Facet filters (left panel on desktop; filter bar + bottom sheet below it) on one URL state, all lists at 20 rows, and every module form as a stepped side panel (M6) or a centred dialog (M1). No drawer is left in the module.
- API: facets routes, multi-value filters, the sponsors read, page size 20, Arabic terms — **draft PR https://github.com/lotfi029/association_api/pull/38**.
- Web: R0–R6 + Z — **draft PR https://github.com/lotfi029/association_web/pull/23**. Both stay draft (never merged, never marked ready). CI: see «CI» at the end.

## Phases

| phase | repo · commit | key proofs |
|---|---|---|
| R0 | web `3c5e7eb`, api `f762945` | recon; 210 prototype shots; 68 before-shots (0 overflow); API master build fix (DV-1) |
| R1 | api `1352db6` | `rd2` runner 11/11 (facets = SQL for 3 combos per list, M4 medical-only family, M5 fixed query count, S6b p95 76 ms / 32 ms over 2,000 families) |
| R2 | web `a0e438d` | dialog / wizard / facet specs; media spec pinned to the sidebar boundary (M1) |
| R3 | web `08efd89` | `rd2-r3` 20/0; 255 classified term changes, 20 spot checks |
| R4 | web `9795220` | `rd2-r4` 39/0 (same API per section, the hub notice, redirects, dialog CRUD, permission matrix) |
| R5 | web `af37958` | `rd2-r5` 71/0 (filters at 3 widths, register incl. duplicate NID, 20 form checks, no-Health 0 medical requests) |
| R6 | web `846dd1d` | `rd2-r6` 37/0 (sponsors filters, M2 money gate, S4, dashboard tile = API = SQL) |
| Z | web `RD2-Z: verification` (this commit; wips `b6ea5a6`…`71bebf0`, wizard fix `d7212a0`) | acceptance 27/0, w12 704/0, 13 migrated proofs 0 failures, 100 shots 0 overflow |

## Decisions A1–A6

| decision | delivered | evidence |
|---|---|---|
| A1 sidebar unchanged, one module group | yes | `git diff master -- src/app/layout/shell/` empty; nav `bensup` = bens · bwait · spons · bset |
| A2 facet filters | yes | `rd2-r5` / `rd2-r6` filters at 1440 / 1100 / 390, same URL = same rows; `docs/redesign-shots/r5/list-*` |
| A3 20 rows a page | yes | `rd2-z` §8.3 (`pageSize=20` on the list, sponsors and waiting requests); API default 20 (R1) |
| A4 module settings | yes | `rd2-r4`; `/beneficiaries/settings/<section>`, the Settings hub notice |
| A5 terms | yes | `check-terms` 0 old terms; R3 LABEL CHANGES; export `ملف-مستفيد-BEN_….pdf` (`exw1`) |
| A6 forms M6 / M1 | yes | forms gate 0; `rd2-r5` 20 form checks; `docs/redesign-shots/r5/form-*` |

## Forms

| form | pattern | steps | e2e (1440 / 390) |
|---|---|---|---|
| تسجيل مستفيد جديد | M6 | العنوان · بيانات المستفيد · العائل · بيانات العائل · بقية الأفراد · المراجعة | ✓ (empty step «ناقص», duplicate NID → «العائل», one POST) |
| تعديل بيانات المستفيد | M6 edit | بيانات المستفيد · العنوان · المراجعة | ✓ / ✓ |
| إضافة / تعديل فرد | M6 | البيانات الأساسية · الهوية · التعليم والعمل · الصحة · المراجعة | ✓ / ✓ |
| تغيير العائل | M6 | العائل الجديد · السبب · صلات الأفراد · المراجعة | ✓ / ✓ |
| فصل / نقل، دمج | M6 | (their sections) · المراجعة | ✓ (famw2 62/0, famw3 36/0) |
| بند احتياج | M6 | الفئة والفرد · البند · الكمية والتكلفة · المراجعة | ✓ / ✓ |
| السكن، رأي الباحث | M6 edit | 2 steps each | ✓ / ✓ |
| تغيير حالة المستفيد | M1 sm | | ✓ / ✓ |
| بنود الدخل / المصروفات | M1 md | | ✓ / ✓ |
| تصدير (الأقسام) | M1 md | | ✓ / ✓ |
| إضافة مرفق | drop zone + M1 sm | | ✓ / ✓ |
| إضافة / تعديل كافل | M1 md | | ✓ (S4) |
| Settings lookups, needs-tree node | M1 sm / md | | ✓ (`rd2-r4`, `fcw1`) |

## Filters

| list | facet groups | counts = SQL | same URL, same rows |
|---|---|---|---|
| المستفيدون | الحالة · الأولوية · المحافظة (→ المركز → القرية) · نوع الحالة · الكفالة · الاحتياجات · الدخل | API `rd2` R1 (3 combos) | `rd2-r5`: 255 at 1440 / 1100 / 390; `rd2-z`: «عالية» + «القاهرة» |
| الكفلاء والمتبرعون | نوع الكافل · الحالة · المستحقات · رعاية المطبخ | API `rd2` R1 | `rd2-r6`: 9 at 1440 / 1100 / 390 |

## Settings move

| section | old place → new route | permission | proof |
|---|---|---|---|
| 14 sections (gov, centers, villages, ct, prio, is, social, edu, work, health, inc, exp, tree, doc) | Settings → «البيانات الأساسية للمستفيدين» → `/beneficiaries/settings/<id>` | `Settings.View` / `Settings.Update` | `rd2-r4` (one GET per section, the same API) |

## Labels

255 classified lines changed in R3 (`docs/RD2-LABEL-CHANGES.txt`), plus R4 / R5 wording listed in RUN-STATE «LABEL CHANGES».

## Responsive sweep

`node e2e/cloud/rd2-shots.mjs after`: **100 page × width shots, 0 overflowing** (document scrollWidth ≤ window width). The pages are:

- the beneficiaries list, the waiting list, the sponsors list;
- Finance's sponsorships list and dashboard;
- two module-settings sections, the Settings hub and Finance settings;
- the 10 household tabs and the 6 sponsor tabs.

Each was taken at 390 / 768 / 1100 / 1440. `docs/REDESIGN-V2-SHOTS.md` shows each page next to the prototype v2. The household's general tab and the sponsor's info tab were taken again after the Z phone fix (label above value); all 8 are within the window.

Per-phase sweeps:
- `rd2-r4`: settings;
- `rd2-r5`: the list, three household tabs, the waiting list;
- `rd2-r6`: sponsors, the sponsor page, Finance's list.

All were within the window at the four widths.

| page group | 390 | 768 | 1100 | 1440 |
|---|---|---|---|---|
| beneficiaries list, waiting list | ✓ | ✓ | ✓ | ✓ |
| household page, 10 tabs | ✓ | ✓ | ✓ | ✓ |
| sponsors list, sponsor page (6 tabs) | ✓ | ✓ | ✓ | ✓ |
| Finance sponsorships + dashboard | ✓ | ✓ | ✓ | ✓ |
| module settings, Settings hub, Finance settings | ✓ | ✓ | ✓ | ✓ |

## Acceptance walk

`node e2e/cloud/rd2-z.mjs`: **27 steps, 0 failures** (plan v2 §8). The no-Health role is the Storekeeper: no seeded role is exactly «social worker without Health».

| item | role | result (quoted) |
|---|---|---|
| 1 sidebar unchanged, the group + «إعدادات الوحدة» | Admin | «the sidebar component files: no diff vs master — empty»; «المستفيدون والكفلاء · ["bens","bwait","spons","bset"]» |
| 2 filters on the left, «عالية» + «القاهرة» | Admin | «2 chips, 74 rows (X-Total-Count 74)»; «panel x 32, table x 301» |
| 2 same rows at 1100 / 768 / 390 | Admin | 1100: «74»; 768: «74»; 390: «sheet bottom 844, «عرض 74 نتيجة»» |
| 2b Finance keeps its sponsorships | Admin | fin = «["fov","ftx","floan","fasset","fpay","fspn","facc"]»; both old routes open as-is; grace days still in Finance settings |
| 3 20 rows a page | Admin | `/api/families?pageSize=20`, `/api/finance/sponsors?pageSize=20`, `/api/waiting-list?pageSize=20` |
| 4 wording | Admin | «no «رب الأسرة» / «الأسر والمستفيدون» / «تسجيل أسرة» on 8 screens — none»; the household page says «العائل» and «أفراد الأسرة»; the inventory picker says «المستفيد»; the export file is `ملف-مستفيد-BEN_….pdf` (`exw1`) |
| 5 settings | Admin | the hub shows the banner and no beneficiaries section; `/settings?s=ben-lookups` → `/beneficiaries/settings/gov` |
| 6 roles | Storekeeper | no «إعدادات الوحدة» (`["bens","bwait","spons"]`); «no health request … 177 requests» |
| 6 roles | Accountant | Finance «الكفالات» yes, the beneficiaries module no (`[]`) |
| 6 roles | InventoryManager | sponsors listed with no money (server-side) |
| 7 forms | Admin | `rd2-r5`: 20 form checks @1440/@390 (M6 / M1, field errors on an empty save, Escape closes, focus back) |

Every list's dates are dd/mm/yyyy (date gate 0). Money is «1,500.00 ج.م.» (the app's existing `money()`). Codes and numbers are LTR.

## Regression

| check | result |
|---|---|
| `ng lint` | All files pass linting |
| `ng test --watch=false` | 80 files, 561 tests passed |
| `ng build --configuration production` | passes (the initial-bundle budget warning predates the run: master 533.87 kB, this branch 538.89 kB) |
| hex / date / NameEn gates | 0 |
| terms / forms / settings / page-size gates | 0 (Z-8 lists the remaining 50s) |
| `git diff master -- src/app/layout/shell/ src/app/ui/pager/` | empty |
| `w12` (every nav page × every role, Arabic only) | 704 steps, 0 failures |
| `rd2-r4` / `rd2-r5` / `rd2-r6` / `rd2-z` | 39/0 · 71/0 · 37/0 · 27/0 |
| `exw1` | 28/0 |
| migrated older proofs (selectors only, `// RD2:`) | fcw0 40 · fcw1 48 · fcw2 57 · fcz 24 · famw1 68 · famw2 62 · famw3 36 · bsw1 15 · bsw2 22 · bsw3 26 · bsw4 12 · bsw5a 23 · bsw5b 31 — 0 failures each |
| API `rd2` runner | 11/11 (proof 8 on a quiet API — Z-7) |

`fcz` and `famw1` read psql and need `PGPASSWORD=postgres` in the environment.

One bug was found at Z and fixed: a wizard closed through its host's `open` input reopened on «المراجعة» (`ui/form-wizard/form-wizard.ts`, Z-6; spec added, fcw2 checks it).

## Deviations / Blockers / Open questions

- **Deviations:** DV-1 (API master did not build; fixed in `f762945`), DV-2 (facets on a sibling route), DV-3 (the «التوزيعات والوجبات» tab kept).
- **Blockers:** none.
- **Open questions:** Q1 «مستخدم في» counts on the module settings (omitted meanwhile); Q2 a per-sponsor payments and history read (built from the sponsorships' details meanwhile).

Full text in `docs/REDESIGN-V2-RUN-STATE.md`.

## CI

Green on every pushed web head; the API head `1352db6` is green. Both PRs stay draft.
