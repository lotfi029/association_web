# Claude Code prompt: UIA-W run (v2 corrections)

Paste the text below the line into the Claude Code session that holds the UIA-W plan. If it is a new session, copy these three files into `docs/` first: `UIA-W-PLAN-REVIEW.md`, `UIA-W-PLAN-REVIEW-2.md` and `UIA-W-PLAN-REVISED.md`.

---

The revised UIA-W plan is now **v2**: `docs/UIA-W-PLAN-REVISED.md`. Treat it as the source of truth. Corrections V1–V12 still apply. Eight new ones, W1–W8, are listed in `docs/UIA-W-PLAN-REVIEW-2.md`. Read both review docs before you start.

New corrections:

1. **[W1] Breakpoints.** Use only `bp-tablet` (≤1180), `bp-narrow` (≤900) and `bp-phone` (≤560) from `styles/_breakpoints.scss`. Don't add or change a breakpoint.
   - The pager shows everything above 1180.
   - At `bp-tablet` it hides «اذهب إلى».
   - At `bp-phone` it switches to two rows, with no size select and no first/last buttons.
   - 1100 and 768 are test widths only.
2. **[W2] Lint boundaries.** `core` may import only `core` and `util`.
   - Put `ReportViewModel` and `ReportFilterVm` in `ui/report-shell/report-view-model.ts`, not in `core/`.
   - The adapters stay in each feature.
   - The gate fails on any `boundaries/dependencies` error or on any new `eslint-disable` added for one.
3. **[W3] One element per hook.** Flyout and pinned items use `data-flyout-nav-id` and `data-pin-nav-id`, never `data-nav-id`.
   - Add a spec that every `data-nav-id` value occurs once.
   - In rail mode, e2e navigation goes through the flyout hook.
4. **[W4] Rail styles.** Write one SCSS mixin for the rail look and include it twice:
   - under `.shell--rail`, which is the user's collapse choice;
   - under the existing 901–1199 `@media` rule.

   Don't measure the viewport width in JS.
5. **[W5] Where `requires` lives.** It is a static `readonly string[]` field on each registry entry. The catalog reads it directly, and each adapter sets `ReportFilterVm.required` from it.
   - Add a spec per registry: every name in `requires` is a real filter `param`.
   - In that spec, check that inventory's old per-filter `required` flags equal `requires`.
6. **[W6] Test id.** Put `data-testid="list-pager"` on the `ams-pager` root.
7. **[W7] Arabic search.** Add `util/arabic-normalize.ts` with a spec:
   - أ, إ and آ become ا;
   - ة becomes ه;
   - ى becomes ي;
   - strip tashkeel and tatweel.

   Apply it to both the catalog query and the text it searches. Proof: «اصناف» finds «الأصناف».
8. **[W8]** Fix «تغييرات غير مطبّقة»؛ so the bullet ends in `;` (or nothing).

**Process (unchanged):**

- **Order:** pre-flight (9 items) → P0, only if the Needs API routes are gone in `accosiation_api` → P → S → R.
- **After each phase:**
  - commit;
  - add a PROGRESS entry;
  - run the gate, including the old e2e suites `w0`–`w12`, `fu1` and the report proofs;
  - report;
  - **wait for "go"**.

**Rules (unchanged):**

- Web-only.
- Arabic only.
- No change to any permission gate.
- Tokens only.
- localStorage access inside try/catch.
- Use the real `/login`, with zero 403s and no GUIDs on screen.
- Never save credentials to a file.
- Never push or merge.

Start with the pre-flight in PROGRESS `## UIA-W pre-flight`. If anything there contradicts v2, stop and report.
