import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { MealsApiService } from '@data/kitchen/meals-api.service';
import type { CreateMealCommand, MealSummary } from '@data/kitchen/models/meal.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { MealDrawer } from '../drawer/meal-drawer';
import { wholeNumberError } from '@util/quantity';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'nameAr', label: 'الاسم' },
  { key: 'sponsor', label: 'الراعي' },
  { key: 'yieldServings', label: 'عدد الحصص' },
  { key: 'shelfLifeHours', label: 'صلاحية العرض (ساعة)' },
  { key: 'isActive', label: 'الحالة' },
];

interface CreateFormModel {
  nameAr: string;
  yieldServings: number | null;
  shelfLifeHours: number | null;
  /** KS-W2 W6: optional — a supplier or donor record (any type). */
  sponsorSupplierId: string | null;
}

const EMPTY_FORM: CreateFormModel = { nameAr: '', yieldServings: null, shelfLifeHours: null, sponsorSupplierId: null };

/** M6 — `/kitchen/meals` (prototype `vMeals`, K3). Meal CRUD plus recipe ingredients, unscoped like
 * the kitchen catalogue itself. */
@Component({
  selector: 'app-meals-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsSupplierLookupPicker, AmsTable, AmsCellTemplateDirective, MealDrawer],
  templateUrl: './meals-list.html',
  styleUrl: './meals-list.scss',
})
export class MealsListPage {
  private readonly api = inject(MealsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly includeInactive = signal(false);
  /** KS-W2 W6: '' = every sponsor; otherwise `GET /api/meals?sponsorId=` narrows server-side. */
  protected readonly sponsorFilter = signal('');

  protected readonly meals = safeHttpResource<readonly MealSummary[]>(() => {
    const params: Record<string, string | boolean> = { includeInactive: this.includeInactive() };
    if (this.sponsorFilter()) params['sponsorId'] = this.sponsorFilter();
    return { url: '/api/meals', params };
  });
  protected readonly items = computed(() => this.meals.value() ?? []);

  /** KS-W2 W6: the sponsors seen on any loaded page of meals (accumulated, so narrowing to one sponsor
   * keeps the others selectable). Names come resolved server-side (`sponsorNameAr`). */
  private readonly knownSponsors = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly sponsorOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الرعاة' },
    ...[...this.knownSponsors().entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'ar'))
      .map(([value, label]) => ({ value, label })),
  ]);

  constructor() {
    effect(() => {
      const rows = this.meals.value() ?? [];
      untracked(() => {
        const next = new Map(this.knownSponsors());
        let changed = false;
        for (const row of rows) {
          if (row.sponsorSupplierId && row.sponsorNameAr && next.get(row.sponsorSupplierId) !== row.sponsorNameAr) {
            next.set(row.sponsorSupplierId, row.sponsorNameAr);
            changed = true;
          }
        }
        if (changed) this.knownSponsors.set(next);
      });
    });
    // The picked sponsor's name for the create form's chip (the lookup's `ids` mode for Kitchen roles).
    useResolvedNames(
      computed(() => {
        const id = this.createForm().sponsorSupplierId;
        return id ? [id] : [];
      }),
      'supplier',
    );
  }

  protected readonly rowId = (row: MealSummary) => row.id;
  protected readonly cellText = (row: MealSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'nameAr':
        return row.nameAr;
      case 'sponsor':
        return row.sponsorNameAr || '—';
      case 'yieldServings':
        return String(row.yieldServings);
      case 'shelfLifeHours':
        return String(row.shelfLifeHours);
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly createSponsorLabel = computed(() => {
    const id = this.createForm().sponsorSupplierId;
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.nameAr.trim() || !f.yieldServings || !f.shelfLifeHours) {
      this.createError.set('الاسم بالعربية وعدد الحصص وصلاحية العرض حقول مطلوبة.');
      return;
    }
    // W1 (M9.5 G5): yield and shelf life are whole numbers.
    const wholeError = wholeNumberError(f.yieldServings, { label: 'عدد الحصص' }) ?? wholeNumberError(f.shelfLifeHours, { label: 'صلاحية العرض' });
    if (wholeError) {
      this.createError.set(wholeError);
      return;
    }
    const command: CreateMealCommand = {
      nameAr: f.nameAr.trim(),
      yieldServings: f.yieldServings,
      shelfLifeHours: f.shelfLifeHours,
      sponsorSupplierId: f.sponsorSupplierId,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء الوجبة.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.meals.reload();
      this.referenceStore.invalidateAll();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onMealSaved(): void {
    this.meals.reload();
    // M9 F17: a meal name/status/recipe change must invalidate `ReferenceStore`'s own cache too.
    this.referenceStore.invalidateAll();
  }
}
