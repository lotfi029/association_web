import { Component, computed, inject, input, model, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { of } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions, SuppliersPermissions } from '@core/permissions/permissions';
import type { SponsorMonthCreditItem, SponsorMonthHousehold, SponsorMonthRow } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { sponsorStatusLabel, sponsorStatusVariant } from '@util/sponsorship-month';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { SpmKpi, SpmKpis } from './spm-kpis';
import { safeRxResource } from '@util/safe-resource';

const HOUSEHOLD_COLUMNS: readonly TableColumn[] = [
  { key: 'family', label: 'المستفيد', stackRole: 'main' },
  { key: 'person', label: 'الفرد' },
  { key: 'need', label: 'بند الاحتياج' },
  { key: 'amount', label: 'المبلغ الشهري', numeric: true, stackRole: 'end' },
  { key: 'open', label: 'فتح المستفيد', stackRole: 'action' },
];
const CREDIT_COLUMNS: readonly TableColumn[] = [
  { key: 'date', label: 'التاريخ', stackRole: 'main' },
  { key: 'source', label: 'المصدر' },
  { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end' },
];

/** The month dot / reason tone (UI spec §1): current teal, next accent, manual amber. */
export function reasonTone(kind: string | null | undefined): 'current' | 'next' | 'manual' {
  return kind === 'Next' ? 'next' : kind === 'Manual' ? 'manual' : 'current';
}

/**
 * SPM (UI spec §4) «التفاصيل» (M1 large dialog, read view; a bottom sheet on a phone): `GET /api/finance/sponsors/{id}/month`
 * (`Finance.Sponsorships.View`) - the sponsor's month, 5 KPIs, the households he covers and what was counted for the month.
 * Its actions are handed to the host (the forms live there, so after a payment the details reopen).
 */
@Component({
  selector: 'app-sponsor-month-details',
  imports: [AmsButton, AmsDate, AmsDialog, AmsPill, AmsTable, AmsCellTemplateDirective, RouterLink, SpmKpis],
  templateUrl: './sponsor-month-details.html',
  styleUrls: ['./spm-forms.scss', './sponsor-month-details.scss'],
})
export class SponsorMonthDetails {
  private readonly api = inject(SponsorMonthApiService);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly statusLabel = sponsorStatusLabel;
  protected readonly statusVariant = sponsorStatusVariant;
  protected readonly householdColumns = HOUSEHOLD_COLUMNS;
  protected readonly creditColumns = CREDIT_COLUMNS;
  protected readonly reasonTone = reasonTone;

  readonly open = model(false);
  readonly supplierId = input<string | null>(null);
  /** A month the dashboard is showing by hand, else null (the sponsor's own shown month). */
  readonly month = input<string | null>(null);
  readonly pay = output<SponsorMonthRow>();
  readonly applyBalance = output<SponsorMonthRow>();
  readonly addHousehold = output<string>();
  readonly closed = output<void>();

  protected readonly canPay = computed(() => this.permissions.has(FinancePermissions.Sponsorships.RecordPayment));
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  // RVF (H7): the sponsor page opens with either gate, like its API.
  protected readonly canOpenSponsor = computed(() =>
    this.permissions.has(SuppliersPermissions.Suppliers.View) || this.permissions.has(FinancePermissions.Sponsorships.View));
  protected readonly canOpenFamily = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));

  protected readonly detail = safeRxResource({
    params: () => (this.open() && this.supplierId() ? { id: this.supplierId()!, month: this.month() } : null),
    stream: ({ params }) => (params ? this.api.sponsorMonth(params.id, params.month) : of(null)),
  });
  protected readonly d = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly row = computed(() => this.d()?.sponsor ?? null);
  protected readonly title = computed(() => this.row()?.nameAr ?? 'التفاصيل');
  protected readonly subtitle = computed(() => {
    const r = this.row();
    if (!r) return null;
    return `${enumLabel('supplierType', r.supplierType)} · آخر دفعة ${r.lastPaymentDate ? formatDateOnly(r.lastPaymentDate) : '—'}`;
  });
  protected readonly kpis = computed<readonly SpmKpi[]>(() => {
    const r = this.row();
    if (!r) return [];
    return [
      { key: 'required', label: 'المطلوب منه', value: money(r.required) },
      { key: 'households', label: 'يكفلهم', value: number(r.households), unit: 'مستفيد', tone: 'accent' },
      { key: 'paid', label: 'المدفوع', value: money(r.paid), tone: 'ok' },
      { key: 'remaining', label: 'المتبقي', value: money(r.remaining), tone: r.remaining > 0 ? 'danger' : null },
      { key: 'balance', label: 'رصيد الكافل', value: money(r.balance), tone: r.balance > 0 ? 'accent' : null },
      // RVF: unpaid earlier months carried forward.
      ...((r.arrears ?? 0) > 0 ? [{ key: 'arrears', label: 'متأخرات شهور سابقة', value: money(r.arrears ?? 0), tone: 'danger' as const }] : []),
    ];
  });
  protected readonly households = computed(() => this.d()?.households ?? []);
  protected readonly credits = computed(() => (this.d()?.credits ?? []).filter((c) => c.state !== 'Void'));
  protected readonly footer = computed(() => ({ family: 'الإجمالي', amount: money(this.row()?.required ?? 0) }));
  protected readonly balanceDisabled = computed(() => {
    const r = this.row();
    return !r || r.balance <= 0 || r.available <= 0;
  });

  protected readonly householdId = (h: SponsorMonthHousehold) => h.sponsorshipId;
  protected readonly creditId = (c: SponsorMonthCreditItem) => c.id;
  protected readonly householdText = (h: SponsorMonthHousehold, key: string): string => {
    switch (key) {
      case 'family':
        return `${h.familyNameAr} ${h.familyNumber}`;
      case 'person':
        return h.beneficiaryNameAr ?? 'كل الأسرة';
      case 'need':
        return h.needCategoryNameAr ? `${h.needCategoryNameAr} (${money(h.needAmount)})` : 'بدون بند';
      case 'amount':
        return money(h.monthlyAmount);
      default:
        return '';
    }
  };
  protected readonly creditText = (c: SponsorMonthCreditItem, key: string): string => {
    switch (key) {
      case 'date':
        return formatDateOnly(c.date);
      case 'source':
        return c.source === 'Balance' ? 'من الرصيد' : 'دفعة';
      case 'amount':
        return money(c.amount);
      default:
        return '';
    }
  };
}
