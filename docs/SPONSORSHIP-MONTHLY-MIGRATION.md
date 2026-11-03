# Sponsorships by month - conversion dry run

Source database: `ams_modular` (copied to `ams_modular_spmdry`), 2026-11-03T20:16Z. Counts and numbers only - no names.

> **Validated on seed data only** (the cloud dev database holds kproof seed data, made by the legacy installment runners `fin5`, `bs`, `fin9`). **Run `DB=<a production copy> scripts/spm/dry-run.sh` (API repo) on a restored production copy before deploying.** The conversion migration `SPMMonthlyConvert` checks itself (M2): any per-sponsor difference ≠ 0 or a negative balance raises an exception and converts nothing.

Result: **difference 0 for every sponsor**; legacy installments, allocations and transaction columns byte-identical before/after (md5 below).

## Sponsorships
| model | status | count |
|---|---|---|
| 1 | 2 | 3 |
| 2 | 1 | 4 |
| 2 | 2 | 31 |
| 2 | 3 | 2 |
| 2 | 4 | 1 |
| 2 | 5 | 3 |

## Flagged (stay Model 1): Day/Week periods or a monthly amount that rounds to 0
- 1 rows: unit 1 × 10
- 2 rows: unit 2 × 1
- total flagged: 3

## Rounding (Month×N / Year×N where amount ÷ periods is not exact to 2 decimals)
- 0 rows; largest per-month rounding 0

## Per sponsor: old collected = Σ credits + balance (difference must be 0)
| sponsor # | old collected | Σ credits | balance | difference |
|---|---|---|---|---|
| 1 | 103910.00 | 91210.00 | 12700.00 | 0.00 |
| 2 | 0 | 0 | 0 | 0 |
| 3 | 0 | 0 | 0 | 0 |
| 4 | 1800.00 | 1800.00 | 0.00 | 0.00 |
| 5 | 1500.00 | 1500.00 | 0.00 | 0.00 |
| 6 | 0 | 0 | 0 | 0 |
| 7 | 0 | 0 | 0 | 0 |
| 8 | 0 | 0 | 0 | 0 |
| 9 | 0 | 0 | 0 | 0 |

