# Finance rev. 2 web: run prompt (R2W0 → R2W9)

The owner's approval of the execution plan (`docs/FINANCE-R2-WEB-EXEC-PLAN.md`), with amendments N1–N8. Kept verbatim
in the session transcript; the binding points:

- **API branch:** `finance-r2-fix1` if it exists, else `finance-r2` @ `2f45c62`+ with the fallback column of §6; flags
  in `r2-baseline.ts` from the route list, never the branch name.
- **N1** R2W0: run the API's `fin10 fin11` so the fin11 loans exist (a failure on a fresh DB is a stop).
- **N2** R2W0: detect reads from the route list only; no write call; A-6 by one GET as the Accountant.
- **N3** R2W2–R2W5: read the fin11 loans by tag, never act on them; writes only on `KPROOF-R2W*` data.
- **N4** R2W5: write-off on the R2W3 loan (FinanceManager requests, Admin approves → «معفى»), then reverse the entry
  (another approver) → Active.
- **N5** R2W7: «إلغاء آخر تشغيل» only on the proof's own run for a month only its tagged assets fall in, else open the
  confirm and cancel; record which.
- **N6** R2W8: payroll step 2's accounts = the fund's active accounts; fallback hint «الرصيد لا يشمل المصروفات المعلقة».
- **N7** Home: the late-borrowers card calls `/loans/dashboard` only with Loans.View, cached per session; proved by a
  role without it making no such call.
- **N8** R2W9: the PR body says "depends on association_api PR #18 (+ R2-FIX-1); merge the API first"; the inventory
  marks every fallback read **temporary**.
- Small points: C6 local pills (STATUS_MAP untouched); C7 web-only labels listed for the API; C18 kept; `lnAppr` per
  permission (Transactions.Approve alone → 0); «قرض قائم» only with the I-1 route.
- R2W-FU (the next session's scope after R2-FIX-1) is written into PROGRESS when the fallback ran.
