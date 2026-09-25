# Review: Claude Code's plan "Finish the web client: M0.1 → M8"

**Checked against:**
- `docs/COMPLETION-PLAN.md` (§3–§6)
- `docs/B1-M0-IMPLEMENTATION-REVIEW.md`
- the web repo as reviewed (`51c0b00`)
- the API at `web-support-b1` @ `13cbf1a`

**Verdict:** ✅ **Approve, with 9 corrections.**

The sequence, the gates, the stop rule, the choice of `data/<module>/`, and building `?open=<id>` as shared infrastructure are all right. Proceeding without B1.1 is acceptable, but the plan doesn't fully spell out what that costs, and a few details are wrong or missing.

---

## 1. What's right

- Follows the plan file as the source of truth, including the order and the rule of one commit per module, never pushed.
- Uses the gate from plan §4 (lint, production build, 4-width sweep, HR regression check, prototype pairs, PROGRESS entry), the stop-and-report rule and `/compact` after the commit.
- Identifies the right files for M0.1-1 … M0.1-9.
- Adds a web `CLAUDE.md` with the UTF-8 and `KPROOF-` rules. That's a good addition.
- `?open=<id>` doesn't exist yet, so building it once in M1 and reusing it is correct.

## 2. Corrections

| # | Severity | Where | Problem | Fix |
|---|---|---|---|---|
| **W1** | Must | Decision 1, "leave the guard permissive" | "Permissive" is undefined. The only case the missing field gets wrong is **HasAll and not CanOperateAll**. In every other case, today's data is already exact: a Storekeeper's list holds only kept items, and Admin/InventoryManager have `CanOperateAll`. | Use one fallback expression and nothing else: `canOperate(item) = item.canOperate ?? (scope.canOperateAll \|\| !scope.hasAll)`. Buttons follow it; the server still enforces with 403. Log only the "view-all without operate-all" case as **Blocked (B1.1-2)**. Don't show "(عرض فقط)" until the field exists. |
| **W2** | Must | Decision 1, the missing B1.1-3 (Arabic resx audit) | Several exit proofs need the **server's Arabic message**: the M4 threshold, M7's second shortage click, the M7 inactive meal 409, the M3 entitlement check. Without B1.1-3, some module codes may come back with an English `detail`. The plan doesn't say what to do then. | When a proof returns an English `detail`: record the code in a **"B1.1-3 resx list"** in PROGRESS and count the proof as passed on *behaviour* (status code, the button refused, the UI state). **Don't** add module codes to `ar.json`, because that would double-translate once the resx lands (plan §3.4 / M0.1-8). Hand the list to the API session. |
| **W3** | Should | Decision 1 | B1.1 is treated as "later, separately", but it is small and independent. Every B1.1-blocked item stays open until it lands. | Run **Prompt A** (API B1.1) in a parallel Claude Code session in the API repo now. When the owner has merged it, the web session re-checks the Blocked items at the next module gate (restart the API on the merged `master`) and closes them. |
| **W4** | Should | Test data continuity | The key proofs are chained: an M3 receipt gives the stock, the M5 issue from a kitchen request uses it, M6 receives it short, and M7 needs materials in the Cook's kitchen for production. The plan treats each module's data as independent. | Keep a **"KPROOF data chain"** table in PROGRESS: warehouse `SPLIT-WH` (Storekeeper `EMP_0016`), kitchen `KPROOF-K4-A` (Cook `EMP_0017`), and the products used. Each module records the document numbers it created for the next module. M3 must receive enough of two ingredient products into `SPLIT-WH` for M5 → M6 → M7. |
| **W5** | Should | Logins and screenshots (lessons from M0) | M0 hit two tooling limits. ① The classifier refused to write tokens to a file. ② The browser pane can't screenshot 1440 px reliably. | ① Log in only through the real `/login` screen. Get passwords from `POST /api/employees/{id}/password-reset` + change-password, kept only in the running session and never written to a file. ② Take screenshots at the presets that render (375 and 768), and prove 1440 and 1100 by DOM measurement plus one screenshot where possible. Label which is which in PROGRESS. |
| **W6** | Should | `?open=<id>` infrastructure | Where it lives, and whether HR changes, isn't said. | Put it in `core/router/` or `util/`: a `drawerParam()` helper that reads and writes `open`, uses `replaceUrl`, and closes the drawer when the param is removed. **Don't retrofit the HR drawers**, since plan rule 3 says HR is unchanged. |
| **W7** | Should | `????` rows (B1.1-5 not done) | Corrupted Arabic names in `SPLIT-WH`, `KPROOF-WH1` and the EMP rows will show up in every screenshot of the data chain. | Repairing *data* with `PUT` through the API is allowed from this session (it isn't an API code change). Do it in M0.1, using UTF-8 from a file, and record the rows fixed. Never delete. |
| **W8** | Nit | M0.1 paths | The nav config is at `src/app/layout/nav.config.ts`, not `layout/shell/nav.config.ts`. Change-password is `features/auth/change-password/change-password.ts`. | Fix both paths in the plan. |
| **W9** | Nit | M0.1 commit | The plan file rule "commit the plan file with the first commit" is missing. | The M0.1 commit also adds `docs/COMPLETION-PLAN.md`, `docs/COMPLETION-PROMPT.md`, `docs/B1-M0-IMPLEMENTATION-REVIEW.md`, `docs/WEB-FINISH-PLAN-REVIEW.md` and `design/association-prototype.html` v3.1. |

## 3. Confirmations (no change)

- Reporting after each module and continuing without waiting is the owner's decision (decision 2), so keep it.
- Making `data/<module>/` a deliberate departure from HR's `features/<x>/services/` is correct; ESLint already enforces the layer.
- For the M0.1-3 trace, reproducing the old flow on a throwaway branch is fine. Delete the branch afterwards; it's a local branch, not data.
