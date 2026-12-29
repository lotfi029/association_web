import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, mayBeMade, NO_ANSWER, noAnswer } from '@core/errors/lost-answer';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { PurchaseOrderStore } from '@data/kitchen/purchase-order-stores';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import type { StoreSide } from '../store-side';
import { storeProductPicker, uomOptions } from './store-product-search';

/** The order that was written, and what is missing from it (null = nothing is). */
export interface NewOrderResult {
  readonly id: string;
  readonly notice: string | null;
}

interface NewLine {
  readonly productId: string;
  readonly nameAr: string;
  readonly quantity: number | null;
  /** null = the item's stock unit (its units are not in yet). */
  readonly uomId: string | null;
  readonly uoms: readonly ResolvableUom[];
  readonly allowsFractions: boolean;
}

/**
 * association_docs#97 «أمر شراء جديد», in the kitchen and (association_docs#241) the inventory, whose form also asks for the date
 * the goods are needed by: supplier, store and items in one form, then «تأكيد الأمر» or
 * «حفظ مسودة». It makes the calls the order's own window makes (the header, a call for each item, the start), which are
 * not one transaction: once the header is in, the order is never written again - a refused item or start leaves it a
 * draft, not started, and `created` carries the server's words to its window, where it is completed.
 */
@Component({
  selector: 'app-new-kitchen-order',
  imports: [AmsButton, AmsEntityPicker, AmsField, AmsQuickCreate, AmsSupplierLookupPicker],
  templateUrl: './new-kitchen-order.html',
  styleUrl: './new-kitchen-order.scss',
})
export class NewKitchenOrder {
  private readonly api = inject(PurchaseOrdersApiService);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly reference = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly open = input(false);
  readonly side = input<StoreSide>('kitchen');
  /** The stores it may be for, the first one chosen. */
  readonly stores = input.required<readonly PurchaseOrderStore[]>();
  readonly closed = output<void>();
  readonly created = output<NewOrderResult>();
  /** No answer came about the order: it may be in the list now. */
  readonly unsure = output<void>();

  protected readonly storeOptions = computed<readonly FieldOption[]>(() => this.stores().map((s) => ({ value: s.id, label: s.nameAr })));
  protected readonly storeId = signal<string | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly neededBy = signal('');
  protected readonly notes = signal('');
  protected readonly lines = signal<readonly NewLine[]>([]);
  protected readonly lineErrors = signal<Readonly<Record<string, string>>>({});
  protected readonly error = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly dirty = computed(() => !!this.supplierId() || !!this.neededBy() || !!this.notes().trim() || this.lines().length > 0);
  protected readonly uomOptions = uomOptions;

