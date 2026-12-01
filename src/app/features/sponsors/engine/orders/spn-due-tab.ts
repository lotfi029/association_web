import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnDueRow } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { addDays, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { fundingVariant, httpError, options, spnLabel } from '../spn-shared';

const keyOf = (r: SpnDueRow): string => `${r.assignmentId}|${r.day}`;

/**
 * SPN «المستحق» (`GET /api/spn/due`): what the sponsorships owe their beneficiaries in a date range, with who funds each row.
 * Picking rows of ONE sponsorship and ONE kind prepares a disbursement order (`POST /api/spn/orders`). A held row can't be picked.
 */
@Component({
  selector: 'app-spn-due-tab',
  imports: [AmsButton, AmsDate, AmsDialog, AmsEmpty, AmsField, AmsKpiRow, AmsPill, SpnLookupPicker],
  template: `
    <div class="toolbar">
      <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
      <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [(value)]="fundId" />
      <ams-field kind="date" label="من" [(value)]="from" />
      <ams-field kind="date" label="إلى" [minDate]="from() ?? null" [(value)]="to" />
      <ams-field kind="select" label="النوع" [options]="kindOptions" [(value)]="kind" />
    </div>

    @if (due.value(); as d) {
      <ams-kpi-row [items]="kpis()" label="ملخص المستحق" />
      @if (d.rows.length) {
        <div class="toolbar">
          <span class="muted">المحدد: {{ selected().size }} — {{ money(selectedTotal()) }}</span>
          <span class="spacer"></span>
          @if (canPrepare()) {
            <ams-button variant="primary" [disabled]="!selected().size" (click)="orderOpen.set(true)" data-testid="spn-due-order">إعداد أمر صرف</ams-button>
          }
        </div>
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-due">
            <thead><tr><th></th><th>الكفالة</th><th>الاحتياج</th><th>الأسرة</th><th>الفرد</th><th>التاريخ</th><th>النوع</th><th>المبلغ / الكمية</th><th>الكفيل</th><th>التمويل</th></tr></thead>
            <tbody>
              @for (r of d.rows; track keyOf(r)) {
                <tr>
                  <td>
                    @if (canPrepare() && r.funding !== 'Held') {
                      <input type="checkbox" [checked]="selected().has(keyOf(r))" [disabled]="!pickable(r)" (change)="toggle(r, $any($event.target).checked)" [attr.aria-label]="'اختيار ' + r.needNumber" />
                    }
                  </td>
                  <td dir="ltr">{{ r.sponsorshipNumber }}</td>
                  <td><span dir="ltr">{{ r.needNumber }}</span> {{ r.titleAr }}</td>
                  <td>{{ r.familyNameAr }}</td>
                  <td>{{ r.beneficiaryNameAr ?? '—' }}</td>
                  <td><ams-date [value]="r.day" /></td>
                  <td>{{ label('spnNature', r.kind) }}@if (r.isCashAlternative) { <span class="muted">(بديل نقدي)</span> }</td>
                  <td class="num">{{ r.kind === 'Goods' && r.quantity !== null ? r.quantity : money(r.amount) }}</td>
                  <td>{{ r.memberNameAr ?? '—' }}</td>
                  <td><ams-pill [variant]="fundingVariant(r.funding)">{{ label('spnFunding', r.funding) }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      } @else {
        <ams-empty message="لا مستحقات في هذه الفترة." />
      }
    } @else if (due.error()) {
      <p class="error" role="alert">تعذّر تحميل المستحق. <button class="linkbtn" (click)="due.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

    <ams-dialog [(open)]="orderOpen" title="إعداد أمر صرف" size="sm" saveLabel="إعداد" [busy]="busy()" (saved)="createOrder()" testId="spn-order-create">
      <p>{{ selected().size }} بندًا من كفالة <span dir="ltr">{{ pickedSponsorship() }}</span> — {{ money(selectedTotal()) }}</p>
      <ams-field kind="textarea" label="ملاحظات (اختياري)" [(value)]="notes" />
      <p class="muted">يُعتمد الأمر من شخص آخر، ثم يُنفّذ بعد التحقق من رصيد الصندوق.</p>
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnDueTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly fundingVariant = fundingVariant;
  protected readonly keyOf = keyOf;
  private readonly router = inject(Router);

  protected readonly canPrepare = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorOrders.Prepare));
  protected readonly kindOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnNature', ['Cash', 'Goods'])];
  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(false) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly fundId = signal<string | null>('');
  protected readonly from = signal<string | null>(todayCairo());
  protected readonly to = signal<string | null>(addDays(todayCairo(), 30));
  protected readonly kind = signal<string | null>('');

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, status: 'Active', page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  protected readonly due = safeRxResource({
    params: () => ({ sponsorshipId: this.sponsorshipId(), fundId: this.fundId() || null, from: this.from(), to: this.to(), kind: this.kind() || null }),
    stream: ({ params }) => {
      this.selected.set(new Map());
      return this.api.due(params);
    },
  });

  protected readonly selected = signal<ReadonlyMap<string, SpnDueRow>>(new Map());
  protected readonly selectedTotal = computed(() => [...this.selected().values()].reduce((s, r) => s + (r.amount ?? 0), 0));
  private readonly first = computed(() => this.selected().values().next().value ?? null);
  protected readonly pickedSponsorship = computed(() => this.first()?.sponsorshipNumber ?? '');

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const d = this.due.value();
    if (!d) return [];
    return [
      { key: 'total', label: 'إجمالي المستحق', value: money(d.total) },
      { key: 'cash', label: 'منه نقدي', value: money(d.cashTotal) },
      { key: 'held', label: 'معلّق (بلا تمويل)', value: money(d.heldTotal), tone: d.heldTotal > 0 ? 'warn' : null },
      { key: 'rows', label: 'البنود', value: String(d.rows.length) },
    ];
  });

  protected readonly orderOpen = signal(false);
  protected readonly notes = signal<string | null>('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  /** Only rows of the first picked row's sponsorship and kind can join it (one order = one sponsorship, one kind). */
  protected pickable(r: SpnDueRow): boolean {
    const f = this.first();
    return !f || (f.sponsorshipId === r.sponsorshipId && f.kind === r.kind);
  }

  protected toggle(r: SpnDueRow, on: boolean): void {
    const next = new Map(this.selected());
    if (on) next.set(keyOf(r), r);
    else next.delete(keyOf(r));
    this.selected.set(next);
  }

  protected createOrder(): void {
    const rows = [...this.selected().values()];
    const f = rows[0];
    if (!f) return;
    this.error.set('');
    this.busy.set(true);
    firstValueFrom(
      this.api.createOrder({
        sponsorshipId: f.sponsorshipId,
        kind: f.kind,
        rows: rows.map((r) => ({ assignmentId: r.assignmentId, day: r.day })),
        notes: (this.notes() ?? '').trim() || null,
      }),
    )
      .then((r) => {
        this.toast.show('أُعدّ أمر الصرف وهو بانتظار الاعتماد.', 'success');
        this.orderOpen.set(false);
        this.notes.set('');
        this.due.reload();
        void this.router.navigate([], { queryParams: { tab: 'orders', open: r.id }, queryParamsHandling: 'merge' });
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.error.set(http ? this.errors.messageFor(http) : 'تعذّر إعداد الأمر.');
      })
      .finally(() => this.busy.set(false));
  }
}
