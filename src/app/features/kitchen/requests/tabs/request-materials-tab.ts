import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { RequestMaterialItem, RequestMaterials } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * KD-1 / KD-5 / KD-7: «المواد» of a production request - for each item what the request needs, what the kitchen's own store
 * already covers and what is left to buy, priced (the main warehouses are not a source - KD-7). The price comes from the
 * request's own price, else the stock's moving average, else an estimate; a `Kitchen.Costing.Manage` holder sets the
 * request's own price (costing only - never a stock value) while the request is open. Money is null without Costing.View.
 */
@Component({
  selector: 'app-kitchen-request-materials-tab',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField, AmsSegmented],
  template: `
    @if (res.error()) {
      <p class="note note--danger" role="status">تعذّر تحميل المواد. <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button></p>
    } @else if (data(); as m) {
      <ams-card heading="المواد المطلوبة">
        @if (m.hasDraftLines) {
          <p class="muted">البنود غير المعتمدة محسوبة من نسخة الوصفة الحالية لكل وجبة.</p>
        }
        @if (m.lines?.length) {
          <ams-segmented label="عرض المواد" [options]="views" [(value)]="view" />
        }
        @if (view() === 'meal' && m.lines?.length) {
          @for (l of m.lines; track l.lineId) {
            <section class="meal" [attr.data-testid]="'materials-line-' + l.lineId">
              <h3>{{ l.displayNameAr ?? l.mealNameAr ?? '—' }} <span class="muted sub">{{ number(l.plannedServings) }} حصة</span></h3>
              <div class="scroll">
                <table class="mini">
                  <thead>
                    <tr><th>الصنف</th><th class="n">المطلوب</th><th class="n">في المخزن له</th><th class="n">في الطريق</th><th class="n">للشراء</th></tr>
                  </thead>
                  <tbody>
                    @for (i of l.items; track i.itemId) {
                      <tr>
                        <td>{{ i.itemNameAr ?? '—' }}</td>
                        <td class="n" dir="ltr">{{ number(i.needed) }}</td>
                        <td class="n" dir="ltr">{{ number(i.available) }}</td>
                        <td class="n" dir="ltr">{{ number(i.onOrder) }}</td>
                        <td class="n" dir="ltr" [class.buy]="i.toBuy > 0">{{ number(i.toBuy) }}</td>
                      </tr>
                    } @empty {
                      <tr><td colspan="5" class="muted">لا مواد لهذا البند.</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            </section>
          }
        } @else {
        <div class="scroll">
          <table class="mini" data-testid="request-materials-table">
            <thead>
              <tr>
                <th>الصنف</th>
                <th class="n">المطلوب</th>
                <th class="n">من مخزن المطبخ</th>
                <th class="n">للشراء</th>
                @if (showMoney()) {
                  <th class="n">سعر الوحدة</th>
                  <th>مصدر السعر</th>
                  <th class="n">القيمة</th>
                }
                @if (canPrice()) {
                  <th><span class="sr-only">إجراء</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (i of m.items; track i.itemId) {
                <tr>
                  <td>{{ i.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(i.needed) }}</td>
                  <td class="n" dir="ltr">{{ number(i.fromStore) }}</td>
                  <td class="n" dir="ltr" [class.buy]="i.toBuy > 0">{{ number(i.toBuy) }}</td>
                  @if (showMoney()) {
                    <td class="n">{{ i.unitPrice === null ? '—' : money(i.unitPrice) }}</td>
                    <td>{{ source(i.priceSource) }}</td>
                    <td class="n">{{ i.value === null ? '—' : money(i.value) }}</td>
                  }
                  @if (canPrice()) {
                    <td>
                      <button type="button" class="linklike" [attr.data-testid]="'price-' + i.itemId" (click)="startPrice(i)">سعر الطلب</button>
                    </td>
                  }
                </tr>
              } @empty {
                <tr><td [attr.colspan]="cols()" class="muted">لا مواد - أضف بندًا أولًا.</td></tr>
              }
            </tbody>
            @if (showMoney() && m.items.length) {
              <tfoot>
                <tr>
                  <th colspan="4">الإجمالي (منه للشراء {{ m.toBuyValue === null ? '—' : money(m.toBuyValue) }})</th>
                  <th colspan="2"></th>
                  <th class="n">{{ m.totalValue === null ? '—' : money(m.totalValue) }}</th>
                  @if (canPrice()) {
                    <th></th>
                  }
                </tr>
              </tfoot>
            }
          </table>
        </div>
        }
      </ams-card>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }

    <ams-dialog [(open)]="priceOpen" title="سعر الطلب" [subtitle]="priceItem()?.itemNameAr ?? null" size="sm" saveLabel="حفظ" [busy]="busy()" (saved)="savePrice()">
      <div class="rows">
        <p class="muted">يغيّر تكلفة هذا الطلب فقط - لا يغيّر سعر مخزن المطبخ ولا أمر الشراء.</p>
        <ams-field kind="number" label="السعر للوحدة" [minValue]="0" [value]="price()" (valueChange)="price.set($any($event))" />
        <ams-field kind="textarea" label="ملاحظة (اختياري)" [value]="note()" (valueChange)="note.set($any($event) ?? '')" />
        @if (priceItem()?.priceSource === 'Override') {
          <ams-button variant="secondary" data-testid="price-remove" [disabled]="busy()" (click)="removePrice()">الرجوع إلى متوسط مخزن المطبخ</ams-button>
        }
      </div>
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../../lines/kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .buy { color: var(--warning); font-weight: 600; }
    ams-segmented { display: block; margin-block-end: var(--s3); }
    .meal + .meal { margin-block-start: var(--s4); }
    .meal h3 { font-size: var(--fs-md, 1rem); margin: 0 0 var(--s2); }
    .sub { font-weight: 400; font-size: var(--fs-sm); }
  `,
})
export class RequestMaterialsTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly number = number;
  protected readonly money = money;

  readonly requestId = input.required<string>();
  /** The request is still open (not completed or cancelled) - its own prices can change. */
  readonly open = input(true);
  /** A price changed - the page reloads what depends on it. */
  readonly changed = output<void>();

  protected readonly views: readonly SegmentOption[] = [
    { value: 'total', label: 'الإجمالي' },
    { value: 'meal', label: 'لكل وجبة' },
  ];
  protected readonly view = signal('total');
  private readonly tick = signal(0);
  protected readonly res = safeRxResource({
    params: () => ({ id: this.requestId(), t: this.tick() }),
    stream: ({ params }) => this.api.requestMaterialPlan(params.id),
  });
  protected readonly data = computed<RequestMaterials | null>(() => (this.res.hasValue() ? (this.res.value() ?? null) : null));
  protected readonly showMoney = computed(() => this.permissions.has(KitchenPermissions.Costing.View));
  protected readonly canPrice = computed(() => this.open() && this.permissions.has(KitchenPermissions.Costing.Manage));
  protected readonly cols = computed(() => 4 + (this.showMoney() ? 3 : 0) + (this.canPrice() ? 1 : 0));

  reload(): void {
    this.tick.update((t) => t + 1);
  }
  protected source(s: string): string {
    return enumLabel('kitchenPriceSource', s);
  }

  protected readonly priceOpen = signal(false);
  protected readonly priceItem = signal<RequestMaterialItem | null>(null);
  protected readonly price = signal<number | null>(null);
  protected readonly note = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected startPrice(i: RequestMaterialItem): void {
    this.priceItem.set(i);
    this.price.set(i.unitPrice);
    this.note.set('');
    this.error.set(null);
    this.priceOpen.set(true);
  }

  protected async savePrice(): Promise<void> {
    const i = this.priceItem();
    const p = this.price();
    if (!i) return;
    if (p === null || !(p > 0) || p > 10_000_000) return this.error.set('أدخل سعرًا أكبر من صفر.');
    await this.call(() => firstValueFrom(this.api.setRequestPrice(this.requestId(), i.itemId, { price: Math.round(p * 1e6) / 1e6, note: this.note().trim() || null })), 'حُفظ سعر الطلب.');
  }

  protected async removePrice(): Promise<void> {
    const i = this.priceItem();
    if (!i) return;
    await this.call(() => firstValueFrom(this.api.removeRequestPrice(this.requestId(), i.itemId)), 'أُزيل سعر الطلب.');
  }

  private async call(fn: () => Promise<unknown>, ok: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      this.toast.show(ok, 'success');
      this.priceOpen.set(false);
      this.reload();
      this.changed.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
