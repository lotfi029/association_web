import { Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AmsIcon, IconName } from '@ui/icon/icon';
import { PillVariant } from '@ui/pill/pill';

export interface AttentionAction {
  readonly id: string;
  readonly label: string;
  readonly variant: 'primary' | 'danger' | 'secondary';
}

export interface AttentionItem {
  readonly id: string;
  /** Not shown in the boxed look. */
  readonly icon?: IconName;
  readonly title: string;
  readonly meta: string;
  readonly tag?: string;
  readonly tagTone?: PillVariant;
  /** A router link for the «فتح» button; ignored when `actions` are given. */
  readonly link?: string | null;
  readonly linkQuery?: Record<string, string> | null;
  readonly linkLabel?: string;
  /** D-10 inline actions — only for items the user can act on (the page decides). */
  readonly actions?: readonly AttentionAction[];
  /** FRD: the row's amount, already formatted by the page («—» when hidden), shown `dir="ltr"` before the actions. */
  readonly figure?: string | null;
  readonly figureTone?: 'in' | 'out' | null;
  /** Its day has passed: what the row says is in red. The words of it («متأخر») are the page's, in `tag`. */
  readonly late?: boolean;
  /** Why the row's action was refused, said on the row itself. */
  readonly problem?: string | null;
  /** This row's action is in flight or not ready: its buttons disable. For more than one row at a time; else `[busy]`. */
  readonly busy?: boolean;
}

let lists = 0;

/**
 * Design v2 «بحاجة إلى إجراء» row list (Main / InvOverview / KitToday / FinOverview): a 40px accent icon tile, a bold
 * title with an optional status pill, a --text-2 meta line, then either inline actions (approve / reject) or an
 * «فتح» link. Rows are separated by a 1px --border rule, 16/24 padding. The list itself is data-free.
 *
 * DS: `[boxed]` is the approved look of the tasks on a module home and on a record's «الآن»: a warning box for each task,
 * no icon, full-size buttons. The row look is the finance home's two lists (approved layout «ب»): long texts wrap, and the
 * buttons are 44px tall on a touch width.
 */
@Component({
  selector: 'ams-attention-list',
  imports: [RouterLink, AmsIcon],
  template: `
    <ul class="ams-attention" [class.ams-attention--boxed]="boxed()">
      @for (item of items(); track item.id) {
        <li class="ams-attention__row" [attr.data-attention-id]="item.id">
          @if (item.icon && !boxed()) {
            <span class="ams-attention__tile"><ams-icon [name]="item.icon" [size]="18" /></span>
          }
          <div class="ams-attention__text">
            <div class="ams-attention__title">
              <b [id]="titleId(item)">{{ item.title }}</b>
              @if (item.tag) {
                <span class="ams-attention__pill" [class]="'ams-attention__pill--' + (item.tagTone ?? 'accent')">{{ item.tag }}</span>
              }
            </div>
            <span class="ams-attention__meta" [class.ams-attention__meta--late]="item.late">{{ item.meta }}</span>
            @if (item.problem) {
              <span class="ams-attention__problem" role="alert">{{ item.problem }}</span>
            }
          </div>
          @if (item.figure) {
            <span class="ams-attention__figure" dir="ltr" [class]="item.figureTone ? 'ams-attention__figure ams-attention__figure--' + item.figureTone : 'ams-attention__figure'" data-testid="attention-figure">{{ item.figure }}</span>
          }
          @if (item.actions?.length) {
            <div class="ams-attention__actions">
              @for (action of item.actions; track action.id) {
                <button
                  type="button"
                  class="ams-attention__btn"
                  [class]="'ams-attention__btn--' + action.variant"
                  [disabled]="item.busy || busy() === item.id"
                  [attr.aria-describedby]="titleId(item)"
                  (click)="acted.emit({ item, action: action.id })"
                >
                  {{ action.label }}
                </button>
              }
            </div>
          } @else if (item.link) {
            <a class="ams-attention__btn ams-attention__btn--secondary" [routerLink]="item.link" [queryParams]="item.linkQuery ?? null">
              {{ item.linkLabel ?? 'فتح' }}
            </a>
          }
        </li>
      }
    </ul>
  `,
  styleUrl: './attention-list.scss',
  host: { style: 'display: block' },
})
export class AmsAttentionList {
  readonly items = input.required<readonly AttentionItem[]>();
  readonly boxed = input(false);
  /** The id of an item whose action is in flight — its buttons disable. */
  readonly busy = input<string | null>(null);
  readonly acted = output<{ item: AttentionItem; action: string }>();

  /** A row's button is described by its title, so «ترحيل» says of what. */
  private readonly listId = `ams-attention-${++lists}`;
  protected titleId(item: AttentionItem): string {
    return `${this.listId}-${item.id}`;
  }
}
