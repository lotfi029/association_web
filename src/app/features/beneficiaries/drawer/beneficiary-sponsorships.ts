import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { enumLabel } from '@util/enum-labels';
import { AmsPill, PillVariant } from '@ui/pill/pill';

const STATUS_VARIANT: Readonly<Record<string, PillVariant>> = {
  Draft: 'archived',
  Active: 'success',
  Suspended: 'warning',
  Completed: 'accent',
  Cancelled: 'archived',
};

/**
 * W10 (prototype v3.5 `finBenSection`): the beneficiary drawer's «الكفالات» tab — `GET /api/finance/beneficiaries/{id}/sponsorships`
 * (`Finance.Sponsorships.View`; the drawer renders the tab only then, so never a 403). The API returns the sponsorships in
 * the caller's funds only. A row opens the sponsorship on the finance screen (`/finance/sponsorships?tab=sponsorships&open=`, same gate).
 * Lives in this feature (a feature may not import another) and reads `data/finance` directly.
 */
@Component({
  selector: 'app-beneficiary-sponsorships',
  imports: [AmsPill, RouterLink],
  template: `
    @if (list.isLoading() && !list.hasValue()) {
      <div class="bs-loading">جارٍ التحميل…</div>
    } @else if (loadError(); as msg) {
      <p class="bs-error">{{ msg }}</p>
    } @else {
      <div class="bs-wrap">
        <table class="bs-table" data-testid="beneficiary-sponsorships">
          <thead>
            <tr>
              <th>الكفالة</th>
              <th>الكافل</th>
              <th>الفرد المكفول</th>
              <th class="num">المبلغ</th>
              <th class="num">المحصَّل</th>
              <th class="num">المتأخر</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (s of rows(); track s.id) {
              <tr>
                <td><a class="bs-link" routerLink="/finance/sponsorships" [queryParams]="{ tab: 'sponsorships', open: s.id }">{{ s.number }}</a></td>
                <td>{{ s.sponsorNameAr }}</td>
                <td data-testid="bs-member">
                  @if (s.member; as m) {
                    {{ m.fullNameAr }} ({{ m.relationAr }})
                    @if (m.isOrphan) {
                      <ams-pill variant="info">يتيم</ams-pill>
                    }
                  } @else {
                    الأسرة كلها
                  }
                </td>
                <td class="num">{{ money(s.amount) }} / {{ enumLabel('sponsorshipPreset', s.preset) }}</td>
                <td class="num">{{ money(s.totals.received) }}</td>
                <td class="num">{{ s.totals.overdue > 0 ? money(s.totals.overdue) : '—' }}</td>
                <td><ams-pill [variant]="variant(s.status)">{{ enumLabel('sponsorshipStatus', s.status) }}</ams-pill></td>
              </tr>
            } @empty {
              <tr>
                <td colspan="7" class="bs-empty">لا كفالات لهذه الأسرة.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    .bs-wrap { overflow-x: auto; max-width: 100%; }
    .bs-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .bs-table th, .bs-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .bs-table th { color: var(--text-2); font-weight: 600; }
    .bs-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bs-empty, .bs-loading { text-align: center; color: var(--text-3); padding: var(--s4) 0; }
    .bs-error { color: var(--danger); font-size: 13px; }
    .bs-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class BeneficiarySponsorships {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;

  readonly beneficiaryId = input.required<string>();

  protected readonly list = httpResource<readonly SponsorshipSummary[]>(() => `/api/finance/beneficiaries/${this.beneficiaryId()}/sponsorships`);
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly loadError = computed(() => {
    const error = this.list.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  });

  protected variant(status: string): PillVariant {
    return STATUS_VARIANT[status] ?? 'accent';
  }
}
