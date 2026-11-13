import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import type { CreateSupplierCommand } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsField, type FieldOption } from '@ui/field/field';
import { SPONSOR_TYPES, type SponsorType } from '../sponsor-types';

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
  grace: number | null;
}

/**
 * RD2 (R6.2, M1 md): «إضافة / تعديل كافل» - a non-vendor supplier (`POST` / `PUT /api/suppliers`, the existing gates) plus,
 * for a holder of `Finance.Sponsorships.Manage`, the sponsor's grace days (`PUT /api/finance/sponsors/{id}/settings`):
 * two requests, the second only when the grace was typed or changed. S4: when the grace save fails after the supplier
 * was saved, the dialog stays open in edit mode with «تم حفظ الكافل؛ تعذّر حفظ أيام المهلة» and a retry. The type list
 * leaves out «مورد».
 */
@Component({
  selector: 'app-sponsor-dialog',
  imports: [AmsQuickCreate, AmsField],
  template: `
    <ams-quick-create [(open)]="open" [startDetailed]="editing()" [title]="title()" [subtitle]="source()?.nameAr ?? null" [busy]="busy()" [dirty]="dirty()" testId="sponsor-dialog" [saveLabel]="graceFailed() ? 'إعادة حفظ أيام المهلة' : 'حفظ'" (saved)="save()">
      <div class="dlg-form">
        @if (graceFailed()) {
          <p class="field-warning" role="status" data-testid="sponsor-grace-failed">تم حفظ الكافل؛ تعذّر حفظ أيام المهلة. {{ graceError() }}</p>
        }
        <ams-field label="الاسم" [value]="draft().nameAr" [error]="errors()['nameAr'] ?? null" [disabled]="graceFailed()" (valueChange)="patch('nameAr', $any($event) ?? '')" data-testid="sponsor-name" />
        <ams-field label="نوع الكافل" kind="select" [options]="typeOptions" [value]="draft().supplierType" [error]="errors()['supplierType'] ?? null" [disabled]="graceFailed()" (valueChange)="patch('supplierType', $any($event) ?? '')" data-testid="sponsor-type" />
        <ams-field label="الهاتف" [optional]="true" hint="يفضل إضافة رقم للتواصل" [value]="draft().phone" [error]="errors()['phone'] ?? null" [disabled]="graceFailed()" (valueChange)="patch('phone', $any($event) ?? '')" data-testid="sponsor-phone" />
        @if (error(); as e) {
          <p class="inline-error" role="alert" data-testid="sponsor-error">{{ e }}</p>
        }
      </div>
      <div qcDetails class="dlg-form">
        <ams-field label="البريد الإلكتروني" [optional]="true" [value]="draft().email" [error]="errors()['email'] ?? null" [disabled]="graceFailed()" (valueChange)="patch('email', $any($event) ?? '')" />
        <ams-field label="مسؤول التواصل" [optional]="true" [value]="draft().contactPerson" [disabled]="graceFailed()" (valueChange)="patch('contactPerson', $any($event) ?? '')" />
        @if (canGrace()) {
          <ams-field label="أيام المهلة قبل التأخر" kind="number" [step]="1" [minValue]="0" [maxValue]="60" [optional]="true" [hint]="graceHint()" [value]="draft().grace" [error]="errors()['grace'] ?? null" (valueChange)="patch('grace', $any($event))" data-testid="sponsor-grace" />
        }
      </div>
    </ams-quick-create>
  `,
  styles: `
    .dlg-form { display: flex; flex-direction: column; gap: var(--s3); }
    .inline-error { margin: 0; color: var(--danger); font-size: var(--fs-sm); }
    .field-warning { margin: 0; padding: var(--s2) var(--s3); border-radius: var(--r-sm); background: var(--warning-bg); color: var(--text); font-size: var(--fs-sm); }
  `,
})
export class SponsorDialog {
  private readonly suppliers = inject(SuppliersApiService);
  private readonly sponsorships = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly referenceStore = inject(ReferenceStore);

  readonly open = model(false);
  /** null = «إضافة كافل». */
  readonly source = input<SponsorDraftSource | null>(null);
  /** The sponsor's current grace days and whether it is the default (edit only). */
  readonly grace = input<{ readonly graceDays: number; readonly isDefault: boolean } | null>(null);
  readonly saved = output<string>();

