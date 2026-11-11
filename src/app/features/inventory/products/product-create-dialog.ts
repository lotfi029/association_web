import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { CreateProductCommand } from '@data/inventory/models/inventory.model';
import { ProductsApiService } from '@data/inventory/products-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { UnitCreateDialog } from '@features/inventory/units/unit-create-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { wholeNumberError } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';

interface ProductForm {
  readonly nameAr: string;
  readonly categoryId: string;
  readonly unitOfMeasureId: string;
  readonly isBatchTracked: boolean;
  readonly shelfLifeDays: number | null;
  readonly description: string;
}

const EMPTY: ProductForm = { nameAr: '', categoryId: '', unitOfMeasureId: '', isBatchTracked: false, shelfLifeDays: null, description: '' };

/**
 * CAT-2: the one «صنف جديد» form (`Inventory.Products.Create`) — the products tab and a stock entry line («+ صنف جديد»
 * in the product search) open it. The unit is the product's own (never the category's) and can be added from here
 * («+ وحدة جديدة», `Inventory.Units.Create`). `created` carries the new product's id once the reference list knows it.
 */
@Component({
  selector: 'app-product-create-dialog',
  imports: [AmsDialog, AmsField, UnitCreateDialog],
  template: `
    <ams-dialog [(open)]="open" title="صنف جديد" size="md" [busy]="saving()" [dirty]="dirty()" testId="product-create-dialog" (saved)="save()">
      <div class="formgrid">
        <ams-field label="الاسم بالعربية" [value]="form().nameAr" (valueChange)="patch({ nameAr: $any($event) ?? '' })" />
        <ams-field
          label="التصنيف"
          kind="select"
          [options]="categoryOptions()"
          [value]="form().categoryId"
          (valueChange)="patch({ categoryId: $any($event) ?? '' })"
        />
        <div class="unit-cell">
          <ams-field
            label="الوحدة"
            kind="select"
            [options]="unitOptions()"
            [value]="form().unitOfMeasureId"
            (valueChange)="patch({ unitOfMeasureId: $any($event) ?? '' })"
          />
          @if (canCreateUnit) {
            <button type="button" class="unit-cell__add" (click)="unitDialogOpen.set(true)">+ وحدة جديدة</button>
          }
        </div>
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
        @if (noCategories()) {
          <p class="span-all product-form__hint">لا توجد تصنيفات نشطة — أضف تصنيفًا من تبويب «التصنيفات» أولًا.</p>
        }
        @if (error(); as msg) {
          <p class="span-all product-form__error" role="alert">{{ msg }}</p>
        }
      </div>
    </ams-dialog>
    <app-unit-create-dialog [(open)]="unitDialogOpen" (created)="patch({ unitOfMeasureId: $event })" />
  `,
  styles: `
    .unit-cell {
      display: flex;
      flex-direction: column;
      gap: var(--s1);
    }
    .unit-cell__add {
      align-self: flex-start;
      padding: 2px 0;
      border: 0;
      background: transparent;
      color: var(--accent);
      font: inherit;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;

      &:hover,
      &:focus-visible {
        text-decoration: underline;
      }
    }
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
  private readonly permissions = inject(PermissionService);

  readonly open = model(false);
  /** The name the form opens with (the text typed in a product search). */
  readonly initialName = input('');
  readonly created = output<string>();

  protected readonly canCreateUnit = this.permissions.has(InventoryPermissions.Units.Create);
  protected readonly form = signal<ProductForm>(EMPTY);
  private readonly initial = signal<ProductForm>(EMPTY);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly unitDialogOpen = signal(false);

  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => this.referenceStore.categoryOptions());
  protected readonly unitOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })),
  );
  protected readonly noCategories = computed(() => this.open() && this.categoryOptions().length === 0);
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(this.initial()));

  constructor() {
    // A fresh form on every opening. A native select shows its first option even while the model is '', so the form is
    // seeded with the first category and unit (the value sent is the value seen).
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const start: ProductForm = {
          ...EMPTY,
          nameAr: this.initialName().trim(),
          categoryId: this.categoryOptions()[0]?.value ?? '',
          unitOfMeasureId: this.unitOptions()[0]?.value ?? '',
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
    const unitOfMeasureId = f.unitOfMeasureId || this.unitOptions()[0]?.value;
    if (!f.nameAr.trim() || !categoryId || !unitOfMeasureId) {
      this.error.set('الاسم بالعربية والتصنيف والوحدة حقول مطلوبة.');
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
      unitOfMeasureId,
      isBatchTracked: f.isBatchTracked,
      shelfLifeDays: f.shelfLifeDays,
      description: f.description.trim() || null,
    };
    this.saving.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.referenceStore.invalidateAll();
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
