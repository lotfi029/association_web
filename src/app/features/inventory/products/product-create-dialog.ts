import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { CreateProductCommand } from '@data/inventory/models/inventory.model';
import { ProductsApiService } from '@data/inventory/products-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField, FieldOption } from '@ui/field/field';
import { wholeNumberError } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';

interface ProductForm {
  readonly nameAr: string;
  readonly categoryId: string;
  readonly isBatchTracked: boolean;
  readonly shelfLifeDays: number | null;
  readonly description: string;
}

const EMPTY: ProductForm = { nameAr: '', categoryId: '', isBatchTracked: false, shelfLifeDays: null, description: '' };

/**
 * CAT-2: the one «صنف جديد» form (`Inventory.Products.Create`) — the products tab and a stock entry line («+ صنف جديد»
 * in the product search) open it. UOM: no unit here - each movement line chooses its unit, and the item's first receipt
 * sets its default unit (editable in the item's drawer). `created` carries the new product's id once the reference list
 * knows it.
 */
@Component({
  selector: 'app-product-create-dialog',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" title="صنف جديد" [busy]="saving()" [dirty]="dirty()" testId="product-create-dialog" (saved)="save()">
      <div class="formgrid">
        <ams-field label="الاسم بالعربية" [value]="form().nameAr" (valueChange)="patch({ nameAr: $any($event) ?? '' })" />
        <ams-field
          label="التصنيف"
          kind="select"
          [options]="categoryOptions()"
          [value]="form().categoryId"
          (valueChange)="patch({ categoryId: $any($event) ?? '' })"
        />
        @if (noCategories()) {
          <p class="span-all product-form__hint">لا توجد تصنيفات نشطة — أضف تصنيفًا من تبويب «التصنيفات» أولًا.</p>
        }
        @if (error(); as msg) {
          <p class="span-all product-form__error" role="alert">{{ msg }}</p>
        }
      </div>
      <div qcDetails class="formgrid">
        <ams-field
          label="مدة الصلاحية (أيام، اختياري)"
          kind="number"
          [step]="1"
          [minValue]="1"
          [value]="form().shelfLifeDays"
          (valueChange)="patch({ shelfLifeDays: $any($event) })"
        />
        <div class="span-all">
          <ams-field label="الوصف (اختياري)" [value]="form().description" (valueChange)="patch({ description: $any($event) ?? '' })" />
        </div>
        <label class="span-all product-form__check">
          <input type="checkbox" [checked]="form().isBatchTracked" (change)="patch({ isBatchTracked: $any($event.target).checked })" />
          <span>يُتتبَّع بالدفعة — للأصناف ذات تاريخ الصلاحية (الافتراضي بلا دفعات، ولا يمكن تغييره بعد الإنشاء)</span>
        </label>
      </div>
    </ams-quick-create>
  `,
  styles: `
    .product-form__check {
      display: flex;
      align-items: flex-start;
      gap: var(--s2);
      font-size: 13px;
      cursor: pointer;

      input {
        margin-top: 3px;
      }
    }
    .product-form__hint {
      margin: 0;
      font-size: 13px;
      color: var(--text-2);
    }
    .product-form__error {
      margin: 0;
      font-size: 13px;
      color: var(--danger);
    }
  `,
})
export class ProductCreateDialog {
  private readonly api = inject(ProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  /** The name the form opens with (the text typed in a product search). */
  readonly initialName = input('');
  readonly created = output<string>();

  protected readonly form = signal<ProductForm>(EMPTY);
  private readonly initial = signal<ProductForm>(EMPTY);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => this.referenceStore.categoryOptions());
  protected readonly noCategories = computed(() => this.open() && this.categoryOptions().length === 0);
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(this.initial()));

  constructor() {
    // A fresh form on every opening. A native select shows its first option even while the model is '', so the form is
    // seeded with the first category (the value sent is the value seen).
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const start: ProductForm = {
          ...EMPTY,
          nameAr: this.initialName().trim(),
          categoryId: this.categoryOptions()[0]?.value ?? '',
        };
        this.initial.set({ ...start, nameAr: '' });
        this.form.set(start);
        this.error.set(null);
      });
    });
  }

  protected patch(change: Partial<ProductForm>): void {
    this.form.set({ ...this.form(), ...change });
  }

  protected async save(): Promise<void> {
    const f = this.form();
    // The lists may still have been loading when the form opened: fall back to their first value now.
    const categoryId = f.categoryId || this.categoryOptions()[0]?.value;
    if (!f.nameAr.trim() || !categoryId) {
      this.error.set('الاسم بالعربية والتصنيف حقلان مطلوبان.');
      return;
    }
    const shelfError = f.shelfLifeDays === null ? null : wholeNumberError(f.shelfLifeDays, { label: 'مدة الصلاحية' });
    if (shelfError) {
      this.error.set(shelfError);
      return;
    }
    const command: CreateProductCommand = {
      nameAr: f.nameAr.trim(),
      categoryId,
      isBatchTracked: f.isBatchTracked,
      shelfLifeDays: f.shelfLifeDays,
      description: f.description.trim() || null,
    };
    this.saving.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.referenceStore.invalidateProducts(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
      this.toast.show('تم إنشاء الصنف.', 'success');
      this.open.set(false);
      this.created.emit(id);
    } catch (e: unknown) {
      this.error.set(e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }
}
