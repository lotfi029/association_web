import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import type { SupplierTypeItem, SupplierTypeRuleItem } from '@data/suppliers/models/supplier.model';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsOrderCell, swapOrders } from '@ui/order-cell/order-cell';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * PNK: «أنواع الموردين» - the supplier type table (`/api/suppliers/types`, inactive included) and the rules that say
 * which types each place accepts (`/api/suppliers/type-rules`). The code is the server's; a type is deactivated, never
 * deleted. Read with `Suppliers.View`, every write `Suppliers.Update`.
 */
@Component({
  selector: 'app-supplier-types-tab',
  imports: [AmsButton, AmsCard, AmsDialog, AmsField, AmsOrderCell, AmsPill, AmsQuickCreate],
  template: `
    <div class="pagehead">
      <div>
        <h1>أنواع الموردين</h1>
        <p>الأنواع التي يُختار منها عند إضافة مورد أو كفيل، والقواعد التي تحدد أين يُقبل كل نوع.</p>
      </div>
      @if (canEdit()) {
        <div class="pagehead__actions">
          <ams-button variant="primary" data-testid="stype-new" (click)="openForm(null)">نوع جديد</ams-button>
        </div>
      }
    </div>

    <ams-card heading="الأنواع">
      @if (types.isLoading() && !types.hasValue()) {
        <p class="note">جارٍ التحميل…</p>
      } @else if (types.error()) {
        <p class="note" role="alert">
          تعذّر تحميل الأنواع.
          <ams-button size="sm" (click)="types.reload()">إعادة المحاولة</ams-button>
        </p>
      } @else {
        <div class="rows">
          @for (t of rows(); track t.id; let i = $index) {
            <div class="row" data-testid="stype-row">
              <ams-order-cell
                [order]="t.sortOrder"
                [index]="i"
                [count]="rows().length"
                [canEdit]="canEdit()"
                [busy]="reordering()"
                (moved)="move(i, $event)"
              />
              <div class="main">
                <b>{{ t.nameAr }}</b>
                <span class="code" dir="ltr">{{ t.code }}</span>
              </div>
              <div class="end">
                <span class="count">{{ t.supplierCount }} مورد</span>
                @for (f of t.allowedFor; track f) {
                  <ams-pill variant="neutral">{{ featureName(f) }}</ams-pill>
                }
                <ams-pill [variant]="t.isActive ? 'success' : 'archived'">{{ t.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
                @if (canEdit()) {
                  <ams-button variant="ghost" size="sm" (click)="openForm(t)">تعديل</ams-button>
                  <ams-button variant="ghost" size="sm" [disabled]="busyId() === t.id" (click)="toggle(t)">
                    {{ t.isActive ? 'إلغاء التفعيل' : 'تفعيل' }}
                  </ams-button>
                }
              </div>
            </div>
          } @empty {
            <p class="note">لا توجد أنواع.</p>
          }
        </div>
      }
    </ams-card>

    <ams-card heading="قواعد الأنواع">
      <p class="note">اختر الأنواع المقبولة في كل مكان. لا بد من نوع واحد على الأقل.</p>
      @if (rules.error()) {
        <p class="note" role="alert">
          تعذّر تحميل القواعد.
          <ams-button size="sm" (click)="rules.reload()">إعادة المحاولة</ams-button>
        </p>
      } @else {
        <div class="rules">
          @for (r of ruleRows(); track r.feature) {
            <fieldset class="rule" data-testid="stype-rule">
              <legend>{{ r.nameAr }}</legend>
              <div class="checks">
                @for (t of activeTypes(); track t.id) {
                  <label class="check">
                    <input
                      type="checkbox"
                      [disabled]="!canEdit() || ruleBusy() === r.feature"
                      [checked]="picked(r.feature).has(t.id)"
                      (change)="togglePick(r.feature, t.id, $any($event.target).checked)"
                    />
                    {{ t.nameAr }}
                  </label>
                }
              </div>
              @if (ruleError()?.feature === r.feature) {
                <p class="inline-error" role="alert" data-testid="stype-rule-error">{{ ruleError()!.text }}</p>
                @if (ruleError()!.numbers.length > 20) {
                  <ams-button size="sm" variant="ghost" data-testid="stype-rule-all" (click)="allOpen.set(true)">عرض الكل ({{ ruleError()!.numbers.length }})</ams-button>
                }
              }
              @if (canEdit() && dirty(r)) {
                <div class="rule__actions">
                  <ams-button size="sm" variant="primary" [disabled]="ruleBusy() === r.feature" (click)="saveRule(r)">
                    حفظ
                  </ams-button>
                  <ams-button size="sm" variant="ghost" (click)="resetRule(r)">تجاهل</ams-button>
                </div>
              }
            </fieldset>
          }
        </div>
      }
    </ams-card>

    <!-- PTY close-out D: every number a SupplierType.RuleInUse refusal names (the message lists the first 20). -->
    <ams-dialog [(open)]="allOpen" title="مستخدَم في" [subtitle]="(ruleError()?.numbers?.length ?? 0) + ' رقمًا'" size="sm" [showSave]="false" cancelLabel="إغلاق" testId="stype-rule-all-window">
      <ul class="rule-numbers">
        @for (n of ruleError()?.numbers ?? []; track n) {
          <li dir="ltr">{{ n }}</li>
        }
      </ul>
    </ams-dialog>

    <ams-quick-create
      [title]="editing() ? 'تعديل النوع' : 'نوع جديد'"
      saveLabel="حفظ"
      [showMore]="false"
      [(open)]="formOpen"
      [busy]="saving()"
      testId="stype-form"
      (saved)="save()"
    >
      <ams-field label="اسم النوع" [value]="name()" (valueChange)="name.set($any($event) ?? '')" />
      @if (formError(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    :host { display: grid; gap: 16px; }
    .rule-numbers { margin: 0; padding: 0; list-style: none; display: grid; gap: var(--s1); max-height: 60vh; overflow-y: auto; }
    .rule-numbers li { padding: var(--s1) var(--s2); border-radius: var(--r-sm); background: var(--subsurface); font-family: var(--font-num); }
    .rows { display: grid; gap: 8px; }
    .row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; padding: 8px 0; border-bottom: 1px solid var(--border); }
    .row:last-child { border-bottom: 0; }
    .main { display: flex; flex-direction: column; gap: 2px; flex: 1 1 180px; min-width: 0; }
    .code, .count, .note { color: var(--text-2); font-size: 13px; }
    .end { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .rules { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
    .rule { border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px 12px; margin: 0; min-width: 0; }
    .rule legend { font-weight: 700; padding: 0 4px; }
    .checks { display: flex; flex-wrap: wrap; gap: 8px 16px; }
    .check { display: flex; align-items: center; gap: 6px; }
    .rule__actions { display: flex; gap: 8px; margin-top: 8px; }
    .inline-error { color: var(--danger); margin: 8px 0 0; }
  `,
})
export class SupplierTypesTab {
  private readonly api = inject(SuppliersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly canEdit = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Update));

  protected readonly types = safeRxResource({ stream: () => this.api.types(true) });
  protected readonly rules = safeRxResource({ stream: () => this.api.typeRules() });

  protected readonly rows = computed<readonly SupplierTypeItem[]>(() =>
    [...(this.types.value() ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.nameAr.localeCompare(b.nameAr, 'ar')),
  );
  protected readonly activeTypes = computed(() => this.rows().filter((t) => t.isActive));
  protected readonly ruleRows = computed<readonly SupplierTypeRuleItem[]>(() => this.rules.value() ?? []);

  /** The unsaved picks per feature; reset from the server's rules on every load. */
  private readonly picks = signal<Record<string, ReadonlySet<string>>>({});

  constructor() {
    effect(() => {
      const next: Record<string, ReadonlySet<string>> = {};
      for (const r of this.ruleRows()) next[r.feature] = new Set(r.supplierTypeIds);
      this.picks.set(next);
    });
  }

  protected readonly formOpen = signal(false);
  protected readonly editing = signal<SupplierTypeItem | null>(null);
  protected readonly name = signal('');
  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly busyId = signal<string | null>(null);
  protected readonly reordering = signal(false);
  protected readonly ruleBusy = signal<string | null>(null);

  protected featureName(feature: string): string {
    return this.ruleRows().find((r) => r.feature === feature)?.nameAr ?? '—';
  }

  protected picked(feature: string): ReadonlySet<string> {
    return this.picks()[feature] ?? new Set<string>();
  }

  protected togglePick(feature: string, id: string, on: boolean): void {
    const next = new Set(this.picked(feature));
    if (on) next.add(id);
    else next.delete(id);
    this.picks.update((p) => ({ ...p, [feature]: next }));
  }

  protected dirty(r: SupplierTypeRuleItem): boolean {
    const now = this.picked(r.feature);
    return now.size !== r.supplierTypeIds.length || r.supplierTypeIds.some((id) => !now.has(id));
  }

  protected resetRule(r: SupplierTypeRuleItem): void {
    this.picks.update((p) => ({ ...p, [r.feature]: new Set(r.supplierTypeIds) }));
    if (this.ruleError()?.feature === r.feature) this.ruleError.set(null);
  }

  /** PTY close-out D: a rule that would drop a type still in use (409 SupplierType.RuleInUse): the server's sentence under
   * that rule, and every number in a floating window («عرض الكل») when the sentence lists only the first 20. */
  protected readonly ruleError = signal<{ feature: string; text: string; numbers: readonly string[] } | null>(null);
  protected readonly allOpen = signal(false);

  protected async saveRule(r: SupplierTypeRuleItem): Promise<void> {
    const ids = [...this.picked(r.feature)];
    if (ids.length === 0) {
      this.toast.show('اختر نوعًا واحدًا على الأقل.', 'danger');
      return;
    }
    this.ruleBusy.set(r.feature);
    try {
      await firstValueFrom(this.api.setTypeRule(r.feature, ids));
      if (this.ruleError()?.feature === r.feature) this.ruleError.set(null);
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

  private text(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'حدث خطأ.';
  }
}
