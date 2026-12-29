import { Component, computed, input, output } from '@angular/core';
import { money } from '@core/format/format';
import type { ExpenseLineNeed, MoneyLine } from '@data/beneficiaries/models/case-data.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { needStatusVariant } from '../needs/need-rules';

/**
 * NWF (05, D26-D28): the expense line's side window (`?expense=<lineId>`). Type, person, amount, note, whether it counts,
 * its needs (a row opens that need's window), and «تحويل إلى احتياج», «تعليم كمكتمل» / «إعادة فتح», «تعديل» - each only
 * with `Inventory.Beneficiaries.Update` on an editable family. A line the caller can't fully read (a pre-NWF medical link
 * without Health) shows its type and amount only.
 */
@Component({
  selector: 'app-expense-window',
  imports: [AmsButton, AmsDate, AmsDrawer, AmsOpener, AmsPill],
  template: `
    <ams-drawer sizeKey="expense" [open]="open()" [title]="line()?.typeAr ?? 'مصروف'" [chips]="chips()" [meta]="meta()" [pageLink]="null" (closed)="closed.emit()">
      <div class="exp-win" data-testid="expense-window">
        @if (line(); as l) {
          <dl class="deflist">
            <dt>لمن</dt>
            <dd>{{ l.beneficiaryNameAr ?? 'الأسرة كلها' }}</dd>
            <dt>المبلغ الشهري</dt>
            <dd class="num">{{ fmt(l.amount) }}</dd>
            <dt>ملاحظة</dt>
            <dd>{{ l.isRestricted ? '—' : (l.note || '—') }}</dd>
            <dt>يُحتسب في المصروفات</dt>
            <dd data-testid="expense-counts">
              @if (l.status === 'Completed') {
                لا يُحتسب (مكتمل@if (l.statusDate) { منذ <ams-date [value]="l.statusDate" /> })
              } @else {
                نعم
              }
            </dd>
          </dl>
          <section aria-label="الاحتياجات من هذا المصروف">
            <h3 class="exp-h">الاحتياجات ({{ l.needs?.length ?? 0 }})</h3>
            @for (n of l.needs ?? []; track n.id) {
              <div class="exp-need">
                <ams-opener [ltr]="true" (click)="needOpened.emit(n.id)" [testId]="'expense-need-' + n.number">{{ n.number }}</ams-opener>
                <span>{{ kindLabel(n) }}</span>
                <ams-pill [variant]="statusVariant(n)">{{ statusLabel(n) }}</ams-pill>
                @if (n.kind === 'Finance') {
                  <span class="num">{{ fmt(n.amount) }}</span>
                }
              </div>
            } @empty {
              <p class="muted">لم يُحوَّل إلى احتياج بعد.</p>
            }
          </section>
        } @else {
          <p class="muted" role="alert">هذا المصروف غير موجود.</p>
        }
      </div>
      <div amsDrawerFoot class="exp-foot">
        @if (line(); as l) {
          @if (canEdit() && !l.isRestricted) {
            @if (l.status !== 'Completed') {
              <ams-button variant="primary" (click)="convert.emit(l)" data-testid="expense-convert">تحويل إلى احتياج</ams-button>
              <ams-button variant="secondary" [disabled]="busy()" (click)="complete.emit(l)" data-testid="expense-complete">تعليم كمكتمل</ams-button>
            } @else {
              <ams-button variant="secondary" [disabled]="busy()" (click)="reopen.emit(l)" data-testid="expense-reopen">إعادة فتح</ams-button>
            }
            <ams-button variant="secondary" (click)="edit.emit()" data-testid="expense-edit">تعديل</ams-button>
          }
        }
        <span class="exp-close"><ams-button variant="secondary" (click)="closed.emit()">إغلاق</ams-button></span>
      </div>
    </ams-drawer>
  `,
  styles: `
    .exp-win {
      display: grid;
      gap: var(--s4);
    }
    .deflist {
      display: grid;
      grid-template-columns: max-content 1fr;
      gap: var(--s2) var(--s4);
      margin: 0;
    }
    .deflist dt {
      color: var(--text-3);
    }
    .deflist dd {
      margin: 0;
      min-width: 0;
    }
    .exp-h {
      margin: 0 0 var(--s2);
      font-size: var(--fs-label);
      color: var(--text-2);
    }
    .exp-need {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--s2) var(--s3);
      padding: var(--s2) 0;
      border-bottom: 1px solid var(--border);
    }
    .exp-foot {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
      width: 100%;
    }
    .exp-close {
      margin-inline-start: auto;
    }
    .num {
      font-family: var(--font-num);
      direction: ltr;
      unicode-bidi: isolate;
    }
  `,
})
export class ExpenseWindow {
  readonly open = input(false);
  readonly line = input<MoneyLine | null>(null);
  readonly canEdit = input(false);
  readonly busy = input(false);
  readonly closed = output<void>();
  readonly convert = output<MoneyLine>();
  readonly complete = output<MoneyLine>();
  readonly reopen = output<MoneyLine>();
  readonly edit = output<void>();
  readonly needOpened = output<string>();

  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const l = this.line();
    if (!l) return [];
    return [{ label: enumLabel('expenseStatus', l.status ?? 'Open'), tone: l.status === 'Completed' ? 'archived' : 'info' }];
  });
  protected readonly meta = computed(() => {
    const l = this.line();
    return l ? `مصروف شهري · ${l.beneficiaryNameAr ?? 'الأسرة كلها'}` : null;
  });

  protected fmt(v: number | null | undefined): string {
    return money(v ?? null);
  }
  protected kindLabel(n: ExpenseLineNeed): string {
    return enumLabel('needKind', n.kind);
  }
  protected statusLabel(n: ExpenseLineNeed): string {
    return enumLabel('needStatus', n.status);
  }
  protected statusVariant(n: ExpenseLineNeed) {
    return needStatusVariant(n.status);
  }
}
