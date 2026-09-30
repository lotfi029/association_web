# Prompt: implement design v2 (D0 → D9 + DA), no stopping

Paste this into a Claude Code session on **`association_web`**, locally or in the `ams-web-chain` cloud environment. The API is the sibling `association_api`: `../accosiation_api` locally, or the path `scripts/cloud-setup-web.sh` sets up in the cloud.

---

## Read first

- `CLAUDE.md`, `README.md`, and the last sections of `PROGRESS.md`.
- **`docs/DESIGN-V2-PLAN.md`**. Copy it from `D:\Freelance\Association\docs\` in D0 if it isn't in the repo yet.
- **The design:** `design/v2/*.dc.html` and `design/v2/canvas.json`.
  - Each artboard is one screen at 1440×900. **Its inline styles are the spec**: colours, sizes, radii, spacing, type.
  - `DesignSystem.dc.html` holds the tokens. `Sidebar.dc.html` and `Topbar.dc.html` are the shell.
  - The `<script type="text/x-dc">` blocks only hold demo data and demo interactions. Bind to real data, and never copy the demo values.
- **Behaviour reference:** `design/association-prototype.html` v3.5, `docs/WEB-CHAIN-PLAN.md`, and the API `*.Contracts`.

## Run

Execute **D0 → D9 in order, plus DA in the API repo before D8**, in one continuous run. **Don't ask me anything.**

**Branches** (each pushed after every commit, never merged, never `master`):
- web: `design-v2` from `master`;
- API: `design-reads` from `master`.

**Per session:**
1. Build exactly as the plan's row says, applying D-1 … D-11.
2. Run the gates:
   - `ng lint`;
   - `ng build --configuration production` (with no Google access);
   - `ng test`;
   - the axe check (0 serious issues);
   - the responsive sweep at 390/768/1440, with no horizontal page scroll;
   - the HR regression.
3. Run the session's proof (`e2e/cloud/d<n>.mjs`) **and** re-run, through the redirects, the old proofs that cover the pages you touched (`w1`–`w11`, `fu1`). Each must end with 0 failures, zero 403 and zero visible GUIDs.
4. Screenshot each new page at 1440 into `e2e/cloud/out/` and compare it with its artboard; fix visible differences.
5. Write PROGRESS `## D<n>`: coverage, the proofs with document numbers, the gates, "Decisions taken", and «Deferred to local».
6. Run the secret grep: 0.
7. Make one commit `D<n>: …`, then push.

**DA** follows the API rules:
- build `-warnaserror`; `dotnet format` on the changed files;
- AMS0001/AMS0002;
- resx;
- kproof `da1.mjs` plus the full suite;
- `has-pending-model-changes` × 7, with no migration;
- the money checks;
- the secret gate;
- PROGRESS `## DA`, one commit, push, and a draft PR into `master`.

Restart the API on `design-reads` before D8.

## Non-negotiables

- **No feature is lost.** Every screen, action and deep link that works today still works, reached through the new IA or through `legacy-routes.ts` (D-1, D-4).
- **No hex values in components.** Only the tokens from `_tokens.scss`.
- **Fonts:** Tajawal and Inter, self-hosted, with no Google requests (D-7).
- **Real data only.** No demo names, dates or amounts. Search, activity and the union list stay hidden until DA lands; they are never faked.
- **Permissions:** every action and every call is gated by permission. Scope, SelfApproval and fund-scope rules are unchanged.
- **Unchanged house rules:**
  - Arabic only;
  - KPROOF UTF-8 data;
  - BR-007: never delete;
  - passwords only in memory.

## Anything not covered

Use, in order:
1. the plan;
2. the artboard;
3. prototype v3.5;
4. the closest existing screen;
5. the most conservative option.

Record each such choice under "Decisions taken" and continue.

**The only allowed stop:** Postgres or the API won't start after 3 retries.

## Final summary

- the commit per session and DA's;
- both PR links;
- the 9-role walkthrough table;
- the sweep, axe and responsive results;
- the old-proof re-run table;
- «every old route → new page» verified (count);
- every "Decisions taken" and everything «Deferred to local».

Start with D0.
