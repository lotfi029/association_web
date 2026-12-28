import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { LoanSetupApiService } from '@data/finance/loan-setup-api.service';
import type { LoanProductItem } from '@data/finance/models/loan-setup.model';
import { problemCode } from '../../shared/finance-errors';
import { productTerms } from '@util/loan-terms';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { loanErrorMessage } from '../shared/loan-errors';

/** What the drawer edits: a new type, an existing one, or a copy of a locked one («نسخ كنوع جديد»). */
export type ProductDrawerMode = { readonly kind: 'new' } | { readonly kind: 'edit'; readonly product: LoanProductItem } | { readonly kind: 'copy'; readonly product: LoanProductItem };

/**
 * R2W2 (prototype `lnset`, «نوع تمويل جديد»): create / edit a funding type (`Finance.Loans.Setup`). The computed
 * figures are the client preview (`util/loan-terms`, the API rounding); after save the list shows the server's values.
 * A type a loan uses is locked: `409 Loan.ProductLocked` → «النوع مستخدم في قروض — انسخه نوعًا جديدًا» and the copy
 * button, which reopens the drawer prefilled with a new name.
 */
@Component({
  selector: 'app-loan-product-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsQuickCreate, NgTemplateOutlet],
  template: `
    <ng-template #form>
      <div class="formgrid" data-testid="product-form">
        <ams-field label="اسم التمويل" hint="اسم واضح يظهر في قائمة المستفيدين، مثل «ماشية — 20 شهر»" [(value)]="name" />
        <ams-field label="قيمة التمويل (جنيه)" kind="number" hint="المبلغ الذي يُصرف للمستفيد" [minValue]="0" [(value)]="amount" />
        <ams-field label="نسبة الخصم %" kind="number" hint="الجزء الذي تتحمله الجمعية ولا يُسدَّد. اكتب 0 لو لا يوجد" [minValue]="0" [maxValue]="100" [(value)]="ratePercent" />
        <ams-field label="فترة السداد (شهور)" kind="number" hint="القسط الأول بعد شهر من التنفيذ، ثم شهريًا (1 – 120)" [minValue]="1" [maxValue]="120" [(value)]="months" />
      </div>
      <section class="computed" data-testid="product-computed" aria-label="محسوب تلقائيًا">
        <h3>محسوب تلقائيًا</h3>
        @if (terms(); as t) {
          <dl class="deflist">
            <dt>قيمة الخصم</dt>
            <dd class="num" data-testid="calc-discount">{{ money(t.discountAmount) }}</dd>
            <dt>صافي المستحق</dt>
            <dd class="num" data-testid="calc-net">{{ money(t.netDue) }}</dd>
            <dt>القسط المقرر</dt>
            <dd class="num" data-testid="calc-installment">{{ money(t.installment) }}</dd>
            <dt>القسط الأخير</dt>
            <dd class="num" data-testid="calc-last">{{ money(t.lastInstallment) }}</dd>
          </dl>
        } @else {
          <p class="muted">أكمل القيمة والنسبة والشهور ليظهر الحساب.</p>
        }
        <p class="hint">بعد أول قرض على هذا النوع يُقفل، حتى لا تتغير حسابات القدامى. للتغيير: انسخه نوعًا جديدًا.</p>
      </section>
      @if (error(); as e) {
        <p class="inline-error" role="alert" data-testid="product-error">{{ e }}</p>
      }
    </ng-template>
    <ng-template #notesField>
      <div class="formgrid">
        <ams-field label="ملاحظات" kind="textarea" [optional]="true" [(value)]="notes" />
      </div>
    </ng-template>
    @if (mode()?.kind === 'new') {
      <!-- FW: a new type is a floating window - the four figures and the computed preview; notes under «المزيد». -->
      <ams-quick-create [open]="true" (openChange)="$event || closed.emit()" [title]="title()" saveLabel="حفظ النوع" [busy]="busy()" [dirty]="typed()" testId="product-quick" (saved)="save()">
        <ng-container [ngTemplateOutlet]="form" />
        <div qcDetails><ng-container [ngTemplateOutlet]="notesField" /></div>
      </ams-quick-create>
    } @else {
      <ams-drawer sizeKey="loan-product" [open]="mode() !== null" [title]="title()" (closed)="closed.emit()">
        <ng-container [ngTemplateOutlet]="form" />
        <ng-container [ngTemplateOutlet]="notesField" />
        <div amsDrawerFoot class="tx-foot">
          <ams-button variant="primary" [disabled]="busy() || !valid()" (click)="save()">حفظ النوع</ams-button>
          @if (locked()) {
            <ams-button variant="secondary" data-testid="product-copy" (click)="copy()">نسخ كنوع جديد</ams-button>
          }
          <ams-button variant="secondary" (click)="closed.emit()">إلغاء</ams-button>
        </div>
      </ams-drawer>
    }
  `,
  styleUrls: ['../../shared/finance.scss'],
  styles: `
    .computed {
      margin: var(--s3) 0;
      padding: var(--s3) var(--s4);
      border: 1px solid var(--border);
      border-radius: var(--r-input);
      h3 {
        margin: 0 0 var(--s2);
        font-size: var(--fs-body);
      }
    }
  `,
})
export class LoanProductDrawer {
  private readonly api = inject(LoanSetupApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;

  readonly mode = input<ProductDrawerMode | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();
  /** «نسخ كنوع جديد» asks the parent to reopen the drawer in copy mode. */
  readonly copyRequested = output<LoanProductItem>();

  protected readonly name = signal('');
  protected readonly amount = signal<number | null>(null);
  protected readonly ratePercent = signal<number | null>(0);
  protected readonly months = signal<number | null>(12);
  protected readonly notes = signal('');
  readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly locked = signal(false);

  protected readonly title = computed(() => {
    const m = this.mode();
    return m?.kind === 'edit' ? `تعديل ${m.product.nameAr}` : m?.kind === 'copy' ? 'نوع تمويل جديد (نسخة)' : 'نوع تمويل جديد';
  });
  protected readonly terms = computed(() => productTerms(this.amount(), this.ratePercent() === null ? null : Number(this.ratePercent()) / 100, this.months()));
  protected readonly valid = computed(() => this.name().trim().length > 0 && this.terms() !== null);
  private readonly values = computed(() => JSON.stringify([this.name().trim(), this.amount(), this.ratePercent(), this.months(), this.notes().trim()]));
  private readonly start = signal('');
  /** The form is open and no longer holds what it opened with: its section asks before it is left. */
  readonly typed = computed(() => this.mode() !== null && this.values() !== this.start());

  constructor() {
    effect(() => {
      const m = this.mode();
      untracked(() => {
        this.error.set(null);
        this.locked.set(false);
        const p = m && m.kind !== 'new' ? m.product : null;
        this.name.set(p ? (m!.kind === 'copy' ? `${p.nameAr} (نسخة)` : p.nameAr) : '');
        this.amount.set(p?.amount ?? null);
        this.ratePercent.set(p ? Math.round(p.discountRate * 10000) / 100 : 0);
        this.months.set(p?.months ?? 12);
        this.notes.set(p?.notes ?? '');
        this.start.set(this.values());
        if (m?.kind === 'edit' && m.product.isLocked) {
          this.locked.set(true);
          this.error.set('النوع مستخدم في قروض — انسخه نوعًا جديدًا.');
        }
      });
    });
  }

  protected async save(): Promise<void> {
    const m = this.mode();
    if (!m) return;
    if (!this.valid()) {
      this.error.set('أكمل اسم التمويل والقيمة والنسبة والشهور.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    const request = {
      nameAr: this.name().trim(),
      amount: Number(this.amount()),
      discountRate: Number(this.ratePercent()) / 100,
      months: Number(this.months()),
      notes: this.notes().trim() || null,
    };
    try {
      if (m.kind === 'edit') await firstValueFrom(this.api.updateProduct(m.product.id, request));
      else await firstValueFrom(this.api.createProduct(request));
      this.toast.show('حُفظ نوع التمويل', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.locked.set(problemCode(error) === 'Loan.ProductLocked');
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected copy(): void {
    const m = this.mode();
    if (m && m.kind !== 'new') this.copyRequested.emit(m.product);
  }
}
