import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import type { SupplierTypeItem, SupplierTypeRuleItem } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'النوع', stackRole: 'main' },
  { key: 'order', label: 'الترتيب', numeric: true },
  { key: 'suppliers', label: 'الموردون', numeric: true },
  { key: 'accepted', label: 'يُقبل في' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const ACTIONS: TableColumn = { key: 'actions', label: 'إجراءات', stackRole: 'action' };

/**
 * PNK: «أنواع الموردين» - the supplier type table (`/api/suppliers/types`, inactive included) and the rules that say
 * which types each place accepts (`/api/suppliers/type-rules`). The code is the server's; a type is deactivated, never
 * deleted. Read with `Suppliers.View`, every write `Suppliers.Update`.
 */
@Component({
  selector: 'app-supplier-types-tab',
  imports: [
    AmsButton,
    AmsCard,
    AmsCellTemplateDirective,
    AmsDialog,
    AmsField,
    AmsLeaveConfirm,
    AmsListFrame,
    AmsLoadError,
    AmsLoading,
    AmsOrderCell,
    AmsPageFrame,
    AmsPill,
    AmsQuickCreate,
    AmsTable,
  ],
  templateUrl: './supplier-types-tab.html',
  styleUrl: './supplier-types-tab.scss',
})
export class SupplierTypesTab implements AsksBeforeLeaving {
  private readonly api = inject(SuppliersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly checkedOf = checkedOf;
  protected readonly canEdit = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Update));
  protected readonly columns = computed(() => (this.canEdit() ? [...COLUMNS, ACTIONS] : COLUMNS));

  protected readonly types = safeRxResource({ stream: () => this.api.types(true) });
  protected readonly rules = safeRxResource({ stream: () => this.api.typeRules() });

  protected readonly rows = computed<readonly SupplierTypeItem[]>(() =>
    [...(this.types.value() ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar')),
  );
  protected readonly activeTypes = computed(() => this.rows().filter((t) => t.isActive));
  protected readonly ruleRows = computed<readonly SupplierTypeRuleItem[]>(() => this.rules.value() ?? []);
  private readonly places = computed(() => new Map<string, string>(this.ruleRows().map((r) => [r.feature, r.nameAr])));

  protected readonly rowId = (t: SupplierTypeItem): string => t.id;
  protected readonly cellText = (t: SupplierTypeItem, key: string): string => {
    switch (key) {
      case 'order':
        return String(t.sortOrder);
      case 'suppliers':
        return number(t.supplierCount);
      case 'accepted':
        return t.allowedFor.map((f) => this.places().get(f) ?? '—').join('، ') || '—';
      default:
        return t.nameAr;
    }
  };

  // ─── a type's window ─────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly formOpen = signal(false);
  protected readonly editing = signal<SupplierTypeItem | null>(null);
  protected readonly name = signal('');
  protected readonly typed = computed(() => this.name().trim() !== (this.editing()?.nameAr ?? ''));
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly reordering = signal(false);

  // ─── the rules ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly ruleBusy = signal<string | null>(null);
  /** What was picked and not saved, per rule: saving one keeps the others. */
  private readonly picks = signal<Readonly<Record<string, ReadonlySet<string>>>>({});

  protected picked(r: SupplierTypeRuleItem): ReadonlySet<string> {
    return this.picks()[r.feature] ?? new Set(r.supplierTypeIds);
  }

  protected togglePick(r: SupplierTypeRuleItem, id: string, on: boolean): void {
    const next = new Set(this.picked(r));
    if (on) next.add(id);
    else next.delete(id);
    this.picks.update((p) => ({ ...p, [r.feature]: next }));
  }

  protected dirty(r: SupplierTypeRuleItem): boolean {
    const now = this.picked(r);
    return now.size !== r.supplierTypeIds.length || r.supplierTypeIds.some((id) => !now.has(id));
  }

  protected resetRule(r: SupplierTypeRuleItem): void {
    this.picks.update((p) => Object.fromEntries(Object.entries(p).filter(([feature]) => feature !== r.feature)));
    if (this.ruleError()?.feature === r.feature) this.ruleError.set(null);
  }

  /** PTY close-out D: a rule that would drop a type still in use (409 SupplierType.RuleInUse): the server's sentence under
   * that rule, and every number in a floating window («عرض الكل») when the sentence lists only the first 20. */
  protected readonly ruleError = signal<{ feature: string; text: string; numbers: readonly string[] } | null>(null);
  protected readonly allOpen = signal(false);

  protected async saveRule(r: SupplierTypeRuleItem): Promise<void> {
    const ids = [...this.picked(r)];
    if (ids.length === 0) {
      this.toast.show('اختر نوعًا واحدًا على الأقل.', 'danger');
      return;
    }
    this.ruleBusy.set(r.feature);
    try {
      await firstValueFrom(this.api.setTypeRule(r.feature, ids));
      this.rules.value.update((rules) => rules?.map((x) => (x.feature === r.feature ? { ...x, supplierTypeIds: ids } : x)));
      this.resetRule(r);
      this.toast.show('حُفظت القاعدة.', 'success');
      this.rules.reload();
      this.types.reload();
    } catch (e) {
      const problem = e instanceof HttpErrorResponse ? (e.error as { title?: string; numbers?: unknown } | null) : null;
      if (problem?.title === 'SupplierType.RuleInUse') {
        const numbers = Array.isArray(problem.numbers) ? problem.numbers.filter((n): n is string => typeof n === 'string') : [];
        this.ruleError.set({ feature: r.feature, text: this.text(e), numbers });
      } else {
        this.toast.show(this.text(e), 'danger');
      }
    } finally {
      this.ruleBusy.set(null);
    }
  }

  protected openForm(t: SupplierTypeItem | null): void {
    this.editing.set(t);
    this.name.set(t?.nameAr ?? '');
    this.formError.set(null);
    this.formOpen.set(true);
  }

  protected async save(): Promise<void> {
    const nameAr = this.name().trim();
    if (!nameAr) {
      this.formError.set('اسم النوع مطلوب.');
      return;
    }
    const t = this.editing();
    this.saving.set(true);
    this.formError.set(null);
    try {
      if (t) await firstValueFrom(this.api.updateType(t.id, { nameAr, sortOrder: t.sortOrder }));
      else await firstValueFrom(this.api.createType({ nameAr }));
      this.toast.show(t ? 'حُفظ النوع.' : 'أُضيف النوع.', 'success');
      this.formOpen.set(false);
      this.types.reload();
    } catch (e) {
      this.formError.set(this.text(e));
    } finally {
      this.saving.set(false);
    }
  }

  protected async toggle(t: SupplierTypeItem): Promise<void> {
    this.busyId.set(t.id);
    try {
      await firstValueFrom(this.api.setTypeActive(t.id, !t.isActive));
      this.types.reload();
      this.rules.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.busyId.set(null);
    }
  }

  protected async move(index: number, delta: -1 | 1): Promise<void> {
    const body = swapOrders(this.rows(), index, delta);
    if (!body) return;
    this.reordering.set(true);
    try {
      await firstValueFrom(this.api.reorderTypes(body));
      this.types.reload();
    } catch (e) {
      this.toast.show(this.text(e), 'danger');
    } finally {
      this.reordering.set(false);
    }
  }

  // ─── leaving ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The route's `leaveGuard` asks here, about the rules and the open window. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.saving() || this.ruleBusy() !== null, changed: this.ruleRows().some((r) => this.dirty(r)) || (this.formOpen() && this.typed()) });
  }

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'حدث خطأ.';
  }
}
