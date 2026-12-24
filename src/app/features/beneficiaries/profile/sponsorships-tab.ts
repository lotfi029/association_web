import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnNeedStatus, SpnSponsorshipStatus } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { forkJoin } from 'rxjs';

const NEED_VARIANT: Record<SpnNeedStatus, PillVariant> = {
  Draft: 'neutral',
  PendingApproval: 'warning',
  Approved: 'info',
  Sponsored: 'success',
  Ended: 'neutral',
  Cancelled: 'danger',
};

const SPONSORSHIP_VARIANT: Record<SpnSponsorshipStatus, PillVariant> = {
  Draft: 'neutral',
  Active: 'success',
  Suspended: 'warning',
  Closed: 'neutral',
};

/**
 * SPN: the household's «الكفالات» tab - its sponsorship needs and the sponsorships that carry them, read from the
 * sponsorship engine (`/api/spn/needs?familyId=`, `/api/spn/sponsorships?familyId=`, `Beneficiaries.Sponsorships.View`; the
 * page renders the tab only then). They are managed on «الكفالات» (`/sponsorships`); a number opens the record's window
 * there, and «احتياج كفالة جديد» opens the need form already on this household.
 */
@Component({
  selector: 'app-beneficiary-sponsorships',
  imports: [AmsButton, AmsDate, AmsLoadError, AmsLoading, AmsPill, RouterLink],
  template: `
    <div class="bs-head">
      <p class="bs-hint">تُدار من صفحة «الكفالات» · هنا للعرض</p>
      @if (canManage()) {
        <ams-button variant="primary" size="sm" (click)="newNeed()" data-testid="bs-new-need">احتياج كفالة جديد</ams-button>
      }
    </div>
    @if (data.isLoading() && !data.hasValue()) {
      <ams-loading />
    } @else if (loadError(); as msg) {
      <ams-load-error [message]="msg" hint="" (retried)="data.reload()" />
    } @else {
      <h3 class="bs-title">احتياجات الكفالة</h3>
      <div class="bs-wrap">
        <table class="bs-table" data-testid="beneficiary-spn-needs">
          <thead>
            <tr>
              <th>الرقم</th>
              <th>البيان</th>
              <th>الفرد</th>
              <th>النوع</th>
              <th>التكرار</th>
              <th class="num">المبلغ</th>
              <th>الاستحقاق</th>
              <th>الحالة</th>
              <th>الكفالة</th>
            </tr>
          </thead>
          <tbody>
            @for (n of needs(); track n.id) {
              <tr>
                <td><a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'needs', open: n.id }" dir="ltr">{{ n.number }}</a></td>
                <td>{{ n.titleAr }}</td>
                <td>{{ n.beneficiaryNameAr || 'كل الأسرة' }}</td>
                <td>{{ label('spnNature', n.nature) }}</td>
                <td>{{ n.kind === 'OneTime' ? label('spnNeedKind', n.kind) : n.durationNameAr || '—' }}</td>
                <td class="num">{{ n.currentAmount === null ? '—' : money(n.currentAmount) }}</td>
                <td><ams-date [value]="n.dueDate" /></td>
                <td><ams-pill [variant]="needVariant[n.status]">{{ label('spnNeedStatus', n.status) }}</ams-pill></td>
                <td>
                  @if (n.sponsorshipId) {
                    <a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: n.sponsorshipId }" dir="ltr">{{ n.sponsorshipNumber }}</a>
                  } @else {
                    —
                  }
                </td>
              </tr>
            } @empty {
              <tr><td colspan="9" class="bs-empty">لا توجد احتياجات كفالة.</td></tr>
            }
          </tbody>
        </table>
      </div>
      <h3 class="bs-title">الكفالات</h3>
      <div class="bs-wrap">
        <table class="bs-table" data-testid="beneficiary-sponsorships">
          <thead>
            <tr>
              <th>الرقم</th>
              <th>الكفالة</th>
              <th>النوع</th>
              <th>الكفلاء</th>
              <th>الصندوق</th>
              <th>البداية</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (s of sponsorships(); track s.id) {
              <tr>
                <td><a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: s.id }" dir="ltr">{{ s.number }}</a></td>
                <td>{{ s.nameAr }}</td>
                <td>{{ label('spnSponsorshipType', s.type) }}</td>
                <td>{{ s.sponsorsAr || '—' }}</td>
                <td>{{ s.fundNameAr || '—' }}</td>
                <td><ams-date [value]="s.startDate" /></td>
                <td><ams-pill [variant]="sponsorshipVariant[s.status]">{{ label('spnSponsorshipStatus', s.status) }}</ams-pill></td>
              </tr>
            } @empty {
              <tr><td colspan="7" class="bs-empty">لا توجد كفالات.</td></tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s3); width: 100%; min-width: 0; }
    .bs-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--s2); }
    .bs-hint { margin: 0; color: var(--text-3); font-size: var(--fs-sm); }
    .bs-title { margin: var(--s2) 0 0; font-size: var(--fs-md); font-weight: 600; }
    .bs-wrap { overflow-x: auto; max-width: 100%; }
    .bs-table { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); }
    .bs-table th, .bs-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .bs-table th { color: var(--text-2); font-weight: 600; }
    .bs-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .bs-empty { text-align: center; color: var(--text-3); padding: var(--s4) 0; }
    .bs-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class FamilySponsorshipsTab {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly spn = inject(SpnApiService);
  protected readonly money = money;
  protected readonly needVariant = NEED_VARIANT;
  protected readonly sponsorshipVariant = SPONSORSHIP_VARIANT;

  readonly familyId = input.required<string>();
  /** A merged household is history: no new need. */
  readonly readOnly = input(false);

  protected readonly canManage = computed(() => !this.readOnly() && this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly data = safeRxResource({
    params: () => ({ familyId: this.familyId() }),
    stream: ({ params }) => forkJoin({ needs: this.spn.needs(params), sponsorships: this.spn.sponsorships(params) }),
  });
  protected readonly needs = computed(() => this.data.value()?.needs.items ?? []);
  protected readonly sponsorships = computed(() => this.data.value()?.sponsorships.items ?? []);
  protected readonly loadError = computed(() => {
    const error = this.data.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.';
  });

  protected label(kind: Parameters<typeof enumLabel>[0], value: string): string {
    return enumLabel(kind, value);
  }

  protected newNeed(): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab: 'needs', new: '1', familyId: this.familyId() } });
  }
}
