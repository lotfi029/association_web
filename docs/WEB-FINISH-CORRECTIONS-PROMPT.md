# Prompt for Claude Code: corrections to "Finish the web client: M0.1 → M8"

Paste this into the same session, before starting M0.1:

---

Your plan is **approved with 9 corrections**. The full review is in `docs/WEB-FINISH-PLAN-REVIEW.md`. Update your plan with these, then start M0.1 and run straight through to M8, as decided.

1. **W1: fallback for operate scope.**
   - Use exactly `canOperate(item) = item.canOperate ?? (scope.canOperateAll || !scope.hasAll)` in `ScopeStore`, and let every scoped write button follow it.
   - Only the case where the user can view all but not operate all goes on the Blocked list (B1.1-2).
   - Don't show "(عرض فقط)" until the API sends the field.
2. **W2: English `detail` without B1.1-3.**
   - When a proof expects the server's Arabic message and gets English, record the code in a "B1.1-3 resx list" in PROGRESS.
   - Count the proof as passed on behaviour (status code and UI state).
   - **Don't** add module codes to `ar.json`.
3. **W3: B1.1 in parallel.** The owner is running API B1.1 in parallel. At each module gate, check whether `web-support-b1` / `master` has B1.1 merged. If it has, restart the API on it and close the Blocked items that depended on it.
4. **W4: KPROOF data chain.**
   - Keep a table in PROGRESS: `SPLIT-WH` / Storekeeper `EMP_0016`, `KPROOF-K4-A` / Cook `EMP_0017`, and the products used.
   - Each module records the document numbers it created.
   - M3 receives enough of two ingredient products into `SPLIT-WH` to feed M5 → M6 → M7.
5. **W5: logins and screenshots.**
   - Log in only through the real `/login` screen.
   - Passwords come from reset + change-password and live only in the running session; never write them to a file.
   - Take screenshots at the presets that render. Prove 1440 and 1100 px by DOM measurement plus one screenshot where possible, and label which is which.
6. **W6: `?open=<id>` helper.**
   - Put `drawerParam()` in `core/router/` or `util/`: it reads and writes `open`, uses `replaceUrl`, and removing the param closes the drawer.
   - Build it in M1. **Don't retrofit the HR drawers.**
7. **W7: repair the corrupted names.** In M0.1, fix the `????` names (`SPLIT-WH`, `KPROOF-WH1`, the affected EMP rows) with `PUT` requests sending UTF-8 from a file. Record the rows fixed. Never delete.
8. **W8: correct the file paths.** The nav config is `src/app/layout/nav.config.ts`; change-password is `src/app/features/auth/change-password/change-password.ts`.
9. **W9: first commit.** The M0.1 commit also adds:
   - `docs/COMPLETION-PLAN.md`
   - `docs/COMPLETION-PROMPT.md`
   - `docs/B1-M0-IMPLEMENTATION-REVIEW.md`
   - `docs/WEB-FINISH-PLAN-REVIEW.md`
   - `design/association-prototype.html` (v3.1)

Everything else in your plan stays as written. If the live API disagrees with any of this, stop and report.
