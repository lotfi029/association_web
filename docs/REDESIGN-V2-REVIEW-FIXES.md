# Redesign v2 review: fixes included in the sponsorship-monthly run

From the owner's review of web PR #23 / API PR #38 (2026-11-03). F5 (cherry-pick the API master build fix f762945 to master) is the owner's and is NOT part of this run.

| # | Problem | Fix | Phase |
|---|---|---|---|
| F1 | The sponsor page loads the whole suppliers list (GET /api/suppliers?includeInactive=true) to find one sponsor, and its money by name search (/api/finance/sponsors?search=<name>&pageSize=50). Wrong row possible with similar names; the 50 cap can miss the sponsor. | Add GET /api/finance/sponsors/{supplierId}: one row, same shape and same money redaction as the list. The page uses it; no list or name-search read remains. | S2 (API), S4 (web) |
| F2 | «المدفوعات» and «السجل» fire one GET /api/finance/sponsorships/{id} per sponsorship, capped at 20. | Replaced by the new set-based reads: /api/finance/sponsors/{id}/month, /months, /ledger (paged, fund-scoped, bare array + X-Total-Count). Remove the per-sponsorship calls and the cap note. | S2, S4 |
| F3 | Phone is required in the sponsor dialog but optional in the API; existing sponsors without a phone can't be edited. | Phone optional in the dialog, with the hint «يفضل إضافة رقم للتواصل». | S4 |
| F4 | NeedTarget labels still say «الأسرة» / «مستفيد» (API NeedLabels.Ar(NeedTarget) in Beneficiaries.Domain/Needs/NeedEnums.cs; web NEED_TARGET_LABELS in data/beneficiaries/models/need.model.ts). Under the new terms «مستفيد» means the household. | Family → «المستفيد», Beneficiary → «فرد», Either → «أيٌّ منهما» in API and web; add the API enum label files to check-terms. | S5 |
