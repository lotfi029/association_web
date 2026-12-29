import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { fieldRefusals } from '@core/errors/field-refusals';
import { ReferenceStore } from '@data/reference/reference-store';
import type { CreateSupplierCommand, SupplierSummary } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { showFirstProblem } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

interface Form {
  readonly nameAr: string;
  readonly phone: string;
  readonly contactPerson: string;
  readonly email: string;
  readonly address: string;
  readonly taxNumber: string;
  readonly notes: string;
  readonly supplierType: string;
}
type FormField = keyof Form;
/** The page is the vendors', so a new supplier is one. */
const EMPTY: Form = { nameAr: '', phone: '', contactPerson: '', email: '', address: '', taxNumber: '', notes: '', supplierType: 'Vendor' };
const formOf = (s: SupplierSummary): Form => ({
  nameAr: s.nameAr, phone: s.phone ?? '', contactPerson: s.contactPerson ?? '', email: s.email ?? '', address: s.address ?? '', taxNumber: s.taxNumber ?? '', notes: s.notes ?? '',
  supplierType: s.supplierType,
});
/** The form's field for what the API checks and refuses. */
const REFUSALS: Readonly<Record<string, FormField>> = {
  NameAr: 'nameAr', Phone: 'phone', ContactPerson: 'contactPerson', Email: 'email', Address: 'address', TaxNumber: 'taxNumber', Notes: 'notes', SupplierType: 'supplierType',
  'Supplier.HasSponsorships': 'supplierType', 'Supplier.SystemLocked': 'supplierType', 'SupplierType.Inactive': 'supplierType', 'SupplierType.NotFound': 'supplierType',
};

/** The type is drawn only in an edit: what is refused about it in a new supplier is said under the form. */
const NEW_REFUSALS: Readonly<Record<string, FormField>> = Object.fromEntries(Object.entries(REFUSALS).filter(([, field]) => field !== 'supplierType'));

/** The one form of a supplier (association_docs#246): «مورد جديد», and with `supplier` «تعديل المورد». What is wrong stands beside its field, in the server's words. */
@Component({
  selector: 'app-supplier-form',
  imports: [AmsField, AmsQuickCreate],
  template: `
    <ams-quick-create [title]="supplier() ? 'تعديل المورد' : 'مورد جديد'" [subtitle]="supplier()?.nameAr ?? null" formKey="supplier" testId="supplier-form" [startDetailed]="!!supplier()" [(open)]="open" [(detailed)]="detailed" [busy]="saving()" [dirty]="dirty()" (saved)="save()">
      <div class="formgrid">
        <ams-field class="span-all" label="اسم المورد" [error]="wrong().nameAr ?? null" [value]="form().nameAr" (valueChange)="patch({ nameAr: $event ?? '' })" />
        <ams-field label="الهاتف (اختياري)" kind="tel" [error]="wrong().phone ?? null" [value]="form().phone" (valueChange)="patch({ phone: $event ?? '' })" />
        <ams-field label="مسؤول التواصل (اختياري)" [error]="wrong().contactPerson ?? null" [value]="form().contactPerson" (valueChange)="patch({ contactPerson: $event ?? '' })" />
      </div>
      @if (refusal(); as e) {
        <p class="refusal" role="alert">{{ e }}</p>
      }
      <div qcDetails class="formgrid">
        <ams-field label="البريد (اختياري)" [ltr]="true" [error]="wrong().email ?? null" [value]="form().email" (valueChange)="patch({ email: $event ?? '' })" />
        <ams-field label="الرقم الضريبي (اختياري)" [ltr]="true" [error]="wrong().taxNumber ?? null" [value]="form().taxNumber" (valueChange)="patch({ taxNumber: $event ?? '' })" />
        <ams-field class="span-all" label="العنوان (اختياري)" [error]="wrong().address ?? null" [value]="form().address" (valueChange)="patch({ address: $event ?? '' })" />
        <ams-field class="span-all" label="ملاحظات (اختياري)" kind="textarea" [error]="wrong().notes ?? null" [value]="form().notes" (valueChange)="patch({ notes: $event ?? '' })" />
        @if (supplier(); as s) {
          <ams-field class="span-all" label="النوع" kind="select" [disabled]="!!s.isSystem" [hint]="s.isSystem ? 'لا يتغير نوع هذا المورد.' : ''" [error]="wrong().supplierType ?? null" [options]="types()" [value]="form().supplierType" (valueChange)="patch({ supplierType: $event ?? '' })" />
        }
      </div>
    </ams-quick-create>
  `,
  styles: `
    .refusal { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
  `,
})
export class SupplierForm {
  private readonly api = inject(SuppliersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;

  readonly open = model(false);
  /** The supplier to edit; null = a new one. */
  readonly supplier = input<SupplierSummary | null>(null);
  readonly created = output<string>();
  /** An edit was tried: the supplier is read again. */
  readonly changed = output<void>();

  protected readonly form = signal<Form>(EMPTY);
  private readonly initial = signal<Form>(EMPTY);
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== JSON.stringify(this.initial()));
  protected readonly detailed = signal(false);
  protected readonly saving = signal(false);
  protected readonly wrong = signal<Partial<Record<FormField, string>>>({});
  protected readonly refusal = signal<string | null>(null);

