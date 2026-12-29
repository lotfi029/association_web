import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, effect, inject, input, output, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number, qty } from '@core/format/format';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { kitchenItemSearch } from '@data/kitchen/kitchen-item-search';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import type { RecipeIngredientItem, RecipeVersionSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { quantityError, wholeNumberError } from '@util/quantity';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/** What was typed over one item of the recipe; a missing part is as it is stored. */
interface RowDraft {
  readonly qty?: number | null;
  readonly uomId?: string;
  readonly notes?: string;
  readonly removed?: boolean;
}
/** What was typed over the version's own data. */
interface HeadDraft {
  readonly nameAr?: string;
  readonly mode?: string;
  readonly yieldServings?: number | null;
}
/** The item being added. */
interface NewItem {
  readonly id: string;
  readonly nameAr: string;
  readonly unitNameAr: string;
  readonly uomId: string | null;
}

const NOT_ALL_SAVED = 'لم يُحفظ كل شيء. السبب بجانب كل صنف.';

/**
 * One recipe version inside its meal (association_docs#95): its items as a table to read, or, `editable`, as rows to type in.
 * «حفظ الوصفة» (the window's button calls `save`) sends only what changed: the version's data, then each changed or removed
 * item, then an item left typed in the last row. These are separate calls, so a refused one keeps what was typed and says why
 * beside its row, while the others are saved.
 */
@Component({
  selector: 'app-meal-recipe',
  imports: [AmsTableCards, AmsButton, AmsEntityPicker, AmsField, AmsLoadError, AmsLoading, AmsPill],
  template: `
    @if (detail.hasValue()) {
      @if (editable()) {
        <div class="fields">
          <ams-field label="اسم النسخة" [value]="head().nameAr" (valueChange)="patchHead({ nameAr: $event ?? '' })" />
          <ams-field label="الكميات" kind="select" [options]="modes" [value]="head().mode" (valueChange)="patchHead({ mode: $event ?? 'PerMeal' })" />
          @if (perBatch()) {
            <ams-field label="حجم الدفعة (حصص)" kind="number" [step]="1" [minValue]="1" [error]="yieldError()" [value]="head().yieldServings" (valueChange)="patchHead({ yieldServings: $event })" />
          }
        </div>
        <div data-testid="recipe-rows">
          @for (r of rows(); track r.item.id) {
            <div class="row" [class.row--removed]="r.removed" role="group" [attr.aria-label]="name(r.item)" [attr.data-testid]="'recipe-row-' + r.item.id">
              <div class="row__text">
                <strong>{{ name(r.item) }}@if (r.item.isTemplate) { <ams-pill variant="neutral">قالب</ams-pill> }</strong>
                @if (r.removed) {
                  <span class="muted">يُزال عند حفظ الوصفة.</span>
                } @else if (!r.changed) {
                  <span class="muted">للحصة {{ perServing(r.item) }} · التكلفة {{ cost(r.item) }}</span>
                }
                @if (r.item.notes && openRow() !== r.item.id) {
                  <span class="muted">{{ r.item.notes }}</span>
                }
              </div>
              @if (!r.removed) {
                <ams-field class="row__qty" kind="number" [label]="qtyLabel(r.unit)" [step]="0.000001" [minValue]="0" [error]="errors()[r.item.id] ?? null" [value]="r.qty" (valueChange)="patchRow(r.item, { qty: $event })" />
              } @else if (errors()[r.item.id]) {
                <p class="refusal" role="alert">{{ errors()[r.item.id] }}</p>
              }
              @if (openRow() === r.item.id && !r.removed) {
                <div class="row__details fields">
                  <ams-field label="الوحدة" kind="select" [options]="unitsOf(r.item)" [value]="r.uomId" (valueChange)="patchRow(r.item, { uomId: $event ?? r.item.uomId })" />
                  <ams-field label="ملاحظة" [value]="r.notes" (valueChange)="patchRow(r.item, { notes: $event ?? '' })" />
                </div>
              }
              <div class="row__end">
                @if (!r.removed) {
                  <ams-button variant="ghost" [disabled]="busy()" (click)="toggleRow(r.item)">{{ openRow() === r.item.id ? 'إخفاء الوحدة والملاحظة' : 'الوحدة والملاحظة' }}</ams-button>
                }
                <ams-button variant="ghost" [disabled]="busy()" (click)="patchRow(r.item, { removed: !r.removed })">{{ r.removed ? 'تراجع' : 'إزالة' }}</ams-button>
              </div>
            </div>
          }
          <div class="row" role="group" aria-label="صنف جديد في الوصفة" data-testid="recipe-add">
            <!-- The picker keeps what was typed in it, so each item is found in a new one. -->
            @for (n of [adds()]; track n) {
              <ams-entity-picker
                class="row__who"
                label="صنف آخر"
                hint="ابحث بالاسم"
                [options]="products.options()"
                [loading]="products.searching()"
                [failure]="products.failure()"
                [value]="adding()?.id ?? null"
                [selectedLabel]="adding()?.nameAr ?? null"
                (searchChanged)="products.search($event)"
                (valueChange)="pick($event)"
              />
            }
            <ams-field class="row__qty" kind="number" [label]="qtyLabel(addUnit())" [step]="0.000001" [minValue]="0" [error]="addError()" [value]="addQty()" (valueChange)="addQty.set($event)" />
            @if (adding(); as a) {
              @if ((uoms()[a.id]?.length ?? 0) > 1) {
                <ams-field class="row__qty" label="الوحدة" kind="select" [options]="toOptions(uoms()[a.id])" [value]="a.uomId ?? ''" (valueChange)="adding.set({ id: a.id, nameAr: a.nameAr, unitNameAr: a.unitNameAr, uomId: $event })" />
              }
            }
            <ams-button [disabled]="busy()" (click)="add()" data-testid="kingredient-new">إضافة</ams-button>
          </div>
        </div>
      } @else if (rows().length) {
        <table amsCards class="lines ams-cards-phone" [class.marked]="marked()" data-testid="recipe-rows">
          <thead>
            <tr>
              <th scope="col">الصنف</th>
              @if (perBatch()) {
                <th scope="col" class="num">للدفعة</th>
              }
              <th scope="col" class="num">للحصة</th>
              <th scope="col" class="num">لكل 100 حصة</th>
              <th scope="col" class="num">التكلفة</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.item.id) {
              <tr>
                <th scope="row">
                  <div class="cell">
                    <strong><bdi class="mark-name">{{ name(r.item) }}</bdi>@if (r.item.isTemplate) { <span class="mark"><ams-pill variant="neutral">قالب</ams-pill></span> }</strong>
                    @if (r.item.notes) {
                      <span>{{ r.item.notes }}</span>
                    }
                  </div>
                </th>
                @if (perBatch()) {
                  <td class="num" data-label="للدفعة">{{ written(r.item) }}</td>
                }
                <td class="num" data-label="للحصة">
                  <div class="cell">
                    {{ perServing(r.item) }}
                    @if (!perBatch() && r.item.conversionFactor !== 1) {
                      <span>{{ written(r.item) }}</span>
                    }
                  </div>
                </td>
                <td class="num" data-label="لكل 100 حصة">{{ per100(r.item) }}</td>
                <td class="num" data-label="التكلفة">
                  <div class="cell">
                    {{ cost(r.item) }}
                    @if (canSeeCost() && r.item.costPerServing !== null) {
                      <span>{{ enumLabel('kitchenPriceSource', r.item.priceSource) }}</span>
                    }
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted">لا أصناف في هذه النسخة.</p>
      }

      <dl class="facts" data-testid="recipe-cost">
        <dt>تكلفة الحصة</dt>
        <dd>
          {{ money(detail.value()?.costPerServing) }}
          @if (canSeeCost() && detail.value()?.unpricedCount; as n) {
            <span class="muted">بلا سعر: {{ number(n) }}</span>
          }
        </dd>
        @if (version().mode === 'PerBatch') {
          <dt>تكلفة الدفعة</dt>
          <dd>{{ money(detail.value()?.costPerBatch) }}</dd>
        }
      </dl>
    } @else if (detail.isLoading()) {
      <ams-loading [compact]="true" />
    } @else if (detail.error()) {
      <ams-load-error [compact]="true" message="تعذّر تحميل الوصفة." (retried)="detail.reload()" />
    }
  `,
  styleUrl: './meal.scss',
  host: { class: 'recipe' },
})
export class MealRecipe {
  private readonly api = inject(KitchenMastersApiService);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly messages = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly version = input.required<RecipeVersionSummary>();
  /** Not frozen, and the person may change recipes. */
  readonly editable = input(false);
  readonly canSeeCost = input(false);
  /** A save was tried: the meal reads itself again. */
  readonly saved = output<void>();

  protected readonly enumLabel = enumLabel;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly modes = enumOptions('recipeMode');

  private readonly versionId = computed(() => this.version().id);
  protected readonly detail = safeRxResource({ params: () => this.versionId(), stream: ({ params }) => this.api.version(params) });

  // ─── what is typed ───────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly headDraft = signal<HeadDraft>({});
  private readonly drafts = signal<Readonly<Record<string, RowDraft>>>({});
  protected readonly errors = signal<Readonly<Record<string, string>>>({});
  protected readonly yieldError = signal<string | null>(null);
  /** The item whose unit and note are open. */
  protected readonly openRow = signal<string | null>(null);

  protected readonly head = computed(() => {
    const v = this.version();
    return { nameAr: v.nameAr, mode: v.mode, yieldServings: v.mode === 'PerBatch' ? v.yieldServings : null, ...(this.editable() ? this.headDraft() : {}) };
  });
  protected readonly perBatch = computed(() => this.head().mode === 'PerBatch');
  private readonly headChanged = computed(() => {
    const v = this.version();
    const h = this.head();
    return h.nameAr.trim() !== v.nameAr || h.mode !== v.mode || (this.perBatch() && h.yieldServings !== v.yieldServings);
  });
  protected readonly rows = computed(() =>
    (this.detail.value()?.ingredients ?? []).map((item) => {
      const d: RowDraft = this.editable() ? (this.drafts()[item.id] ?? {}) : {};
      const typed = { qty: d.qty === undefined ? item.qty : d.qty, uomId: d.uomId ?? item.uomId, notes: d.notes ?? item.notes ?? '', removed: d.removed ?? false };
      const changed = typed.removed || typed.qty !== item.qty || typed.uomId !== item.uomId || typed.notes.trim() !== (item.notes ?? '');
      return { item, ...typed, changed, unit: this.unitName(item, typed.uomId) };
    }),
  );
  /** One of the items is a template. */
  protected readonly marked = computed(() => this.rows().some((r) => r.item.isTemplate));
  /** Something typed is not saved. */
  readonly dirty = computed(() => this.editable() && (this.headChanged() || this.adding() !== null || this.addQty() !== null || this.rows().some((r) => r.changed)));

  /** The saves of the version on screen: one that runs on after another version was opened sends its own rows to its own
   * version, and says nothing here. */
  private readonly calls = new RecordCalls(this.versionId);
  private readonly destroyed = inject(DestroyRef);
  readonly saving = this.calls.busy;
  readonly busy = computed(() => this.saving() || this.detail.isLoading());
  /** Why the last save was refused, for the window to show beside its button. */
  readonly error = signal<string | null>(null);

  constructor() {
    // Another version: nothing typed in the one before follows it.
    effect(() => {
      this.versionId();
      this.discard();
    });
    // R1: the stock units' names come from the item reference (the API sends the item's name, not its unit's).
    effect(() => {
      const ids = (this.detail.value()?.ingredients ?? []).map((i) => i.itemId);
      if (ids.length) this.reference.resolveItems(ids);
    });
  }

  reload(): void {
    this.detail.reload();
  }

  private discard(): void {
    this.headDraft.set({});
    this.drafts.set({});
    this.errors.set({});
    this.yieldError.set(null);
    this.openRow.set(null);
    this.error.set(null);
    this.clearAdd();
  }

  protected patchHead(change: HeadDraft): void {
    this.headDraft.update((h) => ({ ...h, ...change }));
    this.yieldError.set(null);
  }

  protected patchRow(item: RecipeIngredientItem, change: RowDraft): void {
    this.drafts.update((all) => ({ ...all, [item.id]: { ...all[item.id], ...change } }));
    this.errors.update((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== item.id)));
  }

  // ─── words ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected name(i: RecipeIngredientItem): string {
    return i.itemNameAr ?? this.reference.items().get(i.itemId)?.nameAr ?? '—';
  }
  private stockUnit(i: RecipeIngredientItem): string {
    return this.reference.items().get(i.itemId)?.unitNameAr ?? '';
  }
  private unitName(i: RecipeIngredientItem, uomId: string): string {
    const known = this.uoms()[i.itemId]?.find((u) => u.uomId === uomId)?.nameAr ?? this.reference.units().get(uomId)?.nameAr;
    return known ?? (uomId === i.uomId && i.conversionFactor === 1 ? this.stockUnit(i) : '');
  }
  protected qtyLabel(unit: string): string {
    return `${this.perBatch() ? 'الكمية للدفعة' : 'الكمية للحصة'}${unit ? ` (${unit})` : ''}`;
  }
  /** The quantity as it was written, in its own unit. */
  protected written(i: RecipeIngredientItem): string {
    return qty(i.qty, this.unitName(i, i.uomId));
  }
  protected perServing(i: RecipeIngredientItem): string {
    return qty(i.perServingStockQty, this.stockUnit(i));
  }
  protected per100(i: RecipeIngredientItem): string {
    return qty(i.perServingStockQty * 100, this.stockUnit(i));
  }
  protected cost(i: RecipeIngredientItem): string {
    return this.canSeeCost() && i.costPerServing === null ? 'بلا سعر' : money(i.costPerServing);
  }

  // ─── units ───────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly uoms = signal<Readonly<Record<string, readonly ResolvableUom[]>>>({});

  protected toOptions(uoms: readonly ResolvableUom[]): readonly FieldOption[] {
    return uoms.map((u) => ({ value: u.uomId, label: u.source === 'Stock' ? `${u.nameAr} (وحدة المخزون)` : `${u.nameAr} (= ${number(u.factor)} من وحدة المخزون)` }));
  }
  /** The stored unit is offered even while the others are not in yet. */
  protected unitsOf(i: RecipeIngredientItem): readonly FieldOption[] {
    const known = this.toOptions(this.uoms()[i.itemId] ?? []);
    return known.some((o) => o.value === i.uomId) ? known : [{ value: i.uomId, label: this.unitName(i, i.uomId) || '—' }, ...known];
  }
  private async loadUoms(itemId: string): Promise<readonly ResolvableUom[]> {
    const known = this.uoms()[itemId];
    if (known) return known;
    try {
      const uoms = await firstValueFrom(this.itemsApi.uoms(itemId));
      this.uoms.update((all) => ({ ...all, [itemId]: uoms }));
      return uoms;
    } catch {
      return []; // the stock unit stays, and the next opening asks again
    }
  }
  protected toggleRow(i: RecipeIngredientItem): void {
    this.openRow.update((id) => (id === i.id ? null : i.id));
    if (this.openRow()) void this.loadUoms(i.itemId);
  }

  // ─── «صنف آخر» ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly adding = signal<NewItem | null>(null);
  protected readonly addQty = signal<number | null>(null);
  protected readonly addError = signal<string | null>(null);
  protected readonly adds = signal(0);
  protected readonly products = kitchenItemSearch();
  protected readonly addUnit = computed(() => {
    const a = this.adding();
    if (!a) return '';
    return this.uoms()[a.id]?.find((u) => u.uomId === a.uomId)?.nameAr ?? a.unitNameAr;
  });

  protected async pick(id: string | null): Promise<void> {
    const item = this.products.found().find((o) => o.id === id) ?? null;
    this.addError.set(null);
    this.adding.set(item && { id: item.id, nameAr: item.nameAr, unitNameAr: item.unitNameAr, uomId: item.stockUomId });
    if (item) await this.loadUoms(item.id);
  }

  private clearAdd(): void {
    this.adding.set(null);
    this.addQty.set(null);
    this.addError.set(null);
    this.products.clear();
    this.adds.update((n) => n + 1);
  }

  /** What is wrong with the row of the new item, or null. */
  private addWrong(): string | null {
    return this.adding() ? quantityError(this.addQty(), true) : 'اختر الصنف.';
  }

  /** The call that adds the item typed in the last row; null when there is none. */
  private addCall(): Observable<unknown> | null {
    const a = this.adding();
    return a && this.api.addIngredient(this.versionId(), { itemId: a.id, uomId: a.uomId, qty: this.addQty()!, notes: null });
  }
  private async sendAdd(call: Observable<unknown> | null, here: () => boolean): Promise<boolean> {
    if (!call) return true;
    const why = await this.send(call);
    if (here()) {
      if (why === null) this.clearAdd();
      else this.addError.set(why);
    }
    return why === null;
  }

  protected async add(): Promise<void> {
    if (this.busy()) return;
    const wrong = this.addWrong();
    this.addError.set(wrong);
    if (wrong) return;
    const call = this.addCall();
    await this.run(async (here) => {
      if (await this.sendAdd(call, here)) this.toast.show('أُضيف الصنف إلى الوصفة.', 'success');
    });
  }

  // ─── «حفظ الوصفة» ────────────────────────────────────────────────────────────────────────────────────────────────────
  async save(): Promise<void> {
    if (this.busy() || !this.dirty() || !this.valid()) return;
    // All of it is taken now: another version may be on screen before the last call is sent.
    const [version, h] = [this.versionId(), this.head()];
    const headCall = this.headChanged()
      ? this.api.updateVersion(version, { nameAr: h.nameAr.trim(), mode: h.mode, yieldServings: this.perBatch() ? h.yieldServings! : 1 })
      : null;
    const rowCalls = this.rows()
      .filter((r) => r.changed)
      .map((r): readonly [string, Observable<unknown>] => [
        r.item.id,
        r.removed
          ? this.api.removeIngredient(version, r.item.id)
          : this.api.updateIngredient(version, r.item.id, { uomId: r.uomId, qty: r.qty!, notes: r.notes.trim() || null }),
      ]);
    const addCall = this.addCall();
    await this.run(async (here) => {
      const why = headCall && (await this.send(headCall));
      // The items' quantities mean what the version's kind says, so without it nothing else is sent.
      if (why !== null) return here() ? this.error.set(why) : undefined;
      const refused: Record<string, string> = {};
      for (const [itemId, call] of rowCalls) {
        const said = await this.send(call);
        if (said !== null) refused[itemId] = said;
      }
      if (here()) this.errors.set(refused);
      const added = await this.sendAdd(addCall, here);
      const reasons = Object.values(refused);
      if (!reasons.length && added) this.toast.show('حُفظت الوصفة.', 'success');
      // The rows go when the version turns out to be frozen, so the reason is said here too.
      else if (here()) this.error.set([NOT_ALL_SAVED, ...new Set(reasons)].join(' '));
    });
  }

  /** Says what is wrong beside its field; nothing is sent until all of it is right. */
  private valid(): boolean {
    const wrong = this.rows().flatMap((r) => {
      const said = r.removed ? null : quantityError(r.qty, true);
      return said ? [[r.item.id, said] as const] : [];
    });
    this.errors.set(Object.fromEntries(wrong));
    this.addError.set(this.adding() || this.addQty() !== null ? this.addWrong() : null);
    this.yieldError.set(this.perBatch() && wholeNumberError(this.head().yieldServings) ? 'حجم الدفعة عدد صحيح أكبر من صفر.' : null);
    this.error.set(this.head().nameAr.trim() ? null : 'اسم النسخة مطلوب.');
    return !wrong.length && !this.addError() && !this.yieldError() && !this.error();
  }

  /** One call: null, or why it was refused. */
  private async send(call: Observable<unknown>): Promise<string | null> {
    try {
      await firstValueFrom(call);
      return null;
    } catch (e) {
      return e instanceof HttpErrorResponse ? this.messages.refusalFor(e) : 'تعذّر الحفظ.';
    }
  }

  /** The version is read again whatever the answers, because a lost answer may still have been done. */
  private async run(work: (here: () => boolean) => Promise<void>): Promise<void> {
    this.error.set(null);
    await this.calls.run(work);
    this.detail.reload();
    if (!this.destroyed.destroyed) this.saved.emit();
  }
}
