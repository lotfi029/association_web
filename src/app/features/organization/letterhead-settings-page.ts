import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { OrganizationLetterheadStore, type OrganizationLetterheadUpdate, toPrint } from '@data/reference/organization-letterhead.store';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsSettingsCard } from '@ui/settings-card/settings-card';
import { SignInTextCard } from './sign-in-text-card';

type FormKey = keyof OrganizationLetterheadUpdate;

interface DetailField {
  readonly key: FormKey;
  readonly label: string;
  readonly hint?: string;
  /** Stored in Latin letters, so it is typed and read left to right. */
  readonly latin?: boolean;
}

const FIELDS: readonly DetailField[] = [
  { key: 'nameAr', label: 'اسم الجمعية' },
  { key: 'nameLatin', label: 'اسم الجمعية بالإنجليزية', latin: true },
  { key: 'ministryAr', label: 'الوزارة' },
  { key: 'ministryLatin', label: 'الوزارة بالإنجليزية', latin: true },
  { key: 'registrationNo', label: 'رقم الإشهار', hint: 'يُكتب بالأرقام العادية، ويظهر في الترويسة العربية بالأرقام العربية.' },
  { key: 'registrationYear', label: 'سنة الإشهار' },
  { key: 'address', label: 'العنوان' },
  { key: 'phone', label: 'الهاتف' },
];

/**
 * «بيانات الجمعية» (`/settings?s=letterhead`, `Settings.View` / `Settings.Update`): the header drawn from what is typed
 * (`toPrint`), then a card of the details with its own save. A card keeps only what was typed in it (`draft`) and saves
 * through `savePart`, so a second card never sends this one's unsaved edits. Under it, «نص صفحة الدخول» is a card of its
 * own (`SignInTextCard`); leaving asks about both. The logo is fixed and has no place here.
 */
@Component({
  selector: 'app-letterhead-settings-page',
  imports: [AmsCard, AmsConfirmDialog, AmsField, AmsLoadError, AmsLoading, AmsSettingsCard, SignInTextCard],
  templateUrl: './letterhead-settings-page.html',
  styleUrl: './letterhead-settings-page.scss',
})
export class LetterheadSettingsPage implements AsksBeforeLeaving {
  protected readonly store = inject(OrganizationLetterheadStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);

  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly fields = FIELDS;

  private readonly draft = signal<Partial<OrganizationLetterheadUpdate>>({});
  protected readonly saving = signal(false);
  protected readonly refusal = signal('');
  protected readonly nameError = signal<string | null>(null);

  private readonly form = computed<OrganizationLetterheadUpdate | null>(() => {
    const saved = this.store.value();
    return saved && { ...saved, ...this.draft() };
  });
  protected readonly preview = computed(() => {
    const form = this.form();
    return form && toPrint(form);
  });
  protected readonly changed = computed(() => {
    const [saved, form] = [this.store.value(), this.form()];
    return !!saved && !!form && FIELDS.some(({ key }) => (form[key] ?? '') !== (saved[key] ?? ''));
  });

  private readonly leave = viewChild.required(AmsConfirmDialog);
  private readonly signInText = viewChild(SignInTextCard);

  protected valueOf(key: FormKey): string {
    return this.form()?.[key] ?? '';
  }

  protected set(key: FormKey, value: string): void {
    this.draft.update((d) => ({ ...d, [key]: key === 'nameAr' || value.trim() ? value : null }));
    this.refusal.set('');
    if (key === 'nameAr') this.nameError.set(null);
  }

  /** The route's `leaveGuard` asks here. While a save runs nobody leaves. */
  mayLeave(): boolean | Promise<boolean> {
    const text = this.signInText();
    if (this.saving() || text?.saving()) return false;
    return this.changed() || text?.changed() ? this.leave().request() : true;
  }

  protected async save(): Promise<void> {
    const nameAr = this.valueOf('nameAr').trim();
    if (!nameAr) {
      this.nameError.set('اسم الجمعية مطلوب.');
      return;
    }
    this.refusal.set('');
    this.saving.set(true);
    try {
      await this.store.savePart({ ...this.draft(), nameAr });
      this.draft.set({});
    } catch (err) {
      this.refusal.set(this.errorDisplay.refusalFor(err as HttpErrorResponse));
    } finally {
      this.saving.set(false);
    }
  }
}