  private readonly typesRes = safeRxResource({ params: () => (this.open() && this.supplier() ? {} : undefined), stream: () => this.api.types(true) });
  /** The active types, and the supplier's own even when it was stopped. */
  protected readonly types = computed<readonly FieldOption[]>(() =>
    [...(this.typesRes.value() ?? [])]
      .filter((t) => t.isActive || t.code === this.initial().supplierType)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ value: t.code, label: t.nameAr })),
  );

  constructor() {
    // Every opening starts afresh, with what the supplier has now.
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const s = this.supplier();
        this.initial.set(s ? formOf(s) : EMPTY);
        this.form.set(this.initial());
        this.wrong.set({});
        this.refusal.set(null);
      });
    });
  }

  protected patch(change: Partial<Form>): void {
    this.form.update((f) => ({ ...f, ...change }));
    // What was wrong with a field is over once it is changed.
    this.wrong.update((all) => Object.fromEntries(Object.entries(all).filter(([field]) => !(field in change))));
  }

  /** What is wrong may be out of sight. The first wrong field takes the focus, which brings it into view; else what is said under the form is shown. */
  private goToWrong(): void {
    afterNextRender(() => {
      const field = this.host.querySelector<HTMLElement>('[aria-invalid="true"]');
      if (field) field.focus();
      else showFirstProblem(this.host);
    }, { injector: this.injector });
  }

  protected async save(): Promise<void> {
    const f = this.form();
    this.refusal.set(null);
    this.wrong.set(f.nameAr.trim() ? {} : { nameAr: 'اكتب اسم المورد.' });
    if (!f.nameAr.trim()) return this.goToWrong();
    const text = (value: string): string | null => value.trim() || null;
    const data: CreateSupplierCommand = {
      nameAr: f.nameAr.trim(), supplierType: f.supplierType, phone: text(f.phone), email: text(f.email), address: text(f.address), contactPerson: text(f.contactPerson),
      taxNumber: text(f.taxNumber), notes: text(f.notes),
    };
    const s = this.supplier();
    this.saving.set(true);
    try {
      if (s) {
        await firstValueFrom(this.api.update(s.id, data));
        this.toast.show('حُفظت بيانات المورد.', 'success');
        this.open.set(false);
      } else {
        const { id } = await firstValueFrom(this.api.create(data));
        this.reference.invalidateAll();
        this.toast.show('أُضيف المورد.', 'success');
        this.open.set(false);
        this.created.emit(id);
      }
    } catch (e: unknown) {
      const { wrong, refusal } = fieldRefusals(e, this.errors, s ? REFUSALS : NEW_REFUSALS);
      this.wrong.set(wrong);
      this.refusal.set(refusal);
      if (wrong.email || wrong.taxNumber || wrong.address || wrong.notes) this.detailed.set(true);
      this.goToWrong();
    } finally {
      this.saving.set(false);
      // Whatever the answer was: a lost one may still have been done.
      if (s) this.changed.emit();
    }
  }
}
