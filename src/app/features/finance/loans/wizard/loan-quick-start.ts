import { httpResource } from '@angular/common/http';
import { Component, computed, effect, input, model, output, signal, untracked } from '@angular/core';
import type { LoanProductLookupItem } from '@data/finance/models/loan-setup.model';
import { isNationalId, nationalIdMessage } from '@util/national-id';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { safeValue } from '../../shared/finance-errors';

/** FW: what the quick window chose; the wizard opens with the borrower looked up and the funding type set. */
export interface LoanPreset {
  nationalId: string;
  productId: string;
}

/**
 * FW (pattern B): «قرض جديد» / «قرض قائم» opens this window first - the borrower's national ID and the funding type.
 * «متابعة» opens the one loan wizard with them set; the wizard finds or registers the borrower and saves.
 */
@Component({
  selector: 'app-loan-quick-start',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" [title]="mode() === 'opening' ? 'قرض قائم' : 'قرض جديد'" saveLabel="متابعة" [showMore]="false" testId="loan-quick-start" (saved)="go()">
      <ams-field label="الرقم القومي" hint="14 رقم" [value]="nid()" [error]="nidError()" (valueChange)="nid.set(($any($event) ?? '').trim())" />
      <ams-field label="نوع التمويل" kind="select" [options]="productOptions()" [value]="productId()" (valueChange)="productId.set($any($event) ?? '')" />
      <p class="qs-hint">بيانات المستفيد والمشروع والضامن في الخطوات التالية.</p>
      @if (error(); as msg) {
        <p class="inline-error" role="alert">{{ msg }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    .qs-hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
  `,
})
export class LoanQuickStart {
  readonly open = model(false);
  readonly mode = input<'new' | 'opening'>('new');
  readonly continued = output<LoanPreset>();

  protected readonly nid = signal('');
  protected readonly productId = signal('');
  protected readonly error = signal<string | null>(null);
  private readonly products = httpResource<readonly LoanProductLookupItem[]>(() => (this.open() ? '/api/finance/loans/lookups/products' : undefined));
  protected readonly productOptions = computed<readonly FieldOption[]>(() => (safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly nidError = computed(() => (nationalIdMessage(this.nid()) || null));

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.nid.set('');
        this.productId.set('');
        this.error.set(null);
      });
    });
  }

  protected go(): void {
    if (!isNationalId(this.nid())) return void this.error.set('اكتب الرقم القومي (14 رقم).');
    if (!this.productId()) return void this.error.set(this.productOptions().length ? 'اختر نوع التمويل.' : 'لا أنواع تمويل بعد — أضفها من الإعدادات.');
    this.open.set(false);
    this.continued.emit({ nationalId: this.nid(), productId: this.productId() });
  }
}
