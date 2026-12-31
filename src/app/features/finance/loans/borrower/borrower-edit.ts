import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import type { BorrowerDetail, BorrowerItem } from '@data/finance/models/loan-setup.model';
import { useTypedWork } from '@ui/overlay/typed-work';
import { isNationalId, nationalIdMessage } from '@util/national-id';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AMS_DRAWER_PAGE, AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { problemCode, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';

/** The API's limits (`BorrowerRequest`). */
const NAME_MAX = 150;
const PHONE_MAX = 20;
const NOTES_MAX = 500;

/** The active rows, and the borrower's own one when it is stopped or the list has not come: it can always be saved again. */
function optionsWith(rows: readonly { readonly id: string; readonly nameAr: string }[], own: FieldOption | null): readonly FieldOption[] {
  const options = rows.map((r) => ({ value: r.id, label: r.nameAr }));
  return !own || options.some((o) => o.value === own.value) ? options : [own, ...options];
}

/**
 * «تعديل المستفيد»: one loan borrower in the side window, opened over the loans dashboard, the loan's window and the new
 * loan's by a holder of `Finance.Loans.Manage`. `GET /borrowers/{id}`, `PUT /borrowers/{id}` (the fields of a new loan's
 * new borrower; `familyId` goes back as it was read) and `POST /borrowers/{id}/status`.
 * - `saved`: the borrower changed, by a save or by «إيقاف» / «تفعيل»: the opener reads its data again. A save also emits
 *   `closed`; a change of status leaves the window open with everything typed.
 * - Closing with unsaved changes asks «تجاهل التغييرات؟» in the footer, like the finance create windows (`ams-quick-create`).
 */
@Component({
  selector: 'app-borrower-edit',
  imports: [AmsButton, AmsConfirmDialog, AmsDrawer, AmsField, AmsLoadError, AmsLoading, AmsPill],
  // On the loan's own page this is still a window over it, never a part of the page.
  providers: [{ provide: AMS_DRAWER_PAGE, useValue: null }],
  templateUrl: './borrower-edit.html',
  styleUrls: ['../../shared/finance.scss', './borrower-edit.scss'],
  host: { style: 'display: contents' },
})
export class BorrowerEdit {
  private readonly api = inject(BorrowersApiService);
  private readonly store = inject(LoanSetupStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);

  /** The borrower to edit; null = closed. */
  readonly borrowerId = input<string | null>(null);
  readonly closed = output<void>();
  readonly saved = output<void>();

  private readonly stopDialog = viewChild.required(AmsConfirmDialog);
  private readonly nidField = viewChild('nidField', { read: ElementRef });

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly nidTaken = signal<string | null>(null);
  protected readonly confirmingDiscard = signal(false);

  protected readonly detail = safeHttpResource<BorrowerDetail>(() => (this.borrowerId() ? `/api/finance/borrowers/${this.borrowerId()}` : undefined));
  protected readonly loadError = computed(() => {
    const e = this.detail.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });
  /** The borrower as last read or saved; null while it loads. */
  protected readonly borrower = signal<BorrowerItem | null>(null);

  // ─── the fields ─────────────────────────────────────────────────────────────────────────────
  protected readonly name = signal('');
  protected readonly nid = signal('');
  protected readonly phone = signal('');
  protected readonly center = signal<string | null>(null);
  protected readonly village = signal<string | null>(null);
  protected readonly notes = signal('');

  private readonly typed = computed(() => ({
    fullName: this.name().trim(),
    nationalId: this.nid().trim(),
    phone: this.phone().trim() || null,
    centerId: this.center(),
    villageId: this.village(),
    notes: this.notes().trim() || null,
  }));
  /** `typed` as it stood when the borrower was read. */
  private readonly blank = signal('');
  protected readonly changed = computed(() => !!this.borrower() && JSON.stringify(this.typed()) !== this.blank());

  protected readonly nameMessage = computed(() => {
    const n = this.typed().fullName.length;
    return n === 0 ? 'أدخل الاسم.' : n > NAME_MAX ? `الاسم ${NAME_MAX} حرفًا على الأكثر (الآن ${n})` : '';
  });
  protected readonly nidMessage = computed(() => (this.typed().nationalId ? nationalIdMessage(this.nid()) : 'أدخل الرقم القومي.'));
  protected readonly phoneMessage = computed(() => {
    const n = this.typed().phone?.length ?? 0;
    return n > PHONE_MAX ? `التليفون ${PHONE_MAX} رقمًا على الأكثر (الآن ${n})` : '';
  });
  protected readonly notesMessage = computed(() => {
    const n = this.typed().notes?.length ?? 0;
    return n > NOTES_MAX ? `الملاحظات ${NOTES_MAX} حرف على الأكثر (الآن ${n})` : '';
  });
  private readonly valid = computed(
    () => !this.nameMessage() && isNationalId(this.nid()) && !this.phoneMessage() && !this.notesMessage() && !!this.center() && !!this.village(),
  );
  protected readonly canSave = computed(() => this.canManage() && !this.busy() && this.changed() && this.valid());

  // ─── the centre and its villages ────────────────────────────────────────────────────────────
  protected readonly placesFailed = signal(false);
  protected readonly centerOptions = computed(() => {
    const b = this.borrower();
    return optionsWith(this.store.activeCenters(), b && { value: b.centerId, label: b.centerNameAr });
  });
  protected readonly villageOptions = computed(() => {
    const b = this.borrower();
    const center = this.center();
    if (!center) return [];
    return optionsWith(this.store.villagesOf(center, true), b?.centerId === center ? { value: b.villageId, label: b.villageNameAr } : null);
  });

  protected setCenter(value: string | null): void {
    this.center.set(value);
    this.village.set(null);
  }

  protected loadPlaces(): void {
    this.placesFailed.set(false);
    this.store.ensureLoaded().catch(() => this.placesFailed.set(true));
  }

  constructor() {
    useTypedWork(() => this.changed());
    effect(() => {
      const id = this.borrowerId();
      untracked(() => {
        this.borrower.set(null);
        this.error.set(null);
        this.nidTaken.set(null);
        this.confirmingDiscard.set(false);
        if (id) this.loadPlaces();
      });
    });
    effect(() => {
      const read = safeValue(this.detail);
      untracked(() => {
        if (read && read.borrower.id === this.borrowerId()) this.fill(read.borrower);
      });
    });
  }

  private fill(b: BorrowerItem): void {
    this.name.set(b.fullName);
    this.nid.set(b.nationalId);
    this.phone.set(b.phone ?? '');
    this.center.set(b.centerId);
    this.village.set(b.villageId);
    this.notes.set(b.notes ?? '');
    this.blank.set(JSON.stringify(this.typed()));
    this.borrower.set(b);
  }

  // ─── saving ─────────────────────────────────────────────────────────────────────────────────
  protected async save(): Promise<void> {
    const b = this.borrower();
    const { centerId, villageId, ...rest } = this.typed();
    if (!b || !this.canSave() || !centerId || !villageId) return;
    this.busy.set(true);
    this.error.set(null);
    this.nidTaken.set(null);
    try {
      await firstValueFrom(this.api.update(b.id, { ...rest, centerId, villageId, familyId: b.familyId }));
    } catch (error: unknown) {
      const message = loanErrorMessage(error, this.errorDisplay);
      if (problemCode(error) === 'Loan.NationalIdTaken') {
        this.nidTaken.set(message);
        // The field may be out of sight above the footer's button: focus brings it, and its message, into view.
        afterNextRender(() => (this.nidField()?.nativeElement as HTMLElement | undefined)?.querySelector('input')?.focus(), { injector: this.injector });
      } else this.error.set(message);
      return;
    } finally {
      this.busy.set(false);
    }
    this.toast.show('حُفظت بيانات المستفيد', 'success');
    this.saved.emit();
    this.closed.emit();
  }

  /** «إيقاف» (asks first) / «تفعيل»: only the status changes here, so what is typed stays as it is. */
  protected async toggleActive(): Promise<void> {
    const b = this.borrower();
    if (!b || this.busy() || !this.canManage()) return;
    if (b.isActive) {
      const dialog = this.stopDialog();
      const agreed = await dialog.request();
      dialog.close();
      if (!agreed || this.borrower()?.id !== b.id) return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.setActive(b.id, !b.isActive));
      this.borrower.set({ ...b, isActive: !b.isActive });
      this.toast.show(b.isActive ? 'أُوقف المستفيد' : 'فُعّل المستفيد', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  // ─── closing ────────────────────────────────────────────────────────────────────────────────
  /** ✕, «إلغاء», Escape and the scrim: asks first when something is unsaved. */
  protected requestClose(): void {
    if (this.busy()) return;
    if (this.changed() && !this.confirmingDiscard()) this.confirmingDiscard.set(true);
    else this.closed.emit();
  }
}
