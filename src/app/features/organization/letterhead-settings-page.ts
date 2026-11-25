import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import {
  LOGO_EXTENSIONS,
  LOGO_MAX_MB,
  OrganizationLetterheadStore,
  OrganizationLetterheadUpdate,
  toPrint,
} from '@data/reference/organization-letterhead.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';

type FormKey = keyof OrganizationLetterheadUpdate;

const EMPTY: OrganizationLetterheadUpdate = {
  nameAr: '',
  nameLatin: null,
  ministryAr: null,
  ministryLatin: null,
  registrationNo: null,
  registrationYear: null,
  address: null,
  phone: null,
};

/**
 * LH — «بيانات الجمعية والترويسة» (Settings, `Settings.View` / `Settings.Update`): the official letterhead printed on every
 * PDF, Word and Excel export and on the printed pages. One `PUT /api/organization/letterhead` for the text, the logo through
 * `PUT|DELETE /letterhead/logo`. The preview draws the letterhead from the values being edited (`toPrint`).
 */
@Component({
  selector: 'app-letterhead-settings-page',
  imports: [AmsButton, AmsCard, AmsField, AmsFileDrop],
  templateUrl: './letterhead-settings-page.html',
  styleUrl: './letterhead-settings-page.scss',
})
export class LetterheadSettingsPage {
  protected readonly store = inject(OrganizationLetterheadStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canUpdate = computed(() => this.permissions.has(SettingsPermissions.Update));
  protected readonly logoExtensions = LOGO_EXTENSIONS;
  protected readonly logoMaxMb = LOGO_MAX_MB;

  protected readonly form = signal<OrganizationLetterheadUpdate>(EMPTY);
  protected readonly saving = signal(false);
  protected readonly logoBusy = signal(false);
  protected readonly nameError = signal<string | null>(null);
  private readonly pendingLogo = signal<File | null>(null);
  private loadedFor: unknown = null;

  protected readonly preview = computed(() => toPrint(this.form(), this.store.logoUrl()));
  protected readonly hasCustomLogo = computed(() => this.store.value()?.hasCustomLogo === true);
  protected readonly hasPendingLogo = computed(() => this.pendingLogo() !== null);

  constructor() {
    // Fill the form once per read of the saved values (a reload after save refills it).
    effect(() => {
      const v = this.store.value();
      if (!v || v === this.loadedFor) return;
      this.loadedFor = v;
      this.form.set({
        nameAr: v.nameAr,
        nameLatin: v.nameLatin,
        ministryAr: v.ministryAr,
        ministryLatin: v.ministryLatin,
        registrationNo: v.registrationNo,
        registrationYear: v.registrationYear,
        address: v.address,
        phone: v.phone,
      });
    });
  }

  protected valueOf(key: FormKey): string {
    return this.form()[key] ?? '';
  }

  protected set(key: FormKey, value: string | null): void {
    const text = value ?? '';
    this.form.update((f) => ({ ...f, [key]: key === 'nameAr' ? text : text.trim() === '' ? null : text }));
    if (key === 'nameAr') this.nameError.set(null);
  }

  protected async save(): Promise<void> {
    const body = this.form();
    if (body.nameAr.trim() === '') {
      this.nameError.set('اسم الجمعية مطلوب.');
      return;
    }
    this.saving.set(true);
    try {
      await firstValueFrom(this.store.save({ ...body, nameAr: body.nameAr.trim() }));
      await this.store.reload();
      this.toast.show('حُفظت بيانات الترويسة. تظهر في كل ملف يُصدَّر من الآن.', 'success');
    } catch (err) {
      this.toast.show(this.errorDisplay.messageFor(err as HttpErrorResponse), 'danger');
    } finally {
      this.saving.set(false);
    }
  }

  protected onLogoSelected(file: File): void {
    this.pendingLogo.set(file);
  }

  protected onLogoCleared(): void {
    this.pendingLogo.set(null);
  }

  protected async uploadLogo(): Promise<void> {
    const file = this.pendingLogo();
    if (!file) return;
    this.logoBusy.set(true);
    try {
      await firstValueFrom(this.store.uploadLogo(file));
      this.pendingLogo.set(null);
      await this.store.reload();
      this.toast.show('رُفع الشعار.', 'success');
    } catch (err) {
      this.toast.show(this.errorDisplay.messageFor(err as HttpErrorResponse), 'danger');
    } finally {
      this.logoBusy.set(false);
    }
  }

  protected async resetLogo(): Promise<void> {
    this.logoBusy.set(true);
    try {
      await firstValueFrom(this.store.resetLogo());
      await this.store.reload();
      this.toast.show('عاد الشعار الافتراضي.', 'success');
    } catch (err) {
      this.toast.show(this.errorDisplay.messageFor(err as HttpErrorResponse), 'danger');
    } finally {
      this.logoBusy.set(false);
    }
  }
}
