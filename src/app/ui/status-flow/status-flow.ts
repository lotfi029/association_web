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
 * memory. `docStatusPill('Draft')` -> `{ variant: 'archived', label: 'مسودة' }`, and so on. An
 * unrecognized status string falls back to the `accent` pill with the raw status as its own label
 * rather than throwing — defensive against a status this map hasn't been taught yet, which should
 * show up as a visibly odd pill during a screen's own build, not a runtime error.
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
};

export function docStatusPill(status: string): DocStatusInfo {
  return STATUS_MAP[status] ?? { variant: 'accent', label: status };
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

  protected readonly currentIndex = computed(() => this.steps().indexOf(this.current()));
  protected readonly currentInfo = computed(() => docStatusPill(this.current()));

  protected labelFor(status: string): string {
    return docStatusPill(status).label;
  }
}
