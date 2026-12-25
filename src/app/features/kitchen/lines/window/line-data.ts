import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { LineNamesStore } from '@data/kitchen/line-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { enumLabel } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { LineStore } from './line-store';

interface Draft {
  readonly name: string;
  readonly sponsor: string | null;
  readonly servings: number | null;
  readonly date: string | null;
  readonly version: string | null;
  readonly fund: string;
  readonly warehouse: string;
  readonly notes: string;
}
const PLAN = ['servings', 'date', 'version', 'fund', 'warehouse', 'notes'] as const;

/**
 * «بيانات البند», read and edited in place. The limits are the API's: the plan (servings, date, recipe version, fund,
 * warehouse, notes) while the line is a draft, the sponsor while it is open, the name always.
 */
@Component({
  selector: 'app-kitchen-line-data',
  imports: [AmsButton, AmsCard, AmsDate, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-card heading="بيانات البند" data-testid="line-data">
      @if (store.editing()) {
        <div class="formgrid">
          <ams-field label="اسم البند" hint="اتركه فارغًا ليظهر اسم الوجبة." [value]="draft().name" (valueChange)="set({ name: $event })" />
          @if (store.isOpen()) {
            <ams-supplier-lookup-picker label="الكفيل" hint="اتركه فارغًا لبند بلا كفيل." [search]="searchSuppliers" [selectedLabel]="sponsorLabel()" [value]="draft().sponsor" (valueChange)="set({ sponsor: $event })" />
          }
          @if (store.isDraft()) {
            <ams-field kind="number" label="عدد الحصص" [step]="1" [minValue]="1" [value]="draft().servings" (valueChange)="set({ servings: $event })" />
            <ams-field kind="date" label="التاريخ المخطط" [value]="draft().date" (valueChange)="set({ date: $event })" />
            @if (versionOptions().length) {
              <ams-field kind="select" label="نسخة الوصفة" [options]="versionOptions()" [value]="draft().version" (valueChange)="set({ version: $event })" />
            }
            <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="draft().fund" (valueChange)="set({ fund: $event || '' })" />
            <ams-field kind="select" label="مخزن المواد" [options]="warehouseOptions()" [value]="draft().warehouse" (valueChange)="set({ warehouse: $event || '' })" />
            <ams-field kind="textarea" label="ملاحظات (اختياري)" [value]="draft().notes" (valueChange)="set({ notes: $event })" />
          }
        </div>
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
        <div class="actions">
          <ams-button variant="primary" [disabled]="busy()" data-testid="line-data-save" (click)="save()">حفظ</ams-button>
          <ams-button [disabled]="busy()" (click)="store.editing.set(false)">إلغاء</ams-button>
        </div>
      } @else {
        @let l = store.line();
        <dl class="deflist">
          <dt>الوجبة</dt>
          <dd>{{ l?.mealNameAr ?? '—' }} · <span dir="ltr">{{ l?.recipeVersionCode ?? '—' }}</span></dd>
          <dt>الحصص المطلوبة</dt>
          <dd dir="ltr">{{ number(l?.plannedServings) }}</dd>
          <dt>تاريخ الإنتاج</dt>
          <dd><ams-date [value]="l?.plannedDate" /></dd>
          <dt>الكفيل</dt>
          <dd>{{ store.sponsorName(l?.sponsorSupplierId) }}</dd>
          <dt>الصندوق</dt>
          <dd>{{ l?.fundNameAr ?? 'صندوق المخزن' }}</dd>
          <dt>مخزن المواد</dt>
          <dd>{{ l?.warehouseNameAr ?? '—' }}</dd>
          <dt>ملاحظات</dt>
          <dd class="notes-text">{{ l?.notes || '—' }}</dd>
          @if (l?.closedReason && store.status() !== 'Cancelled') {
            <dt>سبب الإغلاق</dt>
            <dd>{{ l?.closedReason }}</dd>
          }
        </dl>
      }
    </ams-card>
  `,
  styleUrl: '../kitchen-page.scss',
  styles: `
    .formgrid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--s3); }
    .actions { margin-block-start: var(--s3); }
    .deflist dd { min-width: 0; overflow-wrap: anywhere; }
    .deflist dd[dir='ltr'] { text-align: end; }
  `,
})
export class LineData {
  protected readonly store = inject(LineStore);
  private readonly production = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly masters = inject(KitchenMastersApiService);
  private readonly lineNames = inject(LineNamesStore);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly number = number;
  protected readonly searchSuppliers = this.reference.searchSuppliers;

  /** What the line holds now; a save sends only what differs from it. */
  private readonly saved = computed<Draft>(() => {
    const l = this.store.line();
    return {
      name: l?.nameAr ?? '',
      sponsor: l?.sponsorSupplierId ?? null,
      servings: l?.plannedServings ?? null,
      date: l?.plannedDate ?? null,
      version: l?.recipeVersionId ?? null,
      fund: l?.fundId ?? '',
      warehouse: l?.warehouseId ?? '',
      notes: l?.notes ?? '',
    };
  });
  protected readonly draft = signal<Draft>(this.saved());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.store.editing()) return;
      this.draft.set(untracked(this.saved));
      this.error.set(null);
    });
  }

  protected set(change: Partial<Draft>): void {
    this.draft.update((d) => ({ ...d, ...change }));
  }
  protected readonly sponsorLabel = computed(() => {
    const id = this.draft().sponsor;
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });

  // ─── the choices of a draft ─────────────────────────────────────────────────────────────────
  private readonly planning = computed(() => this.store.editing() && this.store.isDraft());
  private readonly funds = safeRxResource({ params: () => this.planning() || undefined, stream: () => this.lookups.funds() });
  private readonly warehouses = safeRxResource({ params: () => this.planning() || undefined, stream: () => this.production.kitchenWarehouses() });
  private readonly meal = safeRxResource({
    params: () => (this.planning() && this.store.has(KitchenPermissions.Meals.View) ? this.store.line()?.mealId : undefined),
    stream: ({ params }) => this.masters.meal(params),
  });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'صندوق المخزن' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'المخزن الافتراضي للمطبخ' },
    ...(this.warehouses.value() ?? []).filter((w) => w.warehouseIsActive).map((w) => ({ value: w.warehouseId, label: w.warehouseNameAr ?? '—' })),
  ]);
  protected readonly versionOptions = computed<readonly FieldOption[]>(() =>
    (this.meal.value()?.versions ?? []).map((v) => ({ value: v.id, label: `${v.code} — ${enumLabel('recipeMode', v.mode)}${v.isCurrent ? ' (الحالية)' : ''}` })),
  );

  // ─── save ───────────────────────────────────────────────────────────────────────────────────
  protected async save(): Promise<void> {
    const id = this.store.id()!;
    const [d, was] = [this.draft(), this.saved()];
    const name = d.name.trim();
    const calls: (() => Observable<unknown>)[] = [];
    if (this.store.isDraft() && PLAN.some((k) => d[k] !== was[k])) {
      const { servings, date } = d;
      if (!servings || servings < 1 || !Number.isInteger(servings) || !date) return this.error.set('أدخل عدد حصص صحيحًا وتاريخًا.');
      const plan = { servings, plannedDate: date, recipeVersionId: d.version, fundId: d.fund || null, warehouseId: d.warehouse || null, setSources: true, notes: d.notes.trim() || null, setNotes: true };
      calls.push(() => this.production.updateLine(id, plan));
    }
    if (this.store.isOpen() && d.sponsor !== was.sponsor) calls.push(() => this.production.setLineSponsor(id, { sponsorSupplierId: d.sponsor }));
    if (name !== was.name) {
      if (name.length > 120) return this.error.set('اسم البند أطول من 120 حرفًا.');
      calls.push(() => this.production.renameLine(id, { nameAr: name || null }));
    }

    const here = this.store.calls.watch();
    this.busy.set(true);
    this.error.set(null);
    let done = 0;
    try {
      for (const call of calls) {
        await firstValueFrom(call(), { defaultValue: null });
        done++;
      }
      if (done) this.toast.show('حُفظت بيانات البند.', 'success');
      if (here()) this.store.editing.set(false);
    } catch (e) {
      const why = e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.';
      this.error.set(done ? `حُفظ بعض التعديلات، ولم يُحفظ الباقي: ${why}` : why);
    } finally {
      this.busy.set(false);
      if (done) {
        this.lineNames.forget(id);
        if (here()) this.store.reload();
      }
    }
  }
}
