import { Component, computed, effect, inject, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { FinanceCategoriesApiService } from '@data/finance/finance-categories-api.service';
import type { CategoryAppliesTo, CategoryDirection, FinanceCategorySummary } from '@data/finance/models/category.model';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { activePill, financeErrorMessage, safeValue } from '../shared/finance-errors';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'name', label: 'البند', width: 240 },
  { key: 'parent', label: 'البند الأب', width: 160 },
  { key: 'appliesTo', label: 'ينطبق على' },
  { key: 'status', label: 'الحالة' },
];
const TABS: readonly DrawerTab[] = [{ id: 'info', label: 'البند' }];
const DIRECTIONS: readonly CategoryDirection[] = ['Income', 'Expense'];
const NEW_CATEGORY = { code: '', nameAr: '', direction: 'Expense' as CategoryDirection, appliesTo: 'AnyFund' as CategoryAppliesTo, parentId: '' };

/**
 * W8 (prototype v3.5 `vFCat`) — «بنود الإيرادات والمصروفات»: `GET /categories?direction&appliesTo&includeInactive=true`
 * (`Finance.Categories.View`), one card per direction, one under the other, «بند جديد» (`…Manage`: code, name, direction — fixed at create —,
 * applies-to, optional parent of the same direction) and a drawer (`?open=`) built from the list row (the
 * API has no `GET /categories/{id}`) with edit (name, applies-to, parent) and status (never for a
 * system category).
 */
@Component({
  selector: 'app-categories-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsDialog, AmsDrawer, AmsEmpty, AmsField, AmsLeaveConfirm, AmsListFrame, AmsPageFrame, AmsPill, AmsTable, AmsCellTemplateDirective],
  templateUrl: './categories-list.html',
  styleUrl: '../shared/finance.scss',
})
export class CategoriesListPage implements AsksBeforeLeaving {
  private readonly api = inject(FinanceCategoriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly financeNames = inject(FinanceNamesStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly FinancePermissions = FinancePermissions;
  protected readonly columns = COLUMNS;
  protected readonly tabs = TABS;
  protected readonly activePill = activePill;
  protected readonly enumLabel = enumLabel;
  protected readonly drawer = drawerParam();
  protected readonly directionOptions: readonly FieldOption[] = enumOptions('categoryDirection');
  protected readonly appliesToOptions: readonly FieldOption[] = enumOptions('categoryAppliesTo');
  protected readonly directionFilterOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('categoryDirection')];
  protected readonly appliesToFilterOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...enumOptions('categoryAppliesTo')];

