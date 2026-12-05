import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import type { CreateSupplierCommand } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField, type FieldOption } from '@ui/field/field';

/** What the dialog edits (null id = a new sponsor). */
export interface SponsorDraftSource {
  readonly id: string | null;
  readonly nameAr: string;
  readonly supplierType: string;
  readonly phone: string | null;
  readonly email: string | null;
  readonly contactPerson: string | null;
  readonly address?: string | null;
  readonly taxNumber?: string | null;
  readonly notes?: string | null;
}

interface Draft {
  nameAr: string;
  supplierType: string;
  phone: string;
  email: string;
  contactPerson: string;
}

/**
 * RD2 (R6.2, M1 md): «إضافة / تعديل كافل» - a non-vendor supplier (`POST` / `PUT /api/suppliers`, the existing gates). The
 * type list leaves out «مورد». SPN: the grace days are one engine setting («الكفالات» › الإعدادات), not per sponsor.
 */
@Component({
  selector: 'app-sponsor-dialog',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" [startDetailed]="editing()" [title]="title()" [subtitle]="source()?.nameAr ?? null" [busy]="busy()" [dirty]="dirty()" testId="sponsor-dialog" (saved)="save()">
      <div class="dlg-form">
        <ams-field label="الاسم" [value]="draft().nameAr" [error]="errors()['nameAr'] ?? null" (valueChange)="patch('nameAr', $any($event) ?? '')" data-testid="sponsor-name" />
        <ams-field label="نوع الكافل" kind="select" [options]="typeOptions()" [value]="draft().supplierType" [error]="errors()['supplierType'] ?? null" (valueChange)="patch('supplierType', $any($event) ?? '')" data-testid="sponsor-type" />
        <ams-field label="الهاتف" [optional]="true" hint="يفضل إضافة رقم للتواصل" [value]="draft().phone" [error]="errors()['phone'] ?? null" (valueChange)="patch('phone', $any($event) ?? '')" data-testid="sponsor-phone" />
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="sponsor-error">{{ e }}</p>
        }
      </div>
      <div qcDetails class="dlg-form">
        <ams-field label="البريد الإلكتروني" [optional]="true" [value]="draft().email" [error]="errors()['email'] ?? null" (valueChange)="patch('email', $any($event) ?? '')" />
        <ams-field label="مسؤول التواصل" [optional]="true" [value]="draft().contactPerson" (valueChange)="patch('contactPerson', $any($event) ?? '')" />
      </div>
    </ams-quick-create>
  `,
  styles: `
    .dlg-form { display: flex; flex-direction: column; gap: var(--s3); }
    .inline-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
  `,
})
export class SponsorDialog {
  private readonly suppliers = inject(SuppliersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);

  readonly open = model(false);
  /** null = «إضافة كافل». */
  readonly source = input<SponsorDraftSource | null>(null);
  readonly saved = output<string>();

  /** PNK: the sponsor kinds are the active types the «الكفالات» rule allows (plus the sponsor's own type if it no longer
   * is); the value is the type's code, which the API resolves. */
  private readonly typeRows = safeRxResource({ stream: () => this.suppliers.types(true) });
  protected readonly typeOptions = computed<readonly FieldOption[]>(() => {
    const current = this.source()?.supplierType;
    return [...(this.typeRows.value() ?? [])]
      .filter((t) => (t.isActive && t.allowedFor.includes('Sponsorship')) || t.code === current)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ value: t.code, label: t.nameAr }));
  });
  /** FW: a new sponsor starts with the name, type and the phone it asks for; editing shows every field. */
  protected readonly editing = computed(() => !!this.source()?.id);
  protected readonly title = computed(() => (this.source()?.id ? 'تعديل كافل' : 'إضافة كافل'));
  protected readonly draft = signal<Draft>({ nameAr: '', supplierType: '', phone: '', email: '', contactPerson: '' });
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  private initial = '';
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.initial);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const s = this.source();
        const d: Draft = {
          nameAr: s?.nameAr ?? '',
          supplierType: s?.supplierType && s.supplierType !== 'Vendor' ? s.supplierType : '',
          phone: s?.phone ?? '',
          email: s?.email ?? '',
          contactPerson: s?.contactPerson ?? '',
        };
        this.draft.set(d);
        this.initial = JSON.stringify(d);
        this.errors.set({});
        this.error.set(null);
      });
    });
  }

  protected patch<K extends keyof Draft>(key: K, value: Draft[K]): void {
    this.draft.set({ ...this.draft(), [key]: value });
    if (this.errors()[key]) this.errors.set({ ...this.errors(), [key]: '' });
  }

  private validate(): boolean {
    const d = this.draft();
    const e: Record<string, string> = {};
    if (!d.nameAr.trim()) e['nameAr'] = 'الاسم مطلوب.';
    if (!d.supplierType) e['supplierType'] = 'اختر نوع الكافل.';
    if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) e['email'] = 'البريد الإلكتروني غير صحيح.';
    this.errors.set(e);
    return Object.keys(e).length === 0;
  }

  protected async save(): Promise<void> {
    if (!this.validate()) return;
    const d = this.draft();
    const s = this.source();
    const blank = (v: string) => v.trim() || null;
    const command: CreateSupplierCommand = {
      nameAr: d.nameAr.trim(),
      supplierType: d.supplierType,
      phone: blank(d.phone),
      email: blank(d.email),
      contactPerson: blank(d.contactPerson),
      address: s?.address ?? null,
      taxNumber: s?.taxNumber ?? null,
      notes: s?.notes ?? null,
    };
    this.busy.set(true);
    this.error.set(null);
    let id = s?.id ?? null;
    try {
      if (id) await firstValueFrom(this.suppliers.update(id, command));
      else id = (await firstValueFrom(this.suppliers.create(command))).id;
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
      this.busy.set(false);
      return;
    }
    this.referenceStore.invalidateAll();
    this.busy.set(false);
    this.done(id, s?.id ? 'تم حفظ الكافل.' : 'تمت إضافة الكافل.');
  }

  private done(id: string, message: string): void {
    this.toast.show(message, 'success');
    this.open.set(false);
    this.saved.emit(id);
  }
}