  protected readonly products = storeProductPicker();
  /** The picker keeps what was typed in it, so each item is found in a new one. */
  protected readonly picks = signal(0);
  private gone = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.storeId.set(this.stores()[0]?.id ?? null);
        this.supplierId.set(null);
        this.neededBy.set('');
        this.notes.set('');
        this.lines.set([]);
        this.lineErrors.set({});
        this.error.set(null);
      });
    });
  }

  // ─── items ───
  protected add(productId: string | null): void {
    const product = this.products.options().find((o) => o.id === productId);
    if (!product) return;
    this.picks.update((n) => n + 1);
    this.error.set(null);
    if (!this.lines().some((l) => l.productId === product.id)) {
      this.lines.update((all) => [...all, { productId: product.id, nameAr: product.label, quantity: null, uomId: null, uoms: [], allowsFractions: product.allowsFractions }]);
      void this.loadUnits(product.id);
    }
    this.focus(`[data-item-id="${product.id}"] input`);
  }

  protected remove(line: NewLine): void {
    this.lines.update((all) => all.filter((l) => l.productId !== line.productId));
    this.focus('[data-testid="order-add-item"] input');
  }

  protected edit(line: NewLine, change: Partial<NewLine>): void {
    this.patch(line.productId, change);
    this.lineErrors.update((all) => Object.fromEntries(Object.entries(all).filter(([id]) => id !== line.productId)));
  }

  protected rules(line: NewLine) {
    return quantityRules(this.fractions(line));
  }

  /** The fraction rule follows the line's unit. */
  private fractions(line: NewLine): boolean {
    return (line.uomId ? this.reference.units().get(line.uomId)?.allowsFractions : undefined) ?? line.allowsFractions;
  }

  private patch(productId: string, change: Partial<NewLine>): void {
    this.lines.update((all) => all.map((l) => (l.productId === productId ? { ...l, ...change } : l)));
  }

  private async loadUnits(productId: string): Promise<void> {
    const uoms = await firstValueFrom(this.itemsApi.uoms(productId)).catch(() => []);
    this.patch(productId, { uoms, uomId: uoms.find((u) => u.source === 'Stock')?.uomId ?? uoms[0]?.uomId ?? null });
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(), { injector: this.injector });
  }

  // ─── writing it ───
  protected async create(start: boolean): Promise<void> {
    const warehouseId = this.storeId();
    const lines = this.lines();
    if (this.busy()) return;
    if (!warehouseId) return this.error.set('اختر المخزن.');
    if (start && !lines.length) return this.error.set('أضف صنفًا واحدًا على الأقل لتأكيد الأمر.');
    const wrong = lines.flatMap((l) => {
      const said = quantityError(l.quantity, this.fractions(l));
      return said ? [[l.productId, said] as const] : [];
    });
    this.lineErrors.set(Object.fromEntries(wrong));
    this.error.set(null);
    if (wrong.length) return;

    this.busy.set(true);
    try {
      const header = { warehouseId, supplierId: this.supplierId(), notes: this.notes().trim() || null };
      const { id } = await firstValueFrom(this.api.create(this.side() === 'inventory' ? { ...header, requestedDeliveryDate: this.neededBy() || null } : header));
      this.finish({ id, notice: await this.complete(id, lines, start) }, start);
    } catch (error: unknown) {
      const unsure = noAnswer(error);
      this.error.set(unsure ? mayBeMade('أمر الشراء', 'قائمة أوامر الشراء') : this.wordsOf(error));
      if (this.gone) this.toast.show(this.error()!, 'danger');
      else if (unsure) this.unsure.emit();
    } finally {
      this.busy.set(false);
    }
  }

  /** The items, then the start: what the order is still missing, or null. It never throws, for the order is written. */
  private async complete(id: string, lines: readonly NewLine[], start: boolean): Promise<string | null> {
    const refused: string[] = [];
    const lost: string[] = [];
    for (const l of lines) {
      try {
        await firstValueFrom(this.api.addLine(id, { productId: l.productId, quantity: l.quantity!, notes: null, uomId: l.uomId }));
      } catch (error: unknown) {
        if (noAnswer(error)) lost.push(l.nameAr);
        else refused.push(`${l.nameAr}: ${this.wordsOf(error)}`);
      }
    }
    if (refused.length || lost.length) {
      return [
        refused.length ? `حُفظ الأمر مسودة ولم يُضف إليه — ${refused.join(' ')}` : 'حُفظ الأمر مسودة.',
        ...(lost.length ? [`${NO_ANSWER} عن: ${lost.join('، ')}. راجع أصناف الأمر قبل إضافتها مرة أخرى.`] : []),
      ].join(' ');
    }
    if (!start) return null;
    try {
      await firstValueFrom(this.api.send(id));
      return null;
    } catch (error: unknown) {
      if (noAnswer(error)) return `حُفظ الأمر. ${mayBeDone('الأمر تأكَّد')}`;
      return `حُفظ الأمر مسودة ولم يُؤكَّد — ${this.wordsOf(error)}`;
    }
  }

  private finish(result: NewOrderResult, start: boolean): void {
    if (!result.notice) this.toast.show(start ? 'أُنشئ أمر الشراء وتأكَّد.' : 'حُفظ أمر الشراء مسودة.', 'success');
    // The page was left while the calls went on: there is no window to say it in.
    else if (this.gone) this.toast.show(result.notice, 'danger');
    if (!this.gone) this.created.emit(result);
  }

  private wordsOf(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.';
  }
}
