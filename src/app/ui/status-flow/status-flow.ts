import { Component, computed, input } from '@angular/core';
import { AmsPill, PillVariant } from '@ui/pill/pill';

export interface DocStatusInfo {
  readonly variant: PillVariant;
  readonly label: string;
}

/**
 * M0. All 16 backend document/entity statuses this repo's new modules use, mapped to a pill visual
 * class + Arabic label — read verbatim from the prototype's own `ST` object
 * (`design/association-prototype.html`'s `var ST=`, search that exact string), not retyped from
 * memory. `docStatusPill('Draft')` -> `{ variant: 'archived', label: 'مسودة' }`, and so on.
 *
 * W3 (web chain): brought up to prototype v3.5's `ST` (+ the Finance `FST` `PendingApproval`): production statuses
 * 4–7, purchase-order statuses, season `Planned`. `ClosedShort` reads «أُغلق بالمستلم» (docs/WEB-CHAIN-PLAN.md W5,
 * which outranks the prototype's «أُغلق بما استُلم»). An unrecognized status now falls back to «—» (never the raw
 * Latin name, plan rule 5); the W12 Latin sweep would catch one.
 * KV2 removed the R1 CSV and its `KitchenCsvLabels.cs` twin; the kitchen line / plan words now have their twin in API
 * `KitchenLabels.cs` (see `util/enum-labels.ts`).
 */
const STATUS_MAP: Record<string, DocStatusInfo> = {
  Draft: { variant: 'archived', label: 'مسودة' },
  Confirmed: { variant: 'success', label: 'مؤكد' },
  Cancelled: { variant: 'archived', label: 'ملغي' },
  Dispatched: { variant: 'info', label: 'مُرسل' },
  Received: { variant: 'success', label: 'مستلم' },
  Pending: { variant: 'warning', label: 'بانتظار الاستلام' },
  Submitted: { variant: 'warning', label: 'مُرسل للمخزن' },
  PartiallyIssued: { variant: 'info', label: 'صُرف جزئيًا' },
  Issued: { variant: 'success', label: 'صُرف بالكامل' },
  Rejected: { variant: 'danger', label: 'مرفوض' },
  Closed: { variant: 'archived', label: 'مغلق' },
  Produced: { variant: 'success', label: 'تم الإنتاج' },
  Approved: { variant: 'accent', label: 'معتمدة' },
  Active: { variant: 'success', label: 'نشط' },
  Paused: { variant: 'warning', label: 'موقوف مؤقتًا' },
  Completed: { variant: 'archived', label: 'مكتمل' },
  AwaitingMaterials: { variant: 'warning', label: 'بانتظار المواد' },
  Ready: { variant: 'info', label: 'جاهز للإنتاج' },
  MaterialsRejected: { variant: 'danger', label: 'المواد مرفوضة' },
  AwaitingPurchase: { variant: 'warning', label: 'بانتظار الشراء' },
  PartiallyReceived: { variant: 'info', label: 'استُلم جزئيًا' },
  ClosedShort: { variant: 'archived', label: 'أُغلق بالمستلم' },
  Planned: { variant: 'info', label: 'مخطط' },
  PendingApproval: { variant: 'warning', label: 'بانتظار الاعتماد' },
  // KW0 (Kitchen V2): statuses the new kitchen screens add. Their kitchen-specific words come from `util/enum-labels.ts`
  // (`kitchenLineStatus`, … — twins of API `KitchenLabels.cs`) through `kitchenPill`; these entries give the variant.
  InTransit: { variant: 'info', label: 'في الطريق' },
  InProduction: { variant: 'info', label: 'قيد الإنتاج' },
  PartiallyProduced: { variant: 'info', label: 'أُنتج جزئيًا' },
  ToClose: { variant: 'warning', label: 'بانتظار الإغلاق' },
  Delivered: { variant: 'success', label: 'تم التسليم' },
  // Also PO-6S: a purchase order started with its supplier, waiting for goods (API value 2, was «أُرسل للمورد»).
  InProgress: { variant: 'info', label: 'قيد التنفيذ' },
  PartiallyCompleted: { variant: 'archived', label: 'مكتمل جزئيًا' },
  PartiallyFulfilled: { variant: 'info', label: 'مُلبّى جزئيًا' },
  Fulfilled: { variant: 'success', label: 'مُلبّى' },
  Available: { variant: 'success', label: 'متاحة' },
  Expired: { variant: 'danger', label: 'منتهية' },
  Depleted: { variant: 'archived', label: 'نفدت' },
  // NWF (05-web "Labels"): a need undone by its document's reversal, and a lent need brought back.
  Reversed: { variant: 'neutral', label: 'معكوس' },
  Returned: { variant: 'info', label: 'مُعاد' },
};

export function docStatusPill(status: string): DocStatusInfo {
  return STATUS_MAP[status] ?? { variant: 'accent', label: '—' };
}

const DEFAULT_STEPS = ['Draft', 'Confirmed'] as const;

/**
 * M0. The status stepper — plan §3.5: "Draft ← Confirmed …". Renders `steps()` as an ordered
 * progress track (done / current / upcoming) when `current()` is one of them; a status outside the
 * given flow (`Cancelled`, `Rejected` — a side branch, not a step along the happy path) renders as
 * a single standalone pill instead of a broken stepper position.
 */
@Component({
  selector: 'ams-status-flow',
  imports: [AmsPill],
  template: `
    @if (currentIndex() >= 0) {
      <div class="ams-status-flow" role="list" [attr.aria-label]="'حالة المستند: ' + currentInfo().label">
        @for (step of steps(); track step; let i = $index; let last = $last) {
          <div
            class="ams-status-flow__step"
            role="listitem"
            [class.ams-status-flow__step--done]="i < currentIndex()"
            [class.ams-status-flow__step--current]="i === currentIndex()"
          >
            <span class="ams-status-flow__dot"></span>
            <span class="ams-status-flow__label">{{ labelFor(step) }}</span>
          </div>
          @if (!last) {
            <span class="ams-status-flow__connector" [class.ams-status-flow__connector--done]="i < currentIndex()"></span>
          }
        }
      </div>
    } @else {
      <ams-pill [variant]="currentInfo().variant">{{ currentInfo().label }}</ams-pill>
    }
  `,
  styleUrl: './status-flow.scss',
  host: { style: 'display: block' },
})
export class AmsStatusFlow {
  readonly steps = input<readonly string[]>(DEFAULT_STEPS);
  readonly current = input.required<string>();
  /** A module's own words for its statuses; without it the shared ones. */
  readonly labels = input<((status: string) => string) | null>(null);

  protected readonly currentIndex = computed(() => this.steps().indexOf(this.current()));
  protected readonly currentInfo = computed<DocStatusInfo>(() => ({ ...docStatusPill(this.current()), label: this.labelFor(this.current()) }));

  protected labelFor(status: string): string {
    return this.labels()?.(status) ?? docStatusPill(status).label;
  }
}
