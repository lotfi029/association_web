import { Component, computed, inject } from '@angular/core';
import { money, number } from '@core/format/format';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineOtherCost } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { isMoney } from '@util/money';
import { safeRxResource } from '@util/safe-resource';
import { LineStore } from './line-store';
import { NEW_ROW, RowEdits, lineRead } from './row-edits';

interface CostDraft {
  readonly nameAr: string;
  readonly unitAmount: number | null;
  readonly quantity: number | null;
  readonly note: string;
  /** Why it is removed. */
  readonly reason: string;
}
const NEW: CostDraft = { nameAr: '', unitAmount: null, quantity: 1, note: '', reason: '' };

/** What a cost allows, by where its expense in «الحسابات» stands (`LineOtherCostHandlers.cs`, `OtherCostRules.StateOf`). */
interface Payment {
  readonly variant: PillVariant;
  readonly edit: boolean;
  readonly remove: boolean;
  readonly says: string | null;
}
const LOCKED = { edit: false, remove: false } as const;
/** The expense is no longer there: a save sends a new one. */
const GONE = { edit: true, remove: true, says: 'مستند صرفها في «الحسابات» لم يعد قائمًا. الحفظ يرسل مستند صرف جديدًا.' } as const;
const PAYMENT: Readonly<Record<string, Payment>> = {
  Recording: { variant: 'neutral', ...LOCKED, says: 'يُسجَّل مستند صرفها في «الحسابات» الآن، وتُعدَّل بعد لحظات.' },
  Draft: { variant: 'info', edit: true, remove: true, says: null },
  PendingApproval: { variant: 'warning', edit: false, remove: true, says: 'مستند صرفها بانتظار الترحيل في «الحسابات»، فلا تُعدَّل، ويمكن إزالتها.' },
  Approved: { variant: 'success', ...LOCKED, says: 'رُحّل مستند صرفها في «الحسابات»، فلا تُعدَّل ولا تُزال.' },
  Rejected: { variant: 'danger', ...GONE },
  Cancelled: { variant: 'archived', ...GONE },
  Reversed: { variant: 'danger', ...GONE },
};
/** Removing the cost cancels an expense that still waits. */
const EXPENSE_FOLLOWS = ['Draft', 'PendingApproval'];

/** What is wrong with a cost, or null; the largest amounts are the server's to refuse. */
function costError(c: CostDraft): string | null {
  const name = c.nameAr.trim();
  if (!name) return 'أدخل البيان.';
  if (name.length > 120) return 'البيان أطول من 120 حرفًا.';
  if (!isMoney(c.unitAmount, false)) return 'أدخل مبلغًا أكبر من صفر (منزلتان عشريتان على الأكثر).';
  if (c.quantity === null || Math.round(c.quantity * 1000) <= 0) return 'أدخل عددًا أكبر من صفر.';
  return null;
}
const bodyOf = (c: CostDraft) => ({ nameAr: c.nameAr.trim(), unitAmount: c.unitAmount!, quantity: Math.round(c.quantity! * 1000) / 1000, note: c.note.trim() || null });

/**
 * «تكاليف أخرى» of a line (labour, gas, …), in rows: a name, an amount and a count. Each is a draft expense on the line's fund
 * in «الحسابات», and what a row allows follows that expense. `Kitchen.Costing.Manage` adds, changes and removes.
 */
