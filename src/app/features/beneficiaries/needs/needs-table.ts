import { Component, computed, inject, input, model, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { AmsButton } from '@ui/button/button';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { type NeedRowAction, ROW_ACTION_LABELS, executeBlocked, rowAction } from './need-actions';
import { byNeedOrder, needState } from './need-rules';

/**
 * NWF (05 `needs-table`, D20 / D22): the one needs table, the same on the family tab and (slice B) the needs page.
 * A family's rows are sorted by priority (عاجل first), then the creation time; each row shows one state (`needState`). **A click anywhere on a row opens the need window
 * (D25)**; the number link and the action button keep their own job (they stop the click). Four columns, so the state and
 * the button are always in sight: who (with the number and kind, «عاجل» when it is), what (the quantity or amount, and
 * «المتاح» in every warehouse, D7), the one state, and the one button chosen by `rowAction` and gated like its route. Below
 * the phone width each row is a card with the same fields (`ams-table` stack mode). A press's refusal sentence stays under
 * the row it refused.
 */
@Component({
  selector: 'app-needs-table',
  imports: [AmsButton, AmsCellTemplateDirective, AmsPill, AmsTable, RouterLink],
  template: `
    <div class="ams-table-list">
    <ams-table
      [columns]="columns()"
      [rows]="sorted()"
      [rowId]="rowId"
      [cellText]="cellText"
      [selectable]="selectable()"
      [(selectedIds)]="selectedIds"
      [stack]="true"
      label="الاحتياجات"
      (rowClicked)="opened.emit($event)"
      data-testid="needs-table"
    >
      <ng-content select="[amsTableBulkActions]" ngProjectAs="[amsTableBulkActions]" />
      <ng-content select="[amsTableEmpty]" ngProjectAs="[amsTableEmpty]" />
      <ng-template amsCellTemplate="who" let-n>
        <span class="need-cell">
          <span class="one" [title]="whoText(n)">{{ whoText(n) }}</span>
          <span class="need-line">
            <span class="one sub"><a
              class="need-num"
              dir="ltr"
              [routerLink]="[]"
              [queryParams]="{ open: n.id }"
              queryParamsHandling="merge"
              [replaceUrl]="true"
              (click)="$event.stopPropagation()"
              [attr.data-testid]="'need-row-' + n.number"
              >{{ n.number }}</a
            >
            · {{ n.kindAr }}</span>
            @if (n.priority === 'Urgent') {
              <ams-pill variant="danger">{{ n.priorityAr }}</ams-pill>
            }
          </span>
        </span>
      </ng-template>
      <ng-template amsCellTemplate="what" let-n>
        <span class="need-cell">
          <span class="one" [title]="whatText(n)">{{ whatText(n) }}</span>
          <span class="one sub">
            {{ requiredText(n) }}
            @if (freeText(n); as free) {
              · <span [class.is-short]="n.freeQty < n.quantity" [attr.title]="waitingText(n)" [attr.data-testid]="'need-free-' + n.number">المتاح {{ free }}</span>
            }
          </span>
        </span>
      </ng-template>
      <ng-template amsCellTemplate="status" let-n>
        <span class="need-status" [attr.data-testid]="'need-status-' + n.number">
          @let state = stateOf(n);
          <ams-pill [variant]="state.tone">{{ state.label }}</ams-pill>
          @if (n.tags.includes('PartlyReturned')) {
            <ams-pill variant="neutral">مرتجع جزئيًا</ams-pill>
          }
        </span>
        @if (refusals()[n.id]; as why) {
          <small class="need-refused" role="alert" [attr.data-testid]="'need-refused-' + n.number">{{ why }}</small>
        }
      </ng-template>
      <ng-template amsCellTemplate="action" let-n>
        @let a = actionOf(n);
        <ams-button
          [variant]="a === 'execute' || a === 'buy' ? 'primary' : 'secondary'"
          size="sm"
          [disabled]="busy() && (a === 'execute' || a === 'buy')"
          [attr.title]="a === 'view' ? blockedText(n) : null"
          (click)="$event.stopPropagation(); act(n)"
          [attr.data-testid]="'need-action-' + n.number"
          [attr.data-action]="a"
          >{{ labels[a] }}</ams-button
        >
      </ng-template>
    </ams-table>
    </div>
  `,
  styles: `
    :host {
      display: block;
    }
    .need-num {
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .need-cell {
      display: grid;
      min-width: 140px;
    }
    /* What is needed and for whom share the room the state and the button leave. */
    ams-table ::ng-deep .ams-tablewrap :is(th, td):not(.ams-table-tick):nth-last-child(n + 3) {
      width: 50%;
      max-width: 0;
    }
    /* Beside tick boxes a tablet has less room: more of it is for whom, so the number stays whole. */
    @media (max-width: 900px) {
      ams-table ::ng-deep .ams-tablewrap .ams-table-tick + :is(th, td):nth-last-child(n + 3) {
        width: 62%;
      }
    }
    .one {
      display: block;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .sub {
      color: var(--text-3);
      font-size: var(--fs-sm);
    }
    .need-line {
      display: flex;
      align-items: center;
      gap: var(--s2);
      min-width: 0;
      overflow: hidden;
    }
    /* The number is whole and the kind gives way; «عاجل» after them. */
    .need-line > .one {
      flex: 0 1 auto;
      min-width: min(112px, 60%);
    }
    /* «عاجل» is always whole: the number and the kind give way to it, and a long stored word is cut in the pill. */
    ams-table ::ng-deep .ams-tablewrap .need-line > ams-pill .ams-pill {
      flex: none;
      max-width: 88px;
    }
    /* On a card it has a line of its own when it is long. */
    ams-table ::ng-deep .ams-table-card .need-line {
      flex-wrap: wrap;
    }
    /* A long stored state is cut in its pill, and leaves the room to the names. */
    ams-table ::ng-deep .ams-tablewrap .need-status .ams-pill {
      max-width: 200px;
    }
    @media (max-width: 1180px) {
      ams-table ::ng-deep .ams-tablewrap .need-status .ams-pill {
        max-width: 120px;
      }
    }
    .is-short {
      color: var(--danger);
    }
    .need-status {
      display: inline-flex;
      gap: var(--s1);
    }
    .need-refused {
      display: block;
      flex-basis: 100%;
      color: var(--danger);
      font-size: var(--fs-sm);
    }
  `,
})
export class NeedsTable {
  readonly needs = input.required<readonly NeedDto[]>();
  /** The family tab names the holder «لمن»; the needs page (slice B) the family and person. */
  readonly scope = input<'family' | 'page'>('family');
  readonly selectable = input(false);
  readonly selectedIds = model<ReadonlySet<string>>(new Set());
  readonly opened = output<NeedDto>();
  /** «إكمال البيانات»: the edit window. */
  readonly completeRequested = output<NeedDto>();
  /** «تنفيذ» / «شراء» on one row (the host runs the press). */
  readonly pressRequested = output<{ need: NeedDto; mode: 'execute' | 'buy' }>();
  /** «فتح المستند»: the document that completed the need. */
  readonly documentRequested = output<NeedDto>();
  /** Per-need refusal sentences from the last press (need id → the server's Arabic text). */
  readonly refusals = input<Readonly<Record<string, string>>>({});
  /** A press is running: the press buttons wait. */
  readonly busy = input(false);
  /** The host may edit (not merged, `Inventory.Beneficiaries.Update`). */
  readonly canUpdate = input(false);

  private readonly permissions = inject(PermissionService);
  protected readonly labels = ROW_ACTION_LABELS;

  /** The page keeps the server's order (a tab of finished needs lists the newest first). */
  protected readonly sorted = computed(() => (this.scope() === 'page' ? this.needs() : [...this.needs()].sort(byNeedOrder)));
  /** The needs page (BRD) reads the need first, then its family: «الاحتياج», «الأسرة», «الوضع», «الإجراء». */
  protected readonly columns = computed<readonly TableColumn[]>(() =>
    this.scope() === 'page'
      ? [
          { key: 'what', label: 'الاحتياج', stackRole: 'main' },
          { key: 'who', label: 'الأسرة', stackRole: 'wide' },
          { key: 'status', label: 'الوضع', stackRole: 'wide' },
          { key: 'action', label: 'الإجراء', stackRole: 'action' },
        ]
      : [
          { key: 'who', label: 'لمن', stackRole: 'main' },
          { key: 'what', label: 'الاحتياج', stackRole: 'wide' },
          { key: 'status', label: 'الحالة', stackRole: 'wide' },
          { key: 'action', label: 'إجراء', stackRole: 'action' },
        ],
  );

  protected readonly rowId = (n: NeedDto): string => n.id;
  protected readonly cellText = (): string => '';

  protected requiredText(n: NeedDto): string {
    return n.kind === 'Finance' ? money(n.amount) : qty(n.quantity, n.unitNameAr);
  }

  protected whatText(n: NeedDto): string {
    return n.kind === 'Finance' ? n.categoryAr : (n.itemNameAr ?? n.categoryAr);
  }

  protected whoText(n: NeedDto): string {
    const person = n.beneficiaryNameAr ?? 'الأسرة كلها';
    return this.scope() === 'family' ? person : `${n.familyNameAr} · ${person}`;
  }

  protected stateOf = needState;

  protected actionOf(n: NeedDto): NeedRowAction {
    return rowAction(n, (p) => this.permissions.has(p), this.canUpdate());
  }

  /** Why a Draft row only offers «عرض» (the button's tooltip). */
  protected blockedText(n: NeedDto): string | null {
    return n.status === 'Draft' ? executeBlocked(n, (p) => this.permissions.has(p)) : null;
  }

  /** «المتاح» of a Draft stock need (free in every warehouse, D7), else nothing. */
  protected freeText(n: NeedDto): string | null {
    return n.kind !== 'Finance' && typeof n.freeQty === 'number' ? qty(n.freeQty, n.unitNameAr) : null;
  }

  protected waitingText(n: NeedDto): string | null {
    return n.waitingOnItem && n.waitingOnItem > 1 ? `منتظرون على الصنف: ${n.waitingOnItem}` : null;
  }

  protected act(n: NeedDto): void {
    const a = this.actionOf(n);
    if (a === 'complete') this.completeRequested.emit(n);
    else if (a === 'execute' || a === 'buy') this.pressRequested.emit({ need: n, mode: a });
    else if (a === 'openDoc') this.documentRequested.emit(n);
    else this.opened.emit(n);
  }
}