  /** The «تصفية» side window. */
  protected readonly filtersOpen = signal(false);
  protected readonly directionFilter = signal('');
  protected readonly appliesToFilter = signal('');
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Categories.Manage));

  protected readonly categories = safeHttpResource<readonly FinanceCategorySummary[]>(() => {
    const params: Record<string, string | boolean> = { includeInactive: true };
    if (this.directionFilter()) params['direction'] = this.directionFilter();
    if (this.appliesToFilter()) params['appliesTo'] = this.appliesToFilter();
    return { url: '/api/finance/categories', params };
  });
  /** Every category, for parent names and the parent pickers (the filtered list may leave a parent out). */
  protected readonly all = safeHttpResource<readonly FinanceCategorySummary[]>(() => ({ url: '/api/finance/categories', params: { includeInactive: true } }));
  private readonly byId = computed(() => new Map((safeValue(this.all) ?? []).map((c) => [c.id, c])));
  protected readonly listError = computed(() => {
    const error = this.categories.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  protected readonly groups = computed(() => {
    const rows = safeValue(this.categories) ?? [];
    return DIRECTIONS.filter((d) => !this.directionFilter() || this.directionFilter() === d).map((direction) => ({
      direction,
      heading: direction === 'Income' ? 'بنود الإيرادات' : 'بنود المصروفات',
      rows: rows.filter((r) => r.direction === direction),
    }));
  });

  protected readonly rowCount = computed(() => this.groups().reduce((n, g) => n + g.rows.length, 0));

  protected readonly rowId = (row: FinanceCategorySummary) => row.id;
  protected readonly cellText = (row: FinanceCategorySummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'name':
        return row.nameAr;
      case 'parent':
        return this.parentName(row.parentId);
      case 'appliesTo':
        return enumLabel('categoryAppliesTo', row.appliesTo);
      case 'status':
        return activePill(row.isActive).label;
      default:
        return '';
    }
  };

  protected parentName(id: string | null): string {
    return id ? (this.byId().get(id)?.nameAr ?? '—') : '—';
  }

  /** Active categories of `direction` that may be a parent (not `exceptId` itself). */
  protected parentOptions(direction: CategoryDirection, exceptId: string | null = null): readonly FieldOption[] {
    return (safeValue(this.all) ?? [])
      .filter((c) => c.direction === direction && c.isActive && c.id !== exceptId)
      .map((c) => ({ value: c.id, label: c.nameAr }));
  }

  // ─── new category ─────────────────────────────────────────────────────────────────────────
  protected readonly showCreate = signal(false);
  protected readonly form = signal(NEW_CATEGORY);
  protected readonly createTyped = computed(() => JSON.stringify(this.form()) !== JSON.stringify(NEW_CATEGORY));
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected toggleCreate(): void {
    if (this.showCreate()) {
      this.showCreate.set(false);
      return;
    }
    this.form.set(NEW_CATEGORY);
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected setField(key: 'code' | 'nameAr' | 'direction' | 'appliesTo' | 'parentId', value: string): void {
    this.form.update((f) => ({ ...f, [key]: value, ...(key === 'direction' ? { parentId: '' } : {}) }));
  }

  protected async create(): Promise<void> {
    const f = this.form();
    if (!f.code.trim() || !f.nameAr.trim()) {
      this.createError.set('الكود والاسم مطلوبان.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.create({ code: f.code.trim(), nameAr: f.nameAr.trim(), direction: f.direction, appliesTo: f.appliesTo, parentId: f.parentId || null }),
      );
      this.toast.show('أُنشئ البند.', 'success');
      this.showCreate.set(false);
      this.reload();
      // Before the address changes: `mayLeave` keeps the page while a save runs.
      this.creating.set(false);
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.creating.set(false);
    }
  }

  // ─── drawer ───────────────────────────────────────────────────────────────────────────────
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.byId().get(id) ?? null) : null;
  });
  protected readonly drawerTitle = computed(() => this.selected()?.nameAr ?? (this.all.hasValue() && this.drawer.id() ? 'غير موجود' : ''));
  protected readonly activeTabId = signal('info');
  protected readonly editing = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly editForm = signal({ nameAr: '', appliesTo: 'AnyFund' as CategoryAppliesTo, parentId: '' });

  constructor() {
    effect(() => {
      this.drawer.id();
      untracked(() => {
        this.editing.set(false);
        this.error.set(null);
      });
    });
  }

  protected startEdit(c: FinanceCategorySummary): void {
    this.editForm.set({ nameAr: c.nameAr, appliesTo: c.appliesTo, parentId: c.parentId ?? '' });
    this.error.set(null);
    this.editing.set(true);
  }

  protected setEditField(key: 'nameAr' | 'appliesTo' | 'parentId', value: string): void {
    this.editForm.update((f) => ({ ...f, [key]: value }));
  }

  protected async save(c: FinanceCategorySummary): Promise<void> {
    const f = this.editForm();
    if (!f.nameAr.trim()) {
      this.error.set('الاسم مطلوب.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.update(c.id, { nameAr: f.nameAr.trim(), appliesTo: f.appliesTo, parentId: f.parentId || null }));
      this.toast.show('حُفظ البند.', 'success');
      this.editing.set(false);
    });
  }

  protected async toggleActive(c: FinanceCategorySummary): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.setActive(c.id, !c.isActive));
      this.toast.show(c.isActive ? 'عُطّل البند.' : 'فُعّل البند.', 'success');
    });
  }

  protected readonly editTyped = computed(() => {
    const c = this.selected();
    const f = this.editForm();
    return this.editing() && !!c && (f.nameAr !== c.nameAr || f.appliesTo !== c.appliesTo || f.parentId !== (c.parentId ?? ''));
  });
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. Closing an edit changes the address, so it asks too. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.creating() || this.busy(), changed: (this.showCreate() && this.createTyped()) || this.editTyped() });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.reload();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  private reload(): void {
    this.categories.reload();
    this.all.reload();
    this.financeNames.invalidate();
  }
}
