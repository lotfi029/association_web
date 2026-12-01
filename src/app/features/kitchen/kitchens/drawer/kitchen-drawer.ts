import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchensApiService } from '@data/kitchen/kitchens-api.service';
import type { KitchenStaffItem, KitchenSummary, UpdateKitchenRequest } from '@data/kitchen/models/kitchen.model';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsTabs, type TabItem } from '@ui/tabs/tabs';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsDate } from '@ui/date/date';
import { safeHttpResource } from '@util/safe-resource';
import { KitchenDeleteDialog } from '../../shared/kitchen-delete-dialog';

const INFO_TAB: TabItem = { id: 'info', label: 'البيانات' };
const STAFF_TAB: TabItem = { id: 'staff', label: 'الطاقم' };

interface InfoFormModel {
  nameAr: string;
  location: string;
}

/** M6 — the kitchen drawer (prototype `vKitchens`'s row detail). "الطاقم" is the staff assign/remove
 * pattern, mirroring `WarehouseDrawer`'s own keepers tab exactly. */
@Component({
  selector: 'app-kitchen-drawer',
  imports: [AmsDate, AmsButton, AmsDialog, AmsTabs, AmsEntityPicker, AmsField, AmsPill, KitchenDeleteDialog],
  templateUrl: './kitchen-drawer.html',
  styleUrl: './kitchen-drawer.scss',
})
export class KitchenDrawer {
  private readonly api = inject(KitchensApiService);
  private readonly scopeStore = inject(ScopeStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;

  readonly kitchenId = input.required<string | null>();
  /** The row itself, from the list page's own already-loaded data — the drawer staleness
   * anti-pattern this session already fixed once for `WarehouseDrawer`/`ProductDrawer`. */
  readonly kitchen = input.required<KitchenSummary | null>();
  /** W1 (M9.5 G10): true once the list behind `kitchen` has loaded — then a null `kitchen` means the `?open` id is
   * unknown (or outside the caller's scope), and the drawer says «غير موجود» instead of loading forever. */
  readonly listLoaded = input(false);
  readonly closed = output<void>();
  readonly saved = output<void>();

  /** M9 F8/R13: the "الطاقم" tab (and the fetch behind it, below) only for a caller who holds
   * `AssignStaff` — see `WarehouseDrawer`'s identical comment (Inventory side). */
  protected readonly tabs = computed<readonly TabItem[]>(() =>
    this.permissions.has(KitchenPermissions.Kitchens.AssignStaff) ? [INFO_TAB, STAFF_TAB] : [INFO_TAB],
  );
  protected readonly activeTabId = signal('info');
  /** K-R4 (setup A): the tab a kitchen card's button opens on («الطاقم»); a tab the caller can't see falls back to info. */
  readonly startTab = input<string | null>(null);
  private readonly applyStartTab = effect(() => {
    const id = this.kitchenId();
    const want = this.startTab();
    if (!id) return;
    untracked(() => this.activeTabId.set(want && this.tabs().some((t) => t.id === want) ? want : 'info'));
  });

  protected readonly detail = this.kitchen;

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({ nameAr: '', location: '' });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.detail();
    if (!d) return;
    this.infoForm.set({ nameAr: d.nameAr, location: d.location ?? '' });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.kitchenId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim()) {
      this.infoError.set('الاسم بالعربية حقل مطلوب.');
      return;
    }
    const request: UpdateKitchenRequest = { nameAr: f.nameAr.trim(), location: f.location.trim() || null };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  /** API RV4 (KIT-L1): a kitchen reopens only through a season - activating one with no Active season answers 409
   * `Season.NoActiveSeason`; the drawer then points to the seasons (activating a season reactivates the kitchen). */
  protected readonly needsSeason = signal(false);

  protected openSeasons(): void {
    void this.router.navigate(['/kitchen/setup'], { queryParams: { tab: 'seasons' } });
  }

  protected async toggleActive(): Promise<void> {
    const id = this.kitchenId();
    const d = this.detail();
    if (!id || !d) return;
    this.togglingActive.set(true);
    this.needsSeason.set(false);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم إلغاء تفعيل المطبخ.' : 'تم تفعيل المطبخ.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      if (hasCode(error, 'Season.NoActiveSeason')) {
        this.needsSeason.set(true);
        return;
      }
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── delete (KW8: Admin, `Kitchen.Delete.Kitchen`) ─────────────────────────────────────────
  protected readonly canDelete = computed(() => KitchenDeleteDialog.allowed(this.permissions, 'kitchen'));
  private readonly deleteDialog = viewChild<KitchenDeleteDialog>('kitchenDelete');

  protected startDelete(): void {
    void this.deleteDialog()?.start();
  }

  protected onDeleted(): void {
    this.scopeStore.invalidateKitchenScope();
    this.saved.emit();
    this.onClose();
  }

  // ─── staff tab ────────────────────────────────────────────────────────────────────────────
  protected readonly staff = safeHttpResource<readonly KitchenStaffItem[]>(() => {
    const id = this.kitchenId();
    const canView = this.permissions.has(KitchenPermissions.Kitchens.AssignStaff);
    return id && canView && this.activeTabId() === 'staff' ? `/api/kitchens/${id}/staff` : undefined;
  });

  protected readonly candidateOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly candidateSearching = signal(false);
  protected readonly pickedCandidateId = signal<string | null>(null);
  protected readonly pickedCandidateLabel = signal<string | null>(null);
  protected readonly assigning = signal(false);
  protected readonly removingEmployeeId = signal<string | null>(null);
  protected readonly staffError = signal<string | null>(null);

  protected onCandidateSearch(search: string): void {
    this.candidateSearching.set(true);
    firstValueFrom(this.api.staffCandidates(search)).then(
      (rows) => {
        this.candidateOptions.set(rows.map((r) => ({ id: r.id, label: `${r.fullNameAr} (${r.employeeNumber})`, disabled: !r.isActive })));
        this.candidateSearching.set(false);
      },
      () => this.candidateSearching.set(false),
    );
  }

  protected onCandidatePicked(id: string | null): void {
    this.pickedCandidateId.set(id);
    this.pickedCandidateLabel.set(id ? (this.candidateOptions().find((o) => o.id === id)?.label ?? null) : null);
  }

  protected async assignStaff(): Promise<void> {
    const kitchenId = this.kitchenId();
    const employeeId = this.pickedCandidateId();
    if (!kitchenId || !employeeId) return;
    this.assigning.set(true);
    this.staffError.set(null);
    try {
      await firstValueFrom(this.api.assignStaff(kitchenId, employeeId));
      this.toast.show('تم إسناد عضو الطاقم.', 'success');
      this.pickedCandidateId.set(null);
      this.pickedCandidateLabel.set(null);
      this.candidateOptions.set([]);
      this.staff.reload();
      this.scopeStore.invalidateKitchenScope();
      this.saved.emit();
    } catch (error: unknown) {
      this.staffError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.assigning.set(false);
    }
  }

  protected async removeStaff(employeeId: string): Promise<void> {
    const kitchenId = this.kitchenId();
    if (!kitchenId) return;
    this.removingEmployeeId.set(employeeId);
    this.staffError.set(null);
    try {
      await firstValueFrom(this.api.removeStaff(kitchenId, employeeId));
      this.toast.show('تمت إزالة عضو الطاقم.', 'success');
      this.staff.reload();
      this.scopeStore.invalidateKitchenScope();
      this.saved.emit();
    } catch (error: unknown) {
      this.staffError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.removingEmployeeId.set(null);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.pickedCandidateId.set(null);
    this.pickedCandidateLabel.set(null);
    this.closed.emit();
  }
}