  protected readonly canGrace = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly typeOptions: readonly FieldOption[] = SPONSOR_TYPES.map((t) => ({ value: t, label: enumLabel('supplierType', t) }));
  /** FW: a new sponsor starts with the name, type and the phone it asks for; editing shows every field. */
  protected readonly editing = computed(() => !!(this.source()?.id || this.savedId()));
  protected readonly title = computed(() => (this.source()?.id || this.savedId() ? 'تعديل كافل' : 'إضافة كافل'));
  protected readonly draft = signal<Draft>({ nameAr: '', supplierType: '', phone: '', email: '', contactPerson: '', grace: null });
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  /** S4: the supplier is saved, the grace is not. */
  protected readonly graceFailed = signal(false);
  protected readonly graceError = signal('');
  private readonly savedId = signal<string | null>(null);
  private initial = '';
  protected readonly dirty = computed(() => JSON.stringify(this.draft()) !== this.initial);
  protected readonly graceHint = computed(() => {
    const g = this.grace();
    return g ? (g.isDefault ? `الافتراضي ${g.graceDays} يوم` : `المحدد الآن ${g.graceDays} يوم`) : 'فارغ = الافتراضي';
  });

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        const s = this.source();
        const g = this.grace();
        const d: Draft = {
          nameAr: s?.nameAr ?? '',
          supplierType: s?.supplierType && (SPONSOR_TYPES as readonly string[]).includes(s.supplierType) ? s.supplierType : '',
          phone: s?.phone ?? '',
          email: s?.email ?? '',
          contactPerson: s?.contactPerson ?? '',
          grace: g && !g.isDefault ? g.graceDays : null,
        };
        this.draft.set(d);
        this.initial = JSON.stringify(d);
        this.errors.set({});
        this.error.set(null);
        this.graceFailed.set(false);
        this.savedId.set(null);
      });
    });
    // RVF-LOW (W4): the sponsor's grace can arrive after the dialog opened (the profile reads it on its own). While the
    // user hasn't touched the field, the late value fills it - and becomes the value «clearing» is compared with.
    effect(() => {
      const g = this.grace();
      if (!this.open()) return;
      untracked(() => {
        const want = g && !g.isDefault ? g.graceDays : null;
        const initial = JSON.parse(this.initial || 'null') as Draft | null;
        if (!initial || initial.grace === want || this.draft().grace !== initial.grace) return;
        this.draft.update((d) => ({ ...d, grace: want }));
        this.initial = JSON.stringify({ ...initial, grace: want });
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
    if (d.grace !== null && (!Number.isInteger(d.grace) || d.grace < 0 || d.grace > 60)) e['grace'] = 'أيام المهلة رقم صحيح من 0 إلى 60.';
    this.errors.set(e);
    return Object.keys(e).length === 0;
  }

  protected async save(): Promise<void> {
    if (this.graceFailed()) {
      await this.saveGrace(this.savedId()!);
      return;
    }
    if (!this.validate()) return;
    const d = this.draft();
    const s = this.source();
    const blank = (v: string) => v.trim() || null;
    const command: CreateSupplierCommand = {
      nameAr: d.nameAr.trim(),
      supplierType: d.supplierType as SponsorType,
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
    const initialGrace = (JSON.parse(this.initial) as Draft).grace;
    // RVF-LOW (W4): clearing a custom value is a change too - it sends null, and the default applies again.
    if (this.canGrace() && d.grace !== initialGrace) {
      this.savedId.set(id);
      await this.saveGrace(id);
      return;
    }
    this.done(id, s?.id ? 'تم حفظ الكافل.' : 'تمت إضافة الكافل.');
  }

  private async saveGrace(id: string): Promise<void> {
    const grace = this.draft().grace;
    this.busy.set(true);
    try {
      await firstValueFrom(this.sponsorships.setSettings(id, { graceDays: grace }));
      this.done(id, 'تم حفظ الكافل وأيام المهلة.');
    } catch (error: unknown) {
      this.graceFailed.set(true);
      this.graceError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : '');
    } finally {
      this.busy.set(false);
    }
  }

  private done(id: string, message: string): void {
    this.toast.show(message, 'success');
    this.open.set(false);
    this.saved.emit(id);
  }
}