@Component({
  selector: 'app-kitchen-line-other-cost-rows',
  imports: [AmsButton, AmsCard, AmsField, AmsLoadError, AmsLoading, AmsPill],
  template: `
    <ams-card heading="تكاليف أخرى">
      <p class="muted">عمالة وغاز وغيرها. تُضاف إلى تكلفة الوجبة، ويُسجَّل لكل منها مستند صرف على صندوق البند في «الحسابات».</p>
      @if (costs.hasValue()) {
        @for (r of rows(); track r.c.id) {
          <div class="row" role="group" [attr.aria-label]="r.c.nameAr" [attr.data-testid]="'other-cost-row-' + r.c.id">
            <div class="row__text">
              <strong>{{ r.c.nameAr }}</strong>
              <span>{{ money(r.c.total) }}@if (!r.editable) { <span class="muted">({{ money(r.c.unitAmount) }} × {{ number(r.c.quantity) }})</span> }</span>
              @if (r.c.note) {
                <span class="muted">{{ r.c.note }}</span>
              }
            </div>
            <div>
              <ams-pill [variant]="r.payment.variant">{{ enumLabel('kitchenOtherCostPayment', r.c.paymentStatus) }}</ams-pill>
              @if (r.c.expenseNumber) {
                <span class="muted" dir="ltr">{{ r.c.expenseNumber }}</span>
              }
            </div>
            @if (r.c.paymentNeedsReview) {
              <p class="row__says muted">تحتاج مراجعة في «الحسابات».</p>
            }
            @if (edits.removing() === r.c.id) {
              <p class="row__says">{{ removal(r.c) }}</p>
              <ams-field class="row__details" label="السبب (اختياري)" [value]="r.typed.reason" (valueChange)="edits.patch(r.c.id, { reason: $event })" />
              <div class="row__end">
                <ams-button variant="danger" [disabled]="edits.busy()" (click)="remove(r.c, r.typed.reason)">تأكيد الإزالة</ams-button>
                <ams-button variant="ghost" [disabled]="edits.busy()" (click)="edits.forget(r.c.id)">تراجع</ams-button>
              </div>
            } @else {
              @if (r.says) {
                <p class="row__says muted">{{ r.says }}</p>
              }
              @if (r.editable) {
                <ams-field class="row__qty" kind="number" label="المبلغ" [step]="0.01" [minValue]="0" [value]="r.typed.unitAmount" (valueChange)="edits.patch(r.c.id, { unitAmount: $event })" />
                <ams-field class="row__qty" kind="number" label="العدد" [step]="0.001" [minValue]="0" [value]="r.typed.quantity" (valueChange)="edits.patch(r.c.id, { quantity: $event })" />
                @if (edits.opened() === r.c.id) {
                  <div class="row__details fields">
                    <ams-field label="البيان" [value]="r.typed.nameAr" (valueChange)="edits.patch(r.c.id, { nameAr: $event })" />
                    <ams-field label="ملاحظة" [value]="r.typed.note" (valueChange)="edits.patch(r.c.id, { note: $event })" />
                  </div>
                }
              }
              @if (canManage()) {
                <div class="row__end no-print">
                  @if (r.changed) {
                    <ams-button variant="primary" size="sm" [disabled]="edits.busy()" (click)="save(r.c, r.typed)">حفظ</ams-button>
                    <ams-button variant="ghost" size="sm" [disabled]="edits.busy()" (click)="edits.forget(r.c.id)">تراجع</ams-button>
                  }
                  @if (r.editable) {
                    <ams-button variant="ghost" size="sm" [expanded]="edits.opened() === r.c.id" (click)="edits.toggle(r.c.id)">البيان والملاحظة</ams-button>
                    @if (r.gone && !r.changed) {
                      <ams-button variant="ghost" size="sm" [disabled]="edits.busy()" (click)="save(r.c, r.typed)">إرسال من جديد</ams-button>
                    }
                  }
                  @if (r.payment.remove) {
                    <ams-button variant="ghost" size="sm" [disabled]="edits.busy()" (click)="edits.askRemove(r.c.id)">إزالة</ams-button>
                  }
                  @if (r.c.paymentStatus === 'Recording') {
                    <ams-button variant="ghost" size="sm" [disabled]="costs.isLoading()" (click)="store.reload()">تحديث</ams-button>
                  }
                </div>
              }
            }
            @if (edits.why(r.c.id); as why) {
              <p class="refusal" role="alert">{{ why }}</p>
            }
          </div>
        } @empty {
          <p class="muted">لا تكاليف أخرى بعد.</p>
        }
      } @else if (costs.error()) {
        <ams-load-error [compact]="true" message="تعذّر تحميل التكاليف الأخرى." (retried)="costs.reload()" />
      } @else {
        <ams-loading [compact]="true" />
      }

      @if (canAdd()) {
        <div class="row no-print" role="group" aria-label="تكلفة أخرى جديدة" data-testid="other-cost-add">
          <ams-field class="row__who" label="البيان" placeholder="مثال: عمالة طبخ" [value]="adding().nameAr" (valueChange)="edits.patch(NEW_ROW, { nameAr: $event })" />
          <ams-field class="row__qty" kind="number" label="المبلغ" [step]="0.01" [minValue]="0" [value]="adding().unitAmount" (valueChange)="edits.patch(NEW_ROW, { unitAmount: $event })" />
          <ams-field class="row__qty" kind="number" label="العدد" [step]="0.001" [minValue]="0" [value]="adding().quantity" (valueChange)="edits.patch(NEW_ROW, { quantity: $event })" />
          <ams-button [disabled]="edits.busy()" (click)="add()">إضافة</ams-button>
          @if (edits.opened() === NEW_ROW) {
            <ams-field class="row__details" label="ملاحظة" [value]="adding().note" (valueChange)="edits.patch(NEW_ROW, { note: $event })" />
          }
          <div class="row__end">
            @for (name of usedNames(); track name) {
              <ams-button size="sm" (click)="edits.patch(NEW_ROW, { nameAr: name })">{{ name }}</ams-button>
            }
            <ams-button variant="ghost" size="sm" [expanded]="edits.opened() === NEW_ROW" (click)="edits.toggle(NEW_ROW)">إضافة ملاحظة</ams-button>
            @if (newTotal() !== null) {
              <span>الإجمالي: <strong>{{ money(newTotal()) }}</strong></span>
            }
          </div>
          @if (edits.why(NEW_ROW); as why) {
            <p class="refusal" role="alert">{{ why }}</p>
          }
        </div>
      } @else if (canManage() && !store.line()?.fundId && store.status() !== 'Cancelled') {
        <p class="note no-print" data-testid="other-cost-no-fund">اختر صندوق البند أولًا من «تعديل البيانات»: يُسجَّل عليه مستند صرف لكل تكلفة.</p>
      }
    </ams-card>
  `,
  styleUrl: './line-rows.scss',
})
export class LineOtherCostRows {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);
  protected readonly NEW_ROW = NEW_ROW;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;

  protected readonly costs = lineRead((id) => this.api.lineOtherCosts(id), () => true);
  protected readonly edits = new RowEdits<CostDraft>({ once: 'other-cost', rows: () => this.costs.value() });

  protected readonly canManage = computed(() => this.store.has(KitchenPermissions.Costing.Manage));
  /** A cancelled line takes no cost and no change; a cost is paid from the line's fund. */
  private readonly takesCosts = computed(() => this.canManage() && this.store.status() !== 'Cancelled');
  protected readonly canAdd = computed(() => this.takesCosts() && !!this.store.line()?.fundId);

  protected readonly rows = computed(() =>
    (this.costs.value() ?? []).map((c) => {
      const payment = PAYMENT[c.paymentStatus] ?? PAYMENT['Cancelled'];
      const gone = payment.says === GONE.says;
      const editable = payment.edit && (gone ? this.canAdd() : this.takesCosts());
      const stored: CostDraft = { ...NEW, nameAr: c.nameAr, unitAmount: c.unitAmount, quantity: c.quantity, note: c.note ?? '' };
      const typed: CostDraft = { ...stored, ...this.edits.draft(c.id) };
      const changed = editable && (['nameAr', 'unitAmount', 'quantity', 'note'] as const).some((k) => typed[k] !== stored[k]);
      return { c, payment, gone, editable, typed, changed, says: this.canManage() && (editable || !gone) ? payment.says : null };
    }),
  );

  // ─── a stored cost ──────────────────────────────────────────────────────────────────────────
  protected async save(c: LineOtherCost, typed: CostDraft): Promise<void> {
    const wrong = costError(typed);
    if (wrong) return this.edits.refuse(c.id, wrong);
    const follows = c.paymentStatus === 'Draft' ? 'حُفظت التكلفة، ويتبعها مستند صرفها في «الحسابات».' : 'حُفظت التكلفة، وأُرسل لها مستند صرف جديد إلى «الحسابات».';
    await this.edits.send(c.id, this.api.updateLineOtherCost(this.store.id()!, c.id, bodyOf(typed)), follows);
  }
  protected removal(c: LineOtherCost): string {
    return EXPENSE_FOLLOWS.includes(c.paymentStatus)
      ? 'تُزال التكلفة من البند، ويُلغى معها مستند صرفها في «الحسابات».'
      : 'تُزال التكلفة من البند. مستند صرفها في «الحسابات» لم يعد قائمًا، فلا يتغيّر فيها شيء.';
  }
  protected async remove(c: LineOtherCost, reason: string): Promise<void> {
    const done = EXPENSE_FOLLOWS.includes(c.paymentStatus) ? 'أُزيلت التكلفة، ويُلغى مستند صرفها في «الحسابات».' : 'أُزيلت التكلفة.';
    await this.edits.send(c.id, this.api.removeLineOtherCost(this.store.id()!, c.id, reason.trim() || null), done);
  }

  // ─── a new one ──────────────────────────────────────────────────────────────────────────────
  protected readonly adding = computed<CostDraft>(() => ({ ...NEW, ...this.edits.draft(NEW_ROW) }));
  protected readonly newTotal = computed(() => {
    const { unitAmount, quantity } = this.adding();
    return unitAmount === null || quantity === null ? null : Math.round(unitAmount * quantity * 100) / 100;
  });
  protected async add(): Promise<void> {
    const wrong = costError(this.adding());
    if (wrong) return this.edits.refuse(NEW_ROW, wrong);
    const [lineId, body] = [this.store.id()!, bodyOf(this.adding())];
    const { nameAr, unitAmount, quantity } = body;
    await this.edits.add((key) => this.api.addLineOtherCost(lineId, body, key), { nameAr, unitAmount, quantity }, 'أُضيفت التكلفة، وسُجّل لها مستند صرف مسودة في «الحسابات».', 'المبلغ أُضيف إلى البند');
  }

  private readonly names = safeRxResource({
    params: () => (this.canAdd() && this.store.tab() === 'cost') || undefined,
    stream: () => this.api.otherCostNames(),
  });
  /** The names used before that go on from what is typed. */
  protected readonly usedNames = computed(() => {
    const typed = this.adding().nameAr.trim();
    return (this.names.value() ?? []).filter((n) => n !== typed && n.includes(typed)).slice(0, 6);
  });
}
