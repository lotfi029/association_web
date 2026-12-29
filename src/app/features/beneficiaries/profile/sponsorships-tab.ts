import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnNeedStatus, SpnNeedSummary, SpnSponsorshipStatus, SpnSponsorshipSummary } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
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
  imports: [AmsButton, AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsPill, AmsTable, RouterLink],
  template: `
    <div class="bs-head">
      <p class="bs-hint">تُدار من صفحة «الكفالات» · هنا للعرض</p>
      @if (canManage()) {
        <ams-button variant="secondary" (click)="newNeed()" data-testid="bs-new-need">احتياج كفالة جديد</ams-button>
      }
    </div>
    @if (data.isLoading() && !data.hasValue()) {
      <ams-loading />
    } @else if (loadError(); as msg) {
      <ams-load-error [message]="msg" hint="" (retried)="data.reload()" />
    } @else {
      <h3 class="bs-title">احتياجات الكفالة</h3>
      @if (needs().length) {
        <div class="ams-table-list even">
        <ams-table data-testid="beneficiary-spn-needs" label="احتياجات الكفالة" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="needColumns" [cellText]="needText" [rows]="needs()" [rowId]="byId">
          <ng-template amsCellTemplate="title" let-n>
            <span class="ams-row__name" [title]="n.titleAr">{{ n.titleAr }}</span>
            <span class="ams-row__sub"><a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'needs', open: n.id }" dir="ltr">{{ n.number }}</a></span>
          </ng-template>
          <ng-template amsCellTemplate="person" let-n><span class="ams-cell" [title]="needText(n, 'person')">{{ needText(n, 'person') }}</span></ng-template>
          <ng-template amsCellTemplate="nature" let-n>
            <span class="ams-cell">{{ label('spnNature', n.nature) }}</span>
            <span class="ams-row__sub">{{ needText(n, 'repeat') }}</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-n><ams-pill [variant]="needVariant(n.status)">{{ label('spnNeedStatus', n.status) }}</ams-pill></ng-template>
          <ng-template amsCellTemplate="sponsorship" let-n>
            @if (n.sponsorshipId) {
              <a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: n.sponsorshipId }" dir="ltr">{{ n.sponsorshipNumber }}</a>
            } @else { — }
          </ng-template>
        </ams-table>
        </div>
      } @else {
        <p class="bs-hint">لا توجد احتياجات كفالة.</p>
      }
      <h3 class="bs-title">الكفالات</h3>
      @if (sponsorships().length) {
        <div class="ams-table-list even">
        <ams-table data-testid="beneficiary-sponsorships" label="الكفالات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="sponsorshipColumns" [cellText]="sponsorshipText" [rows]="sponsorships()" [rowId]="byId">
          <ng-template amsCellTemplate="name" let-s>
            <span class="ams-row__name" [title]="s.nameAr">{{ s.nameAr }}</span>
            <span class="ams-row__sub"><a class="bs-link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: s.id }" dir="ltr">{{ s.number }}</a></span>
          </ng-template>
          <ng-template amsCellTemplate="sponsors" let-s><span class="ams-cell" [title]="s.sponsorsAr ?? ''">{{ s.sponsorsAr || '—' }}</span></ng-template>
          <ng-template amsCellTemplate="fund" let-s><span class="ams-cell" [title]="s.fundNameAr ?? ''">{{ s.fundNameAr || '—' }}</span></ng-template>
          <ng-template amsCellTemplate="status" let-s><ams-pill [variant]="sponsorshipVariant(s.status)">{{ label('spnSponsorshipStatus', s.status) }}</ams-pill></ng-template>
        </ams-table>
        </div>
      } @else {
        <p class="bs-hint">لا توجد كفالات.</p>
      }
    }
  `,
  styleUrl: '../family-shared.scss',
  styles: `
    :host { display: flex; flex-direction: column; gap: var(--s3); width: 100%; min-width: 0; }
    .bs-head { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: var(--s2); }
    .bs-hint { margin: 0; color: var(--text-3); font-size: var(--fs-sm); }
    .bs-title { margin: var(--s2) 0 0; font-size: var(--fs-card); font-weight: 700; color: var(--heading); }
    .bs-link { color: var(--accent); text-decoration: underline; }
  `,
})
export class FamilySponsorshipsTab {
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly spn = inject(SpnApiService);
  protected readonly money = money;
  protected readonly needVariant = (s: SpnNeedStatus): PillVariant => NEED_VARIANT[s];
  protected readonly sponsorshipVariant = (s: SpnSponsorshipStatus): PillVariant => SPONSORSHIP_VARIANT[s];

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

  protected readonly byId = (r: { readonly id: string }): string => r.id;
  protected readonly needColumns: readonly TableColumn[] = [
    { key: 'title', label: 'البيان', stackRole: 'main' },
    { key: 'person', label: 'الفرد' },
    { key: 'nature', label: 'النوع' },
    { key: 'amount', label: 'المبلغ', numeric: true },
    { key: 'due', label: 'الاستحقاق' },
    { key: 'sponsorship', label: 'الكفالة' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly needText = (n: SpnNeedSummary, key: string): string => {
    switch (key) {
      case 'person':
        return n.beneficiaryNameAr || 'كل الأسرة';
      case 'repeat':
        return n.kind === 'OneTime' ? this.label('spnNeedKind', n.kind) : n.durationNameAr || '—';
      case 'amount':
        return n.currentAmount === null ? '—' : money(n.currentAmount);
      case 'due':
        return formatDateOnly(n.dueDate);
      default:
        return '';
    }
  };
  protected readonly sponsorshipColumns: readonly TableColumn[] = [
    { key: 'name', label: 'الكفالة', stackRole: 'main' },
    { key: 'type', label: 'النوع' },
    { key: 'sponsors', label: 'الكفلاء' },
    { key: 'fund', label: 'الصندوق' },
    { key: 'start', label: 'البداية' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
  ];
  protected readonly sponsorshipText = (s: SpnSponsorshipSummary, key: string): string =>
    key === 'type' ? this.label('spnSponsorshipType', s.type) : key === 'start' ? formatDateOnly(s.startDate) : '';

  protected label(kind: Parameters<typeof enumLabel>[0], value: string): string {
    return enumLabel(kind, value);
  }

  protected newNeed(): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab: 'needs', new: '1', familyId: this.familyId() } });
  }
}
