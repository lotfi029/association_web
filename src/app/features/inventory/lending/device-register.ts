import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { countAr, todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { registerProblem } from './lending-rules';
import { CONDITION_OPTIONS, firstWarehouse, ownWarehouses } from './lending-shared';

const EMPTY = { productId: '', warehouseId: '', count: '1', condition: 'Good', serials: '', acquiredOn: '', unitValue: '' };

/**
 * «تسجيل أجهزة» (association_docs#245): devices the association already has. The API makes an opening balance with them and carries it out at
 * once, so it works again for an item that has devices in the warehouse. `Inventory.Lending.Manage`; the gate is the caller's button.
 */
@Component({
  selector: 'app-device-register',
  imports: [AmsField, AmsQuickCreate],
  template: `
    <ams-quick-create [(open)]="open" title="تسجيل أجهزة" formKey="device" testId="lnd-register-form" saveLabel="تسجيل" [busy]="busy()" [dirty]="dirty()" (saved)="save()">
      <div class="grid">
        <ams-field label="الصنف" kind="select" emptyLabel="اختر الصنف" [options]="items()" [value]="typed().productId" (valueChange)="set({ productId: $event ?? '' })" />
        <ams-field label="المخزن" kind="select" [options]="warehouses()" [value]="typed().warehouseId" (valueChange)="set({ warehouseId: $event ?? '' })" />
        <ams-field label="عدد الأجهزة" kind="number" [value]="typed().count" (valueChange)="set({ count: $event ?? '' })" />
        <ams-field label="الحالة الفنية" kind="select" [options]="conditions" [value]="typed().condition" (valueChange)="set({ condition: $event || 'Good' })" />
      </div>
      <p class="hint" data-testid="lnd-register-note">تدخل الأجهزة رصيد المخزن في الحال برصيد أول المدة. يمكن التسجيل أكثر من مرة للصنف والمخزن نفسيهما.</p>
      @if (error(); as said) {
        <p class="refusal" role="alert">{{ said }}</p>
      }
      <div qcDetails class="grid">
        <ams-field label="تاريخ الاستلام (اختياري)" kind="date" [maxDate]="today" hint="متى استلمت الجمعية الأجهزة. تُسجَّل إعارة سابقة بعده." [value]="typed().acquiredOn" (valueChange)="set({ acquiredOn: $event ?? '' })" />
        <ams-field label="قيمة الجهاز (اختياري)" kind="number" hint="صفر إن تُركت فارغة" [value]="typed().unitValue" (valueChange)="set({ unitValue: $event ?? '' })" />
        <ams-field class="wide" label="الأرقام التسلسلية (اختياري، رقم لكل جهاز)" kind="textarea" [value]="typed().serials" (valueChange)="set({ serials: $event ?? '' })" />
      </div>
    </ams-quick-create>
  `,
  styles: `
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: var(--s3); }
    .wide { grid-column: 1 / -1; }
    .hint { margin: 0; color: var(--text-2); }
    .refusal { margin: 0; color: var(--danger); }
  `,
})
export class DeviceRegister {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);

  readonly open = model(false);
  /** The item the list is narrowed to: the form starts on it, unless it is one that takes no devices of its own (it has variants, or is stopped). */
  readonly item = input('');
  readonly registered = output<void>();

  protected readonly today = todayCairo();
  protected readonly conditions = CONDITION_OPTIONS;
  protected readonly warehouses = ownWarehouses();
  protected readonly items = computed<readonly FieldOption[]>(() =>
    [...this.reference.items().values()].filter((i) => i.isActive && i.isLendable && i.kind !== 'Template').map((i) => ({ value: i.id, label: i.nameAr })),
  );

  protected readonly typed = signal(EMPTY);
  /** What was written; an item or a warehouse alone is chosen again in a moment (and the field picks an only one by itself). */
  protected readonly dirty = computed(() => (['count', 'condition', 'serials', 'acquiredOn', 'unitValue'] as const).some((k) => this.typed()[k] !== EMPTY[k]));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.typed.set({ ...EMPTY, productId: this.items().some((i) => i.value === this.item()) ? this.item() : '', warehouseId: firstWarehouse(this.warehouses(), this.scope.selectedWarehouseId()) });
        this.error.set(null);
      });
    });
  }

  protected set(patch: Partial<typeof EMPTY>): void {
    this.typed.update((t) => ({ ...t, ...patch }));
  }

  protected async save(): Promise<void> {
    if (this.busy()) return;
    const t = this.typed();
    const serials = t.serials.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
    const problem = registerProblem(t, serials.length);
    this.error.set(problem);
    if (problem) return;
    this.busy.set(true);
    try {
      const made = await firstValueFrom(
        this.api.registerUnits({
          productId: t.productId, warehouseId: t.warehouseId, count: Number(t.count), condition: t.condition, serialNumbers: serials.length ? serials : null, notes: null,
          acquiredOn: t.acquiredOn || null, unitValue: t.unitValue === '' ? null : Number(t.unitValue),
        }),
      );
      const n = made.ids.length;
      this.toast.show(`سُجّل ${n === 1 ? 'جهاز واحد' : countAr(n, 'جهاز', 'جهازان', 'أجهزة', 'جهازًا')}`, 'success');
      this.open.set(false);
      this.registered.emit();
    } catch (e) {
      this.error.set(this.errors.refusalFor(e as HttpErrorResponse));
    } finally {
      this.busy.set(false);
    }
  }
}