## Per month: old collected for the month (live allocations, converted rows) vs new المدفوع (credits)
| month | old allocated | new credits | capped into balance |
|---|---|---|---|
| 09/2026 | 1900.00 | 1900.00 | 0.00 |
| 10/2026 | 1900.00 | 1900.00 | 0.00 |
| 11/2026 | 6010.00 | 6010.00 | 0.00 |
| 12/2026 | 4200.00 | 4200.00 | 0.00 |
| 01/2027 | 3600.00 | 3600.00 | 0.00 |
| 02/2027 | 3300.00 | 3300.00 | 0.00 |
| 03/2027 | 3300.00 | 3300.00 | 0.00 |
| 04/2027 | 3300.00 | 3300.00 | 0.00 |
| 05/2027 | 2000.00 | 2000.00 | 0.00 |
| 06/2027 | 2000.00 | 2000.00 | 0.00 |
| 07/2027 | 2000.00 | 2000.00 | 0.00 |
| 08/2027 | 2000.00 | 2000.00 | 0.00 |
| 09/2027 | 2000.00 | 2000.00 | 0.00 |
| 10/2027 | 2000.00 | 2000.00 | 0.00 |
| 11/2027 | 2000.00 | 2000.00 | 0.00 |
| 12/2027 | 2000.00 | 2000.00 | 0.00 |
| 01/2028 | 2000.00 | 2000.00 | 0.00 |
| 02/2028 | 2000.00 | 2000.00 | 0.00 |
| 03/2028 | 2000.00 | 2000.00 | 0.00 |
| 04/2028 | 2000.00 | 2000.00 | 0.00 |
| 05/2028 | 1000.00 | 1000.00 | 0.00 |
| 06/2028 | 1000.00 | 1000.00 | 0.00 |
| 07/2028 | 1000.00 | 1000.00 | 0.00 |
| 08/2028 | 1000.00 | 1000.00 | 0.00 |
| 09/2028 | 1000.00 | 1000.00 | 0.00 |
| 10/2028 | 1000.00 | 1000.00 | 0.00 |
| 11/2028 | 1000.00 | 1000.00 | 0.00 |
| 12/2028 | 1000.00 | 1000.00 | 0.00 |
| 01/2029 | 1000.00 | 1000.00 | 0.00 |
| 02/2029 | 1000.00 | 1000.00 | 0.00 |
| 03/2029 | 1000.00 | 1000.00 | 0.00 |
| 04/2029 | 1000.00 | 1000.00 | 0.00 |
| 05/2029 | 1000.00 | 1000.00 | 0.00 |
| 06/2029 | 1000.00 | 1000.00 | 0.00 |
| 07/2029 | 1000.00 | 1000.00 | 0.00 |
| 08/2029 | 1000.00 | 1000.00 | 0.00 |
| 09/2029 | 1000.00 | 1000.00 | 0.00 |
| 10/2029 | 1000.00 | 1000.00 | 0.00 |
| 11/2029 | 1000.00 | 1000.00 | 0.00 |
| 12/2029 | 1000.00 | 1000.00 | 0.00 |
| 01/2030 | 1000.00 | 1000.00 | 0.00 |
| 02/2030 | 1000.00 | 1000.00 | 0.00 |
| 03/2030 | 1000.00 | 1000.00 | 0.00 |
| 04/2030 | 1000.00 | 1000.00 | 0.00 |
| 05/2030 | 1000.00 | 1000.00 | 0.00 |
| 06/2030 | 1000.00 | 1000.00 | 0.00 |
| 07/2030 | 1000.00 | 1000.00 | 0.00 |
| 08/2030 | 1000.00 | 1000.00 | 0.00 |
| 09/2030 | 1000.00 | 1000.00 | 0.00 |
| 10/2030 | 1000.00 | 1000.00 | 0.00 |
| 11/2030 | 1000.00 | 1000.00 | 0.00 |
| 12/2030 | 1000.00 | 1000.00 | 0.00 |
| 01/2031 | 1000.00 | 1000.00 | 0.00 |
| 02/2031 | 1000.00 | 1000.00 | 0.00 |
| 03/2031 | 1000.00 | 1000.00 | 0.00 |
| 04/2031 | 1000.00 | 1000.00 | 0.00 |
| 05/2031 | 1000.00 | 1000.00 | 0.00 |
| 06/2031 | 1000.00 | 1000.00 | 0.00 |
| 07/2031 | 1000.00 | 1000.00 | 0.00 |
| 08/2031 | 1000.00 | 1000.00 | 0.00 |
| 09/2031 | 1000.00 | 1000.00 | 0.00 |
| 10/2031 | 1000.00 | 1000.00 | 0.00 |
| 11/2031 | 1000.00 | 1000.00 | 0.00 |

## Capped sponsor-months (M5: old allocations above the month's required; excess stays in the balance)
- 0 sponsor-months capped, 0 moved to balances

## Legacy incomes still pending at cutover (M4: no credit; land in the balance when approved)
- 0 incomes, amount 0

## Legacy rows unchanged (counts and checksums)
- SponsorshipInstallments 364 rows, md5 ad4d64b89bf2380851f64d5b15d4e220
- SponsorshipAllocations 127 rows, md5 7242b4bda4735a5ef3b0350ce0b2d7e9

## Legacy checksums before / after the migrations
```
before:
SponsorshipInstallments 364 ad4d64b89bf2380851f64d5b15d4e220
SponsorshipAllocations 127 7242b4bda4735a5ef3b0350ce0b2d7e9
FinancialTransactions (legacy columns) 46 2c7eca723222441dedf22be811d3f5d4
after:
SponsorshipInstallments 364 ad4d64b89bf2380851f64d5b15d4e220
SponsorshipAllocations 127 7242b4bda4735a5ef3b0350ce0b2d7e9
FinancialTransactions (legacy columns) 46 2c7eca723222441dedf22be811d3f5d4
```
Legacy rows unchanged: YES
