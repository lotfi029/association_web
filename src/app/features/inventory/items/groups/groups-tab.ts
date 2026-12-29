import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { ItemGroupsApiService } from '@data/inventory/item-groups-api.service';
import type { CategorySummary } from '@data/reference/models/master-data.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsOpener } from '@ui/opener/opener';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { CATEGORY_MAX_DEPTH, CategoryRow, categoryRows, parentChoices } from '@util/category-tree';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';

type GroupRow = CategoryRow<CategorySummary>;

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'القسم', stackRole: 'main' },
  { key: 'order', label: 'الترتيب', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

interface CategoryForm {
  /** null = a new category. */
  readonly id: string | null;
  readonly nameAr: string;
  readonly parentCategoryId: string;
}

/** INV3-W3: «الأقسام» — the item-group tree (`/api/inventory/item-groups`), up to 5 levels (`CATEGORY_MAX_DEPTH`, the
 * API's `ItemGroup.MaxDepth`, WC5). The CAT tree page, moved and re-pointed: one dialog adds and edits (name + parent);
 * the parent picker offers only parents the server would accept. An item may sit on any level. Gated
 * `Inventory.Categories.*` (the INV2 strings, D8). */
@Component({
  selector: 'app-item-groups-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsField, AmsLeaveConfirm, AmsListFrame, AmsOpener, AmsOrderCell, AmsPageFrame, AmsPill, AmsQuickCreate, AmsTable],
  templateUrl: './groups-tab.html',
  styleUrl: './groups-tab.scss',
})
export class ItemGroupsTab implements AsksBeforeLeaving {
  private readonly api = inject(ItemGroupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly maxDepth = CATEGORY_MAX_DEPTH;
  protected readonly canEdit = computed(() => this.permissions.has(InventoryPermissions.Categories.Update));
  protected readonly columns = computed(() => (this.canEdit() || this.permissions.has(InventoryPermissions.Categories.Create) ? [...COLUMNS, ACTIONS] : COLUMNS));
  protected readonly rowId = (r: GroupRow): string => r.category.id;
  protected readonly cellText = (r: GroupRow, key: string): string => (key === 'order' ? String(r.category.sortOrder ?? '—') : r.category.nameAr);

  protected readonly categories = safeRxResource({ stream: () => this.api.list(true) });
  protected readonly items = computed(() => this.categories.value() ?? []);
  private readonly allRows = computed(() => categoryRows(this.items()));

  /** Collapsed parents; everything is open at first. */
  protected readonly collapsed = signal<ReadonlySet<string>>(new Set());
  protected readonly rows = computed<readonly CategoryRow<CategorySummary>[]>(() => {
    const collapsed = this.collapsed();
    if (!collapsed.size) return this.allRows();
    const byId = new Map(this.items().map((c) => [c.id, c]));
    const hidden = (c: CategorySummary): boolean => {
      for (let p = c.parentCategoryId, i = 0; p && i <= CATEGORY_MAX_DEPTH; p = byId.get(p)?.parentCategoryId ?? null, i++) {
        if (collapsed.has(p)) return true;
      }
      return false;
    };
    return this.allRows().filter((r) => !hidden(r.category));
  });

  protected toggle(id: string): void {
    const next = new Set(this.collapsed());
    if (!next.delete(id)) next.add(id);
    this.collapsed.set(next);
  }

  // ─── add / edit ───────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly form = signal<CategoryForm>({ id: null, nameAr: '', parentCategoryId: '' });
  private readonly initial = signal<CategoryForm>({ id: null, nameAr: '', parentCategoryId: '' });
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly dirty = computed(() => {
    const f = this.form();
    const i = this.initial();
    return f.nameAr !== i.nameAr || f.parentCategoryId !== i.parentCategoryId;
  });

  protected readonly parentOptions = computed<readonly FieldOption[]>(() => parentChoices(this.items(), this.form().id).map((r) => ({ value: r.category.id, label: r.pathAr })));

  /** FW: a sub-category opens the window in its detailed view, so its parent shows. */
  protected readonly createDetailed = signal(false);
  protected openCreate(parentCategoryId = ''): void {
    this.start({ id: null, nameAr: '', parentCategoryId });
    this.createDetailed.set(!!parentCategoryId);
  }

  protected openEdit(c: CategorySummary): void {
    this.start({ id: c.id, nameAr: c.nameAr, parentCategoryId: c.parentCategoryId ?? '' });
  }

  private start(form: CategoryForm): void {
    this.initial.set(form);
    this.form.set(form);
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected patch(change: Partial<CategoryForm>): void {
    this.form.set({ ...this.form(), ...change });
  }

  protected async save(): Promise<void> {
    const f = this.form();
    if (!f.nameAr.trim()) {
      this.formError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const nameAr = f.nameAr.trim();
    const parentId = f.parentCategoryId || null;
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (f.id) {
        await firstValueFrom(this.api.update(f.id, nameAr, parentId));
        this.toast.show('تم حفظ القسم.', 'success');
      } else {
        await firstValueFrom(this.api.create(nameAr, parentId));
        this.toast.show('تمت إضافة القسم.', 'success');
      }
      this.formOpen.set(false);
      this.refresh();
    } catch (error: unknown) {
      this.formError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }

  // ─── activate / deactivate ────────────────────────────────────────────────────────────────
  protected readonly togglingId = signal<string | null>(null);

  // ─── J (D-7): display order among siblings ───
  protected readonly reordering = signal(false);
  private readonly siblingsOf = (parent: string | null) => this.items().filter((c) => c.parentCategoryId === parent);
  /** id → its place among its siblings (the order cell's index / count). */
  protected readonly place = computed(() => {
    const out = new Map<string, { index: number; count: number }>();
    for (const c of this.items()) {
      const sibs = this.siblingsOf(c.parentCategoryId);
      out.set(c.id, { index: sibs.findIndex((s) => s.id === c.id), count: sibs.length });
    }
    return out;
  });

  protected async move(category: CategorySummary, delta: -1 | 1): Promise<void> {
    const sibs = this.siblingsOf(category.parentCategoryId);
    const body = swapOrders(sibs, sibs.findIndex((s) => s.id === category.id), delta);
    if (!body) return;
    this.reordering.set(true);
    try {
      await firstValueFrom(this.api.reorder(body));
      this.categories.reload();
      this.referenceStore.invalidateCategories();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.reordering.set(false);
    }
  }

  protected async toggleActive(category: CategorySummary): Promise<void> {
    this.togglingId.set(category.id);
    try {
      await firstValueFrom(this.api.setActive(category.id, !category.isActive));
      this.refresh();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingId.set(null);
    }
  }

  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving(), changed: this.formOpen() && this.dirty() });
  }

  private refresh(): void {
    this.categories.reload();
    this.referenceStore.invalidateCategories(); // RVF: only what changed (invalidateAll reset the whole session mid-form)
  }
}
