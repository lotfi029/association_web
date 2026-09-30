import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import type { OverpaymentPolicy, SponsorSettingsItem, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';

const STATUS_VARIANT: Readonly<Record<string, PillVariant>> = {
  Draft: 'archived',
  Active: 'success',
  Suspended: 'warning',
  Completed: 'accent',
  Cancelled: 'archived',
};

/**
 * W10: the supplier drawer's «الكفالات» tab, for a donor (a vendor is never a sponsor — D-FIN-2):
 * - `GET /api/finance/sponsors/{supplierId}/sponsorships` (`Finance.Sponsorships.View` — the drawer renders the tab only
 *   then), the caller's funds only; a row opens `/finance/sponsorships?open=`.
 * - «إعدادات الكافل» (`…Manage` only — the read needs it too): `GET/PUT /sponsors/{supplierId}/settings` — grace days
 *   (0–365) and the overpayment policy (Reject | Credit); `isDefault` reads «الافتراضي العام». A 404 means one of the
 *   sponsor's sponsorships is outside the caller's funds (FIN-FIX-1 C2).
 * Lives in this feature (a feature may not import another) and reads `data/finance` directly.
 */
@Component({
  selector: 'app-supplier-sponsorships',
  imports: [AmsButton, AmsField, AmsPill, RouterLink],
  template: `
    @if (list.isLoading() && !list.hasValue()) {
      <div class="ss-loading">جارٍ التحميل…</div>
    } @else if (listError(); as msg) {
      <p class="ss-error">{{ msg }}</p>
    } @else {
      <div class="ss-wrap">
        <table class="ss-table" data-testid="supplier-sponsorships">
          <thead>
            <tr>
              <th>الكفالة</th>
              <th>المستفيد</th>
              <th class="num">المبلغ</th>
              <th class="num">المحصَّل</th>
              <th class="num">المتأخر</th>
              <th>الحالة</th>
            </tr>
          </thead>
          <tbody>
            @for (s of rows(); track s.id) {
              <tr>
                <td><a class="ss-link" routerLink="/finance/sponsorships" [queryParams]="{ open: s.id }">{{ s.number }}</a></td>
                <td>{{ s.beneficiaryNameAr }}</td>
                <td class="num">{{ money(s.amount) }} / {{ enumLabel('sponsorshipPreset', s.preset) }}</td>
                <td class="num">{{ money(s.totals.received) }}</td>
                <td class="num">{{ s.totals.overdue > 0 ? money(s.totals.overdue) : '—' }}</td>
                <td><ams-pill [variant]="variant(s.status)">{{ enumLabel('sponsorshipStatus', s.status) }}</ams-pill></td>
              </tr>
            } @empty {
              <tr>
                <td colspan="6" class="ss-empty">لا كفالات لهذا الكافل.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }

    @if (canManage()) {
      <h3 class="ss-head">إعدادات الكافل</h3>
      @if (settings.isLoading() && !settings.hasValue()) {
        <div class="ss-loading">جارٍ التحميل…</div>
      } @else if (settingsLoadError(); as msg) {
        <p class="ss-error" data-testid="sponsor-settings-denied">{{ msg }}</p>
      } @else if (settings.value(); as s) {
        <dl class="ss-deflist" data-testid="sponsor-settings">
          <dt>مهلة التأخر</dt>
          <dd>{{ s.graceDays }} يوم{{ s.isDefault ? ' (الافتراضي العام)' : ' (مخصص)' }}</dd>
          <dt>الدفع الزائد</dt>
          <dd>{{ enumLabel('overpaymentPolicy', s.overpaymentPolicy) }}{{ s.isDefault ? ' (الافتراضي العام)' : ' (مخصص)' }}</dd>
        </dl>
        <div class="ss-form">
          <ams-field
            label="مهلة التأخر (يوم)"
            kind="number"
            [step]="1"
            [minValue]="0"
            [maxValue]="365"
            [value]="$any(form().graceDays)"
            (valueChange)="form.set({ graceDays: $any($event), policy: form().policy })"
          />
          <ams-field
            label="الدفع الزائد"
            kind="select"
            [options]="policyOptions"
            [value]="form().policy"
            (valueChange)="form.set({ graceDays: form().graceDays, policy: $any($event) })"
          />
        </div>
        <p class="ss-hint">ينطبق على كل كفالات هذا الكافل. تغيير «رصيد دائن» إلى «رفض الزيادة» يُبقي الرصيد الدائن الموجود.</p>
        @if (saveError(); as msg) {
          <p class="ss-error">{{ msg }}</p>
        }
        <ams-button variant="primary" size="sm" [disabled]="saving()" (click)="save()">حفظ لهذا الكافل</ams-button>
      }
    }
  `,
  styles: `
    :host { display: block; width: 100%; min-width: 0; }
    .ss-wrap { overflow-x: auto; max-width: 100%; }
    .ss-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .ss-table th, .ss-table td { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border); text-align: start; }
    .ss-table th { color: var(--text-2); font-weight: 600; }
    .ss-table .num { text-align: end; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .ss-empty, .ss-loading { text-align: center; color: var(--text-3); padding: var(--s4) 0; }
    .ss-error { color: var(--danger); font-size: 13px; }
    .ss-link { color: var(--accent); text-decoration: underline; }
    .ss-head { margin: var(--s5) 0 var(--s2); font-size: 15px; font-weight: 600; }
    .ss-deflist { display: grid; grid-template-columns: minmax(0, 140px) minmax(0, 1fr); gap: var(--s2) var(--s4); font-size: 14px; margin: 0 0 var(--s3); }
    .ss-deflist dt { color: var(--text-2); font-size: 13px; }
    .ss-deflist dd { margin: 0; font-weight: 500; }
    .ss-form { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr)); gap: var(--s3); }
    .ss-hint { font-size: 12px; color: var(--text-3); }
  `,
})
export class SupplierSponsorships {
  private readonly api = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly policyOptions: readonly FieldOption[] = enumOptions('overpaymentPolicy');

  readonly supplierId = input.required<string>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));

  protected readonly list = httpResource<readonly SponsorshipSummary[]>(() => `/api/finance/sponsors/${this.supplierId()}/sponsorships`);
  protected readonly rows = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly listError = computed(() => {
    const error = this.list.error();
    return error ? this.message(error) : null;
  });

  protected readonly settings = httpResource<SponsorSettingsItem>(() =>
    this.canManage() ? `/api/finance/sponsors/${this.supplierId()}/settings` : undefined,
  );
  protected readonly settingsLoadError = computed(() => {
    const error = this.settings.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse && error.status === 404
      ? 'إعدادات هذا الكافل غير متاحة لك: له كفالات في صناديق خارج صلاحيتك.'
      : this.message(error);
  });
  protected readonly form = signal<{ graceDays: number | null; policy: OverpaymentPolicy }>({ graceDays: 7, policy: 'Reject' });
  protected readonly saving = signal(false);
  protected readonly saveError = signal<string | null>(null);

  constructor() {
    effect(() => {
      const s = this.settings.hasValue() ? this.settings.value() : undefined;
      if (!s) return;
      untracked(() => this.form.set({ graceDays: s.graceDays, policy: s.overpaymentPolicy }));
    });
  }

  protected variant(status: string): PillVariant {
    return STATUS_VARIANT[status] ?? 'accent';
  }

  protected async save(): Promise<void> {
    if (!this.canManage() || !this.settings.hasValue()) return;
    const f = this.form();
    const grace = f.graceDays;
    if (grace === null || !Number.isInteger(grace) || grace < 0 || grace > 365) {
      this.saveError.set('أيام السماح عدد صحيح بين 0 و365.');
      return;
    }
    this.saving.set(true);
    this.saveError.set(null);
    try {
      await firstValueFrom(this.api.setSettings(this.supplierId(), { graceDays: grace, overpaymentPolicy: f.policy }));
      this.toast.show('حُفظت إعدادات الكافل — تنطبق على كل كفالاته.', 'success');
      this.settings.reload();
      this.list.reload();
    } catch (error: unknown) {
      this.saveError.set(this.message(error));
    } finally {
      this.saving.set(false);
    }
  }

  private message(error: unknown): string {
    if (!(error instanceof HttpErrorResponse)) return 'حدث خطأ.';
    return error.status === 404 ? 'غير موجود أو خارج صناديقك' : this.errorDisplay.messageFor(error);
  }
}
