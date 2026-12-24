import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenLookupsApiService, type ProductLookupItem } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { ProductionExtraPreview, ProductionExtraSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { quantityError } from '@util/quantity';
import { LineStore } from './line-store';
import { NEW_ROW, RowEdits, lineRead } from './row-edits';

interface ExtraDraft {
  readonly quantity: number | null;
  readonly kind: string | null;
  readonly reason: string | null;
  readonly text: string;
  readonly charge: string | null;
}
/** What the API takes when a new extra does not say (`ExtraRules.DefaultsAsync`); the kind it reads from the recipe. */
const NEW: ExtraDraft = { quantity: null, kind: null, reason: 'Other', text: '', charge: 'Production' };

/** What an extra the store cannot cover does to the line (`LineReadiness.RefreshAsync`). */
const BEFORE: Readonly<Record<string, string>> = {
  Ready: 'تُحجز المادة من المخزن إن توفرت. وإن لم تكفِ، عاد البند إلى «بانتظار المواد» حتى تُشترى. وقد ينتظر معه بند آخر يحتاج المادة نفسها.',
  AwaitingMaterials: 'تُحجز المادة من المخزن إن توفرت، وإلا تُضاف إلى ما ينقص البند.',
  InProduction: 'يبقى البند «قيد الإنتاج» حتى لو لم يكفِ المخزن لهذه المادة.',
};

const toThousandth = (n: number | null): number | null => (n === null ? null : Math.round(n * 1000) / 1000);

/**
 * «المواد الإضافية» of a line, in rows: an extra goes on the line at once with its item and quantity, and is changed or
 * removed while the API says so (`editable`, `cancellable`: until the line has a run). Its kind, reason and charge keep the
 * API's defaults until someone opens them.
 */
@Component({
  selector: 'app-kitchen-line-extra-rows',
  imports: [AmsButton, AmsCard, AmsEntityPicker, AmsField, AmsLoadError, AmsLoading],
  template: `
    <ams-card heading="المواد الإضافية">
      @if (seesList()) {
        @if (extras.hasValue()) {
          @for (r of rows(); track r.x.id) {
            <div class="row" role="group" [attr.aria-label]="r.x.itemNameAr" [attr.data-testid]="'extra-row-' + r.x.id">
              <div class="row__text">
                <strong>{{ r.x.itemNameAr ?? '—' }}</strong>
                @if (!r.editable) {
                  <span>{{ qty(r.x.quantity, unit(r.x)) }}</span>
                }
                <span class="muted">{{ about(r.x) }}</span>
                @if (r.x.reasonText) {
                  <span class="muted">{{ r.x.reasonText }}</span>
                }
              </div>
              @if (edits.removing() === r.x.id) {
                <p class="row__says">تُزال المادة من البند، ويعود ما حُجز لها إلى المخزن.</p>
                <div class="row__end">
                  <ams-button variant="danger" [disabled]="edits.busy()" (click)="remove(r.x)">تأكيد الإزالة</ams-button>
                  <ams-button variant="ghost" [disabled]="edits.busy()" (click)="edits.removing.set(null)">تراجع</ams-button>
                </div>
              } @else {
                @if (r.editable) {
                  <ams-field class="row__qty" kind="number" [label]="qtyLabel(unit(r.x))" [step]="0.001" [minValue]="0" [value]="r.typed.quantity" (valueChange)="edits.patch(r.x.id, { quantity: $event })" />
                  @if (edits.opened() === r.x.id) {
                    <div class="row__details fields">
                      <ams-field label="النوع" kind="select" [options]="kinds" [value]="r.typed.kind" (valueChange)="edits.patch(r.x.id, { kind: $event })" />
                      <ams-field label="السبب" kind="select" [options]="reasons" [value]="r.typed.reason" (valueChange)="edits.patch(r.x.id, { reason: $event })" />
                      <ams-field label="على حساب" kind="select" [options]="charges" [value]="r.typed.charge" (valueChange)="edits.patch(r.x.id, { charge: $event })" />
                      <ams-field label="ملاحظة" [value]="r.typed.text" (valueChange)="edits.patch(r.x.id, { text: $event })" />
                    </div>
                  }
                }
                @if (r.editable || r.removable) {
                  <div class="row__end no-print">
                    @if (r.changed) {
                      <ams-button variant="primary" size="sm" [disabled]="edits.busy()" (click)="save(r.x, r.typed)">حفظ</ams-button>
                      <ams-button variant="ghost" size="sm" [disabled]="edits.busy()" (click)="edits.forget(r.x.id)">تراجع</ams-button>
                    }
                    @if (r.editable) {
                      <ams-button variant="ghost" size="sm" [expanded]="edits.opened() === r.x.id" (click)="edits.toggle(r.x.id)">النوع والسبب والتحميل</ams-button>
                    }
                    @if (r.removable) {
                      <ams-button variant="ghost" size="sm" [disabled]="edits.busy()" (click)="edits.askRemove(r.x.id)">إزالة</ams-button>
                    }
                  </div>
                }
              }
              @if (edits.why(r.x.id); as why) {
                <p class="refusal" role="alert">{{ why }}</p>
              }
            </div>
          } @empty {
            <p class="muted">لا مواد إضافية على هذا البند.</p>
          }
        } @else if (extras.error()) {
          <ams-load-error [compact]="true" message="تعذّر تحميل المواد الإضافية." (retried)="extras.reload()" />
        } @else {
          <ams-loading [compact]="true" />
        }
      }

      @if (store.canAddExtra()) {
        <p class="note no-print" data-testid="extra-before">{{ before() }}</p>
        <div class="row no-print" role="group" aria-label="مادة إضافية جديدة" data-testid="extra-add">
          <!-- The picker keeps what was typed in it, so each item is found in a new one. -->
          @for (n of [adds()]; track n) {
            <ams-entity-picker
              class="row__who"
              label="الصنف"
              hint="ابحث بالاسم"
              [options]="options()"
              [loading]="searching()"
              [value]="item()?.id ?? null"
              [selectedLabel]="item()?.nameAr ?? null"
              (searchChanged)="search($event)"
              (valueChange)="pick($event)"
            />
          }
          <ams-field class="row__qty" kind="number" [label]="qtyLabel(item()?.unitNameAr)" [step]="item()?.allowsFractions === false ? 1 : 0.001" [minValue]="0" [value]="adding().quantity" (valueChange)="patchNew({ quantity: $event })" />
          <ams-button [disabled]="edits.busy()" (click)="add()">إضافة</ams-button>
          @if (edits.opened() === NEW_ROW) {
            <div class="row__details fields">
              <ams-field label="النوع" kind="select" [optional]="true" emptyLabel="حسب الوصفة" [options]="kinds" [value]="adding().kind" (valueChange)="patchNew({ kind: $event })" />
              <ams-field label="السبب" kind="select" [options]="reasons" [value]="adding().reason" (valueChange)="patchNew({ reason: $event })" />
              <ams-field label="على حساب" kind="select" [options]="charges" [value]="adding().charge" (valueChange)="patchNew({ charge: $event })" />
              <ams-field label="ملاحظة" [value]="adding().text" (valueChange)="patchNew({ text: $event })" />
            </div>
            @if (preview(); as p) {
              <dl class="row__details facts" data-testid="extra-preview">
                <dt>قيمة الوحدة</dt>
                <dd>{{ money(p.unitValue) }}</dd>
                <dt>القيمة</dt>
                <dd>{{ money(p.value) }}</dd>
                <dt>تكلفة الوجبة الآن</dt>
                <dd>{{ money(p.estPerServing) }}</dd>
                <dt>بعد الإضافة</dt>
                <dd>{{ money(p.newPerServing) }}</dd>
              </dl>
            }
          }
          <div class="row__end">
            <ams-button variant="ghost" size="sm" [expanded]="edits.opened() === NEW_ROW" (click)="edits.toggle(NEW_ROW)">النوع والسبب والتحميل</ams-button>
            @if (edits.opened() === NEW_ROW && store.seesCost()) {
              <ams-button variant="ghost" size="sm" [disabled]="previewing()" (click)="loadPreview()">معاينة القيمة</ams-button>
            }
          </div>
          @if (edits.why(NEW_ROW); as why) {
            <p class="refusal" role="alert">{{ why }}</p>
          }
        </div>
      } @else if (store.isDraft()) {
        <p class="muted">تُضاف المواد الإضافية بعد تفعيل البند.</p>
      }
    </ams-card>
  `,
  styleUrl: './line-rows.scss',
})
export class LineExtraRows {
  protected readonly store = inject(LineStore);
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly messages = inject(ErrorDisplayService);
  protected readonly NEW_ROW = NEW_ROW;
  protected readonly money = money;
  protected readonly qty = qty;
  protected readonly kinds = enumOptions('extraKind');
  protected readonly reasons = enumOptions('extraReason');
  protected readonly charges = enumOptions('extraCharge');

  /** The tab was opened: only then are the extras read. */
  readonly on = input(false);
  /** The extras have a read of their own, which the seeded cook may not make. */
  protected readonly seesList = computed(() => this.store.has(KitchenPermissions.Extras.View));
  protected readonly extras = lineRead((lineId) => this.api.extras({ lineId }), () => this.on() && this.seesList());

  protected readonly edits = new RowEdits<ExtraDraft>();
  protected readonly rows = computed(() => {
    const [edit, remove] = [this.store.has(KitchenPermissions.Extras.Create), this.store.has(KitchenPermissions.Extras.Cancel)];
    return (this.extras.value() ?? [])
      .filter((x) => x.status !== 'Cancelled' && x.status !== 'Rejected')
      .map((x) => {
        const stored: ExtraDraft = { quantity: x.quantity, kind: x.kind, reason: x.reasonCategory, text: x.reasonText ?? '', charge: x.charge };
        const editable = edit && x.editable;
        const typed = editable ? { ...stored, ...this.edits.draft(x.id) } : stored;
        const changed = (Object.keys(stored) as (keyof ExtraDraft)[]).some((k) => typed[k] !== stored[k]);
        return { x, typed, changed, editable, removable: remove && x.cancellable };
      });
  });

  // ─── words ──────────────────────────────────────────────────────────────────────────────────
  protected readonly before = computed(() => BEFORE[this.store.status()] ?? '');
  private readonly units = computed(() => new Map((this.store.card()?.materials ?? []).map((m) => [m.itemId, m.unitNameAr])));
  protected unit(x: ProductionExtraSummary): string | null {
    return this.units().get(x.itemId) ?? null;
  }
  protected qtyLabel(unit: string | null | undefined): string {
    return unit ? `الكمية (${unit})` : 'الكمية';
  }
  protected about(x: ProductionExtraSummary): string {
    const parts = [enumLabel('extraKind', x.kind), `السبب: ${enumLabel('extraReason', x.reasonCategory)}`, enumLabel('extraCharge', x.charge)];
    return [...parts, ...(this.store.seesCost() ? [`القيمة التقديرية ${money(x.estimatedValue)}`] : [])].join(' · ');
  }

  // ─── a stored extra ─────────────────────────────────────────────────────────────────────────
  protected async save(x: ProductionExtraSummary, typed: ExtraDraft): Promise<void> {
    const quantity = toThousandth(typed.quantity);
    const wrong = quantityError(quantity, null);
    if (wrong) return this.edits.refuse(x.id, wrong);
    // The API keeps a kind, reason or charge that is not sent, but clears a note that is not: all of them go.
    const body = { quantity: quantity!, kind: typed.kind, reasonCategory: typed.reason, reasonText: typed.text.trim() || null, charge: typed.charge };
    await this.edits.send(x.id, this.api.editExtra(x.id, body), 'حُفظت المادة الإضافية.');
  }
  protected async remove(x: ProductionExtraSummary): Promise<void> {
    await this.edits.send(x.id, this.api.cancelExtra(x.id), 'أُزيلت المادة الإضافية.');
  }

  // ─── a new one ──────────────────────────────────────────────────────────────────────────────
  protected readonly adding = computed<ExtraDraft>(() => ({ ...NEW, ...this.edits.draft(NEW_ROW) }));
  protected readonly item = signal<ProductLookupItem | null>(null);
  protected readonly adds = signal(0);
  protected readonly searching = signal(false);
  private readonly found = signal<readonly ProductLookupItem[]>([]);
  protected readonly options = computed<readonly EntityPickerOption[]>(() => this.found().map((p) => ({ id: p.id, label: `${p.nameAr} (${p.unitNameAr})` })));
  private searches = 0;

  protected async search(text: string): Promise<void> {
    const mine = ++this.searches;
    this.searching.set(true);
    const rows = await firstValueFrom(this.lookups.searchProducts(text.trim())).catch(() => []);
    if (mine !== this.searches) return;
    this.found.set(rows.filter((r) => r.isActive && !r.isTemplate));
    this.searching.set(false);
  }
  protected pick(id: string | null): void {
    this.item.set(this.found().find((p) => p.id === id) ?? null);
    this.patchNew({});
  }
  protected patchNew(change: Partial<ExtraDraft>): void {
    this.edits.patch(NEW_ROW, change);
    this.preview.set(null);
  }

  /** The item and quantity, or null after saying what is missing. */
  private asked(): { readonly itemId: string; readonly quantity: number } | null {
    const item = this.item();
    const quantity = toThousandth(this.adding().quantity);
    const wrong = item ? quantityError(quantity, item.allowsFractions) : 'اختر الصنف.';
    this.edits.refuse(NEW_ROW, wrong);
    return wrong ? null : { itemId: item!.id, quantity: quantity! };
  }

  protected async add(): Promise<void> {
    const asked = this.asked();
    if (!asked) return;
    // Only what was changed is sent: the API has its own default for the rest.
    const typed = this.edits.draft(NEW_ROW);
    const command = { lineId: this.store.id()!, ...asked, kind: typed.kind ?? null, reasonCategory: typed.reason ?? null, reasonText: typed.text?.trim() || null, charge: typed.charge ?? null };
    if (!(await this.edits.send(NEW_ROW, this.api.createExtra(command), 'أُضيفت المادة إلى البند.'))) return;
    this.item.set(null);
    this.found.set([]);
    this.preview.set(null);
    this.adds.update((n) => n + 1);
  }

  protected readonly preview = signal<ProductionExtraPreview | null>(null);
  protected readonly previewing = signal(false);
  protected async loadPreview(): Promise<void> {
    const asked = this.asked();
    if (!asked) return;
    this.previewing.set(true);
    try {
      this.preview.set(await firstValueFrom(this.api.previewExtra(this.store.id()!, asked.itemId, asked.quantity)));
    } catch (e) {
      this.edits.refuse(NEW_ROW, e instanceof HttpErrorResponse ? this.messages.refusalFor(e) : 'تعذّر حساب المعاينة.');
    } finally {
      this.previewing.set(false);
    }
  }
}
