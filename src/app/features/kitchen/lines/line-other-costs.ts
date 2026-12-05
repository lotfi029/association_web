import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineOtherCost } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { enumLabel } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/** The payment pill of a cost - its Kitchen-fund expense's status. */
const PAYMENT_VARIANT: Readonly<Record<string, PillVariant>> = {
  Recording: 'neutral',
  Draft: 'info',
  PendingApproval: 'warning',
  Approved: 'success',
  Rejected: 'danger',
  Cancelled: 'archived',
  Reversed: 'danger',
};

/**
 * «تكاليف أخرى» of one production line - labour, gas, … - each a name, a unit amount × a quantity. Each one is a Draft
 * expense on the line's fund that Finance pays; the pill shows where that payment is. A `Kitchen.Costing.Manage` holder
 * adds, edits (while the expense is a Draft, or after it was rejected) and removes them in a floating window. Money is null
 * without `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-line-other-costs',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField, AmsPill, AmsQuickCreate],
  template: `
    <ams-card heading="تكاليف أخرى">
      <div class="head no-print">
        <p class="muted">عمالة وغاز وغيرها - تُضاف إلى تكلفة الوجبة وتُصرف من صندوق البند بعد اعتماد المالية.</p>
        @if (canManage()) {
          <ams-button data-testid="other-cost-add" (click)="startAdd()">+ تكلفة أخرى</ams-button>
        }
      </div>
      @if (res.error()) {
        <p class="note note--danger" role="status">تعذّر تحميل التكاليف الأخرى. <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button></p>
      } @else if (res.hasValue()) {
        <div class="scroll">
          <table class="mini" data-testid="other-costs-table">
            <thead>
              <tr>
                <th>التكلفة</th>
                @if (showMoney()) {
                  <th class="n">المبلغ للوحدة</th>
                }
                <th class="n">الكمية</th>
                @if (showMoney()) {
                  <th class="n">الإجمالي</th>
                }
                <th>الدفع</th>
                @if (canManage()) {
                  <th><span class="sr-only">إجراء</span></th>
                }
              </tr>
            </thead>
            <tbody>
              @for (c of costs(); track c.id) {
                <tr>
                  <td>
                    {{ c.nameAr }}
                    @if (c.note) {
                      <div class="muted small">{{ c.note }}</div>
                    }
                  </td>
                  @if (showMoney()) {
                    <td class="n">{{ c.unitAmount === null ? '—' : money(c.unitAmount) }}</td>
                  }
                  <td class="n" dir="ltr">{{ number(c.quantity) }}</td>
                  @if (showMoney()) {
                    <td class="n">{{ c.total === null ? '—' : money(c.total) }}</td>
                  }
                  <td>
                    <ams-pill [variant]="variant(c.paymentStatus)">{{ payment(c.paymentStatus) }}</ams-pill>
                    @if (c.expenseNumber) {
                      <span class="muted small" dir="ltr">{{ c.expenseNumber }}</span>
                    }
                    @if (c.paymentNeedsReview) {
                      <div class="muted small">تحتاج مراجعة من المالية</div>
                    }
                  </td>
                  @if (canManage()) {
                    <td class="actions">
                      @if (editable(c)) {
                        <button type="button" class="linklike" [attr.data-testid]="'other-cost-edit-' + c.id" (click)="startEdit(c)">تعديل</button>
                      }
                      @if (removable(c)) {
                        <button type="button" class="linklike" [attr.data-testid]="'other-cost-remove-' + c.id" (click)="startRemove(c)">إزالة</button>
                      }
                    </td>
                  }
                </tr>
              } @empty {
                <tr><td [attr.colspan]="cols()" class="muted">لا تكاليف أخرى بعد.</td></tr>
              }
            </tbody>
            @if (showMoney() && costs().length) {
              <tfoot>
                <tr>
                  <th colspan="3">الإجمالي</th>
                  <th class="n">{{ money(total()) }}</th>
                  <th [attr.colspan]="canManage() ? 2 : 1"></th>
                </tr>
              </tfoot>
            }
          </table>
        </div>
      } @else {
        <div class="loading">جارٍ التحميل…</div>
      }
    </ams-card>

    <ams-quick-create
      [(open)]="formOpen"
      [title]="editing() ? 'تعديل تكلفة أخرى' : 'تكلفة أخرى'"
      subtitle="تُسجَّل مصروفًا مسودة على صندوق البند"
      [showMore]="false"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="other-cost-form"
      (saved)="save()"
    >
      <div class="rows">
        <ams-field label="اسم التكلفة" placeholder="مثال: عمالة طبخ" [value]="name()" (valueChange)="name.set($any($event) ?? ''); dirty.set(true)" />
        @if (suggestions().length) {
          <div class="chips" role="group" aria-label="أسماء مستخدمة من قبل">
            @for (s of suggestions(); track s) {
              <button type="button" class="chip" (click)="name.set(s); dirty.set(true)">{{ s }}</button>
            }
          </div>
        }
        <div class="two">
          <ams-field kind="number" label="المبلغ للوحدة" [minValue]="0" [step]="0.01" [value]="unitAmount()" (valueChange)="unitAmount.set($any($event)); dirty.set(true)" />
          <ams-field kind="number" label="الكمية" [minValue]="0" [step]="0.001" [value]="quantity()" (valueChange)="quantity.set($any($event)); dirty.set(true)" />
        </div>
        <p class="total" data-testid="other-cost-live-total">الإجمالي: <strong>{{ liveTotal() === null ? '—' : money(liveTotal()!) }}</strong></p>
        <ams-field kind="textarea" label="ملاحظة (اختياري)" [value]="note()" (valueChange)="note.set($any($event) ?? ''); dirty.set(true)" />
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-quick-create>

    <ams-dialog [(open)]="removeOpen" title="إزالة تكلفة أخرى" [subtitle]="removing()?.nameAr ?? null" size="sm" saveLabel="إزالة" [busy]="busy()" (saved)="remove()">
      <div class="rows">
        <p class="muted">يُلغى مصروفها إن لم يُعتمد بعد.</p>
        <ams-field kind="textarea" label="السبب (اختياري)" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .head { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); flex-wrap: wrap; margin-bottom: var(--s2); }
    .head p { margin: 0; }
    .small { font-size: 0.85em; }
    .actions { white-space: nowrap; display: flex; gap: var(--s2); }
    .two { display: grid; grid-template-columns: 1fr 1fr; gap: var(--s3); }
    .chips { display: flex; flex-wrap: wrap; gap: var(--s1); margin-top: calc(-1 * var(--s2)); }
    .chip { border: 1px solid var(--border); border-radius: 999px; background: var(--surface); padding: 2px var(--s2); cursor: pointer; font: inherit; font-size: 0.85em; }
    .chip:hover, .chip:focus-visible { border-color: var(--accent); }
    .total { margin: 0; }
    @media (max-width: 760px) { .two { grid-template-columns: 1fr; } }
  `,
})
export class LineOtherCosts {
  private readonly api = inject(KitchenProductionApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly number = number;

  readonly lineId = input.required<string>();
  /** A cancelled line takes no cost. */
  readonly cancelled = input(false);
  readonly version = input(0);
  /** A cost changed - the page reloads the line's cost. */
  readonly changed = output<void>();

  private readonly tick = signal(0);
  protected readonly res = safeRxResource({
    params: () => ({ line: this.lineId(), v: this.version(), t: this.tick() }),
    stream: ({ params }) => this.api.lineOtherCosts(params.line),
  });
  protected readonly costs = computed<readonly LineOtherCost[]>(() => (this.res.hasValue() ? (this.res.value() ?? []) : []));
  protected readonly total = computed(() => Math.round(this.costs().reduce((s, c) => s + (c.total ?? 0), 0) * 100) / 100);

  protected readonly showMoney = computed(() => this.permissions.has(KitchenPermissions.Costing.View));
  protected readonly canManage = computed(() => !this.cancelled() && this.permissions.has(KitchenPermissions.Costing.Manage));
  protected readonly cols = computed(() => 3 + (this.showMoney() ? 2 : 0) + (this.canManage() ? 1 : 0));

  private readonly namesRes = safeRxResource({
    params: () => (this.formOpen() ? { open: true } : undefined),
    stream: () => this.api.otherCostNames(),
  });
  protected readonly suggestions = computed(() => {
    const all = this.namesRes.hasValue() ? (this.namesRes.value() ?? []) : [];
    const typed = this.name().trim();
    return all.filter((n) => n !== typed && (!typed || n.includes(typed))).slice(0, 6);
  });
  reload(): void {
    this.tick.update((t) => t + 1);
  }
  protected payment(s: string): string {
    return enumLabel('kitchenOtherCostPayment', s);
  }
  protected variant(s: string): PillVariant {
    return PAYMENT_VARIANT[s] ?? 'neutral';
  }
  /** The API's own rule: an edit while the expense is a Draft, or once it was rejected, cancelled or reversed. */
  protected editable(c: LineOtherCost): boolean {
    return ['Draft', 'Rejected', 'Cancelled', 'Reversed'].includes(c.paymentStatus);
  }
  protected removable(c: LineOtherCost): boolean {
    return c.paymentStatus !== 'Approved' && c.paymentStatus !== 'Recording';
  }

  // ─── the form ────────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<LineOtherCost | null>(null);
  protected readonly name = signal('');
  protected readonly unitAmount = signal<number | null>(null);
  protected readonly quantity = signal<number | null>(1);
  protected readonly note = signal('');
  protected readonly dirty = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly liveTotal = computed(() => {
    const a = this.unitAmount();
    const q = this.quantity();
    return a === null || q === null ? null : Math.round(a * q * 100) / 100;
  });

  protected startAdd(): void {
    this.editing.set(null);
    this.fill('', null, 1, '');
  }
  protected startEdit(c: LineOtherCost): void {
    this.editing.set(c);
    this.fill(c.nameAr, c.unitAmount, c.quantity, c.note ?? '');
  }
  private fill(name: string, amount: number | null, qty: number | null, note: string): void {
    this.name.set(name);
    this.unitAmount.set(amount);
    this.quantity.set(qty);
    this.note.set(note);
    this.dirty.set(false);
    this.error.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const name = this.name().trim();
    const amount = this.unitAmount();
    const qty = this.quantity();
    if (!name) return this.error.set('أدخل اسم التكلفة.');
    if (name.length > 120) return this.error.set('اسم التكلفة أطول من 120 حرفًا.');
    if (amount === null || !(amount > 0) || !isMoney(amount)) return this.error.set('أدخل مبلغًا أكبر من صفر (منزلتان عشريتان على الأكثر).');
    if (qty === null || !(qty > 0)) return this.error.set('أدخل كمية أكبر من صفر.');
    const line = this.lineId();
    const body = { nameAr: name, unitAmount: amount, quantity: Math.round(qty * 1000) / 1000, note: this.note().trim() || null };
    const c = this.editing();
    await this.call(
      async () => {
        if (c) await firstValueFrom(this.api.updateLineOtherCost(line, c.id, body));
        else await firstValueFrom(this.api.addLineOtherCost(line, body));
      },
      c ? 'حُفظت التكلفة.' : 'أُضيفت التكلفة وسُجّل مصروفها مسودة.',
      () => this.formOpen.set(false),
    );
  }

  // ─── remove ──────────────────────────────────────────────────────────────────────────────────
  protected readonly removeOpen = signal(false);
  protected readonly removing = signal<LineOtherCost | null>(null);
  protected readonly reason = signal('');

  protected startRemove(c: LineOtherCost): void {
    this.removing.set(c);
    this.reason.set('');
    this.error.set(null);
    this.removeOpen.set(true);
  }
  protected async remove(): Promise<void> {
    const c = this.removing();
    if (!c) return;
    await this.call(
      () => firstValueFrom(this.api.removeLineOtherCost(this.lineId(), c.id, this.reason().trim() || null)),
      'أُزيلت التكلفة.',
      () => this.removeOpen.set(false),
    );
  }

  private async call(fn: () => Promise<unknown>, ok: string, close: () => void): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await fn();
      this.toast.show(ok, 'success');
      close();
      this.reload();
      this.changed.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
