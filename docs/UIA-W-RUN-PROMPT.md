# Claude Code prompt: UIA-W run, with corrections to your plan

Paste the text below the line into the same Claude Code session that wrote the UIA-W execution plan. If you are starting a fresh session, first copy the two docs listed in that text into `docs/`.

---

Your UIA-W execution plan is **approved, with corrections**. The full review is in `docs/UIA-W-PLAN-REVIEW.md` and the revised plan is in `docs/UIA-W-PLAN-REVISED.md`. Read both. **Treat the revised plan as the source of truth**, ahead of your own plan wherever the two differ.

Here are the corrections:

1. **[V1] Needs is not gone on `master`.**
   - On disk, `features/inventory/reports/report-registry.ts:247` still declares `needs-fulfilment`.
   - `features/beneficiaries/needs/needs-page.html` still exists, with a 0-based `.pagination`.

   Do this:
   - Record `git branch --show-current` and `git log -1`.
   - Check whether the Needs API routes still exist in `accosiation_api`, from its source.
   - If they are gone, run commit **P0** (`UIA-P0: remove dead Needs UI`) before Phase P.
   - Otherwise, migrate needs-page as the ninth `.pagination`.
2. **[V2] Don't "fix" `ams-paged-table`.** It already forwards the templates through `forwardedTemplates`; that is the W12 fix. Write a spec that proves it, and change code only if the spec fails.
3. **[V3] Phase R needs a filter model:** `ReportFilterVm` inside `ReportViewModel`, as defined in revised plan §R.
   - Finance's sponsor and beneficiary pickers become `custom` filters with templates.
   - `requires` is derived from `required` on those filters.
   - Export reads the applied filters only.
4. **[V4] The flyout must not live inside `.sb__scroll`.** That element has `overflow-y: auto`, so the flyout would be clipped.
   - Render it at the sidebar root with `position: fixed`, positioned from the trigger's `getBoundingClientRect()` and clamped to the viewport.
   - Close it when the list scrolls.
   - Give the root items' tooltip the same treatment.
5. **[V5] Hide the pager only when `totalCount ≤ min(pageSizeOptions)`.** Hiding it when `totalCount ≤ pageSize` would strand a user who chose 100 rows.
6. **[V6] Keep `chef`; don't rename it.** New icons use camelCase: `user`, `handHeart`, `salad`, `store`, `bookOpen`, `monitor`.
7. **[V7] Paging query params are `page` and `pageSize`.** First inventory the param names already in use. Read the legacy names once and rewrite them with `replaceUrl`.
8. **[V8] Old finance report links must keep working.** Map the legacy finance report params to `f.<param>` once, on load.
9. **[V9] Full-width `r` handling applies only to pages with `sideEntries`, which means Reports.**
   - An old URL that named a report must open that report.
   - A bare module URL opens the catalog; record that as a change.
10. **[V10] Kitchen's `summary()` goes to `notes`, not `metrics`.** Keep `data-testid="report-summary"`.
11. **[V11]** Phase S commit: `UIA-S: collapsible sidebar, rail flyouts, pins`. State the quick-nav descope in the body.
12. **[V12] Stop after every phase** (P0 if it runs, then P, S and R). For each one:
    - commit;
    - write the PROGRESS entry;
    - run the gate, **including the existing e2e suites `w0`–`w12`, `fu1` and the report proofs**;
    - report;
    - **wait for "go"** before starting the next phase.

**Also apply these:**

- The collapsed state lives in `Shell` (`.shell--rail`), and the sidebar receives `rail` as an input.
- Pins are neither read nor written when there is no `userId`.
- Printing a paged report either fetches every row through the export loop, or prints «صفحة x من y» in the header. Record which one you did.
- For every page you moved from 0-based to 1-based, quote the network `page` value before and after.
- Grep the report adapters for client-side sums (`reduce(` / `sum` over `rows`).
- Extra live proofs:
  - with 60 rows at a page size of 100, the pager stays visible;
  - the flyout opens on the last module in the rail without being clipped;
  - an old finance report link opens with its filters.

**Rules that don't change:**

- Web-only. No API changes.
- Arabic only. The Latin sweep must pass.
- Every permission gate stays exactly as it is.
- Tokens only. Every localStorage call goes through try/catch.
- Use the real `/login`. Zero 403s and zero GUIDs on screen.
- Never save credentials to a file. Never push or merge.

**Start with the pre-flight** (revised plan, 9 items) and write it to PROGRESS `## UIA-W pre-flight`. If anything there contradicts the revised plan, stop and report it. Otherwise continue with P0 or P.
