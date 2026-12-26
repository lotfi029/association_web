import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { openOnNewParam } from '@core/router/new-param';
import { LoanSetupApiService } from '@data/finance/loan-setup-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { arabicIncludes } from '@util/arabic-normalize';
import { ToastBus } from '@util/toast-bus';
import { loanErrorMessage } from '../shared/loan-errors';

/** What the window names: a centre, or a village of `centerId`. A new one has no `id`; `saved` is the name it has now. */
type PlaceForm =
  | { readonly kind: 'center'; readonly id: string | null; readonly saved: string }
  | { readonly kind: 'village'; readonly id: string | null; readonly centerId: string; readonly saved: string };

const NEW_CENTER: PlaceForm = { kind: 'center', id: null, saved: '' };

/**
 * «المراكز والقرى» of «إعدادات الحسابات» (`/finance/settings?tab=centers`): the centres, each with its villages. Reads
 * `Finance.Loans.View`; adding, renaming and stopping need `Finance.Loans.Setup`. `?new=1` («ابدأ هنا»: a centre with a
 * village) opens the form of what is missing: a village when an active centre has none, else a centre.
 */
@Component({
  selector: 'app-loan-places-section',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPill, AmsQuickCreate],
  templateUrl: './loan-places-section.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './setup-section.scss'],
})
export class LoanPlacesSection implements AsksBeforeLeaving {
  private readonly api = inject(LoanSetupApiService);
  protected readonly store = inject(LoanSetupStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canSetup = computed(() => this.permissions.has(FinancePermissions.Loans.Setup));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly search = signal('');
  /** A centre found by its own name keeps all its villages; one found by a village shows only the villages found. */
  protected readonly places = computed(() => {
    const q = this.search().trim();
    return this.store.centers().flatMap((c) => {
      const villages = this.store.villagesOf(c.id);
      if (!q || arabicIncludes(c.nameAr, q)) return [{ ...c, villages }];
      const found = villages.filter((v) => arabicIncludes(v.nameAr, q));
      return found.length ? [{ ...c, villages: found }] : [];
    });
  });

  protected readonly failed = signal(false);
  protected load(): void {
    this.failed.set(false);
    this.store.ensureLoaded().catch(() => this.failed.set(true));
  }

  // ─── the window ────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly form = signal<PlaceForm>(NEW_CENTER);
  protected readonly name = signal('');
  protected readonly typed = computed(() => this.name().trim() !== this.form().saved);
  protected readonly formError = signal<string | null>(null);
  protected readonly nameLabel = computed(() => (this.form().kind === 'center' ? 'اسم المركز' : 'اسم القرية'));
  protected readonly title = computed(() => {
    const f = this.form();
    if (f.kind === 'center') return f.id ? 'تعديل المركز' : 'مركز جديد';
    return f.id ? 'تعديل القرية' : `قرية جديدة في ${this.store.centers().find((c) => c.id === f.centerId)?.nameAr ?? '—'}`;
  });

  protected newCenter(): void {
    this.openForm(NEW_CENTER);
  }

  protected openForm(form: PlaceForm): void {
    this.form.set(form);
    this.name.set(form.saved);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const f = this.form();
    const name = this.name().trim();
    if (!name) return this.formError.set(`${this.nameLabel()} مطلوب.`);
    const call = (): Promise<unknown> => {
      if (f.kind === 'center') return firstValueFrom<unknown>(f.id ? this.api.updateCenter(f.id, name) : this.api.createCenter(name));
      return firstValueFrom<unknown>(f.id ? this.api.updateVillage(f.id, f.centerId, name) : this.api.createVillage(f.centerId, name));
    };
    const added = f.kind === 'center' ? 'أُضيف المركز' : 'أُضيفت القرية';
    const refused = await this.write(call, f.id ? 'حُفظ الاسم' : added);
    this.formError.set(refused);
    if (!refused) this.formOpen.set(false);
  }

  protected async toggle(kind: PlaceForm['kind'], id: string, isActive: boolean): Promise<void> {
    const call = () => firstValueFrom(kind === 'center' ? this.api.setCenterActive(id, !isActive) : this.api.setVillageActive(id, !isActive));
    this.error.set(null);
    this.error.set(await this.write(call, isActive ? 'أُوقف' : 'فُعّل'));
  }

  /** One write, then the lists again. Returns why it was refused, or null. */
  private async write(call: () => Promise<unknown>, done: string): Promise<string | null> {
    this.busy.set(true);
    try {
      await call();
    } catch (error: unknown) {
      return loanErrorMessage(error, this.errorDisplay);
    } finally {
      this.busy.set(false);
    }
    this.toast.show(done, 'success');
    this.store.reload().catch(() => this.failed.set(true));
    return null;
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.busy(), changed: this.formOpen() && this.typed() });
  }

  constructor() {
    this.load();
    openOnNewParam(
      () => this.canSetup(),
      () => this.store.loaded(),
      () => {
        const waits = this.store.activeCenters().find((c) => this.store.villagesOf(c.id, true).length === 0);
        this.openForm(waits ? { kind: 'village', id: null, centerId: waits.id, saved: '' } : NEW_CENTER);
      },
    );
  }
}
