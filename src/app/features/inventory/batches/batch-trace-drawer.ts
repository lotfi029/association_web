import { Component, computed, effect, inject, input, output } from '@angular/core';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { InventoryPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import type { BatchListRow } from '@data/inventory/models/batch.model';
import type { BatchTraceReport } from '@data/inventory/models/report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDrawer } from '@ui/drawer/drawer';
import { transactionTypeLabel } from '../transactions/transactions-list';
import { safeHttpResource } from '@util/safe-resource';

/**
 * D4 (design v2, artboard InvStock «مسار الدفعة»): a batch's card — product, supplier, unit value, expiry — and its trail:
 * every movement of the batch across every warehouse (`GET /api/inventory/reports/batch-traceability`, the report's own
 * read, so only with `Inventory.Reports.View`; without it the card alone, with a note). Opened from a batches row.
 */
@Component({
  selector: 'app-batch-trace-drawer',
  imports: [AmsDrawer],
  template: `
    <ams-drawer [open]="batch() !== null" [title]="title()" (closed)="closed.emit()">
      @if (batch(); as b) {
        <dl class="deflist">
          <dt>الصنف</dt>
          <dd>{{ product() }}</dd>
          <dt>رقم الدفعة</dt>
          <dd class="num" dir="ltr">{{ b.batchNumber === '(none)' ? 'بدون دفعة' : b.batchNumber }}</dd>
          <dt>المورد</dt>
          <dd>{{ supplier() }}</dd>
          <dt>قيمة الوحدة</dt>
          <dd class="num">{{ money(b.unitValue) }}</dd>
          <dt>الانتهاء</dt>
          <dd class="num">{{ b.expiryDate ? formatDateOnly(b.expiryDate) : '—' }}</dd>
        </dl>

        <h3 class="trace-h">مسار الدفعة</h3>
        @if (!canTrace()) {
          <p class="trace-note">عرض مسار الدفعة يتطلب صلاحية عرض تقارير المخزون.</p>
        } @else if (trace.isLoading()) {
          <p class="trace-note">جارٍ التحميل…</p>
        } @else if (rows().length === 0) {
          <p class="trace-empty">لا توجد حركات مسجّلة على هذه الدفعة في سجل الحركات الحالي.</p>
        } @else {
          <ol class="trace" data-testid="batch-trace">
            @for (r of rows(); track $index) {
              <li class="trace__row" [class.trace__row--out]="r.quantity < 0">
                <span class="trace__sign" aria-hidden="true">{{ r.quantity < 0 ? '−' : '+' }}</span>
                <div class="trace__text">
                  <b>{{ r.type }}</b> · {{ r.warehouse }}
                  <small>{{ r.when }} · {{ r.by }}</small>
                </div>
                <b class="num trace__qty" dir="ltr">{{ r.qty }}</b>
              </li>
            }
          </ol>
        }
      }
    </ams-drawer>
  `,
  styles: `
    .deflist {
      display: grid;
      grid-template-columns: 120px 1fr;
      gap: var(--s3) var(--s4);
      margin: 0 0 var(--s5);
      font-size: var(--fs-body);
    }
    .deflist dt {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .deflist dd {
      margin: 0;
      font-weight: 500;
    }
    .trace-h {
      font-size: var(--fs-body);
      font-weight: 700;
      color: var(--text-strong);
      margin-bottom: var(--s3);
    }
    .trace-note,
    .trace-empty {
      font-size: var(--fs-sm);
      color: var(--text-2);
    }
    .trace-empty {
      padding: var(--s5);
      border: 1px dashed var(--border-2);
      border-radius: var(--r-card);
      text-align: center;
    }
    .trace {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
    }
    .trace__row {
      display: flex;
      align-items: flex-start;
      gap: var(--s3);
      padding: var(--s3) 0;
      border-bottom: 1px solid var(--border);
    }
    .trace__sign {
      width: 20px;
      text-align: center;
      font-weight: 700;
      color: var(--success);
    }
    .trace__row--out .trace__sign {
      color: var(--danger);
    }
    .trace__text {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 2px;
      font-size: var(--fs-body);
    }
    .trace__text small {
      font-size: var(--fs-label);
      color: var(--text-2);
    }
  `,
})
export class BatchTraceDrawer {
  private readonly refs = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;

  readonly batch = input.required<BatchListRow | null>();
  readonly closed = output<void>();

  protected readonly canTrace = computed(() => this.permissions.has(InventoryPermissions.Reports.View));
  protected readonly product = computed(() => {
    const b = this.batch();
    return b ? (this.refs.products().get(b.productId)?.nameAr ?? '—') : '';
  });
  protected readonly supplier = computed(() => {
    const b = this.batch();
    return b?.supplierId ? (this.refs.suppliers().get(b.supplierId)?.nameAr ?? '—') : '—';
  });
  protected readonly title = computed(() => (this.batch() ? `دفعة ${this.product()}` : ''));

  protected readonly trace = safeHttpResource<BatchTraceReport>(() => {
    const b = this.batch();
    return b && this.canTrace()
      ? { url: '/api/inventory/reports/batch-traceability', params: { productId: b.productId, batchNumber: b.batchNumber } }
      : undefined;
  });

  constructor() {
    // R1: the actors' names through the lookups' ?ids= (no id on screen).
    effect(() => {
      const t = this.trace.hasValue() ? this.trace.value() : null;
      if (t) this.refs.resolveEmployeeNames([...new Set(t.transactions.map((x) => x.employeeId))]);
    });
  }

  protected readonly rows = computed(() => {
    const t = this.trace.hasValue() ? this.trace.value() : null;
    return (t?.transactions ?? []).map((x) => ({
      type: transactionTypeLabel(x.transactionType),
      warehouse: this.refs.warehouses().get(x.warehouseId)?.nameAr ?? '—',
      when: formatInstantCairo(x.transactionDate),
      by: this.refs.employeeNames().get(x.employeeId)?.fullNameAr ?? '—',
      quantity: x.quantity,
      qty: number(x.quantity),
    }));
  });
}
