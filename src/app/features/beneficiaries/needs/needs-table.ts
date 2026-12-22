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
 * (D25)**; the checkbox, the number link and the action button keep their own job (they stop the click). Text columns
 * align to the start, figures and buttons to the centre; below the phone width each row is a card with the same fields
 * (`ams-table` stack mode). Slice B: the «المتاح» column (free stock in the caller-independent count, D7, with «منتظرون على
 * الصنف» as its tooltip), the one button chosen by `rowAction` and gated like its route, and the server's refusal
 * sentence under a row that a press refused.
 */
@Component({
  selector: 'app-needs-table',
  imports: [AmsButton, AmsCellTemplateDirective, AmsPill, AmsTable, RouterLink],
  template: `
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
      <ng-template amsCellTemplate="priority" let-n>
        <ams-pill class="need-pill" [variant]="n.priority === 'Urgent' ? 'danger' : 'neutral'">{{ n.priorityAr }}</ams-pill>
      </ng-template>
      <ng-template amsCellTemplate="number" let-n>
        <a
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
      </ng-template>
      <ng-template amsCellTemplate="who" let-n>
        <span class="need-ellipsis">{{ whoText(n) }}</span>
      </ng-template>
      <ng-template amsCellTemplate="what" let-n>
        <span class="need-what">
          <span class="need-ellipsis">{{ n.kind === 'Finance' ? 'مساعدة مالية' : (n.itemNameAr ?? '—') }} · {{ n.categoryAr }}</span>
          <small class="need-sub">{{ n.kindAr }}</small>
        </span>
      </ng-template>
      <ng-template amsCellTemplate="status" let-n>
        <span class="need-status" [attr.data-testid]="'need-status-' + n.number">
          @let state = stateOf(n);
          <ams-pill class="need-pill" [variant]="state.tone">{{ state.label }}</ams-pill>
          @if (n.tags.includes('PartlyReturned')) {
            <ams-pill class="need-pill" variant="neutral">مرتجع جزئيًا</ams-pill>
          }
        </span>
        @if (refusals()[n.id]; as why) {
          <small class="need-refused" role="alert" [attr.data-testid]="'need-refused-' + n.number">{{ why }}</small>
        }
      </ng-template>
      <ng-template amsCellTemplate="free" let-n>
        @if (n.freeQty !== null && n.freeQty !== undefined) {
          <span
            class="need-free"
            [class.is-short]="n.kind !== 'Finance' && n.freeQty < n.quantity"
            [attr.title]="waitingText(n)"
            dir="ltr"
            [attr.data-testid]="'need-free-' + n.number"
            >{{ freeText(n) }}</span
          >
          @if (waitingText(n); as w) {
            <small class="need-sub">{{ w }}</small>
          }
        } @else {
          <span class="need-sub">—</span>
        }
      </ng-template>
      <ng-template amsCellTemplate="action" let-n>
        @let a = actionOf(n);
        <ams-button
          class="need-action"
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
  `,
  styles: `
    :host {
      display: block;
    }
    .need-num {
      font-variant-numeric: tabular-nums;
    }
    .need-ellipsis {
      display: inline-block;
      max-width: 18rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      vertical-align: bottom;
    }
    .need-what {
      display: inline-flex;
      flex-direction: column;
    }
    .need-sub {
      color: var(--text-3);
      font-size: var(--fs-sm);
    }
    .need-status {
      display: inline-flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: var(--s1);
    }
    .need-pill {
      min-width: 5.5rem;
      text-align: center;
    }
    .need-action {
      min-width: 7.5rem;
    }
    .need-free {
      font-variant-numeric: tabular-nums;
    }
    .need-free.is-short {
      color: var(--danger);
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
  /** «المتاح» (stock): off for a list of money needs alone. */
  readonly showFree = input(true);

  private readonly permissions = inject(PermissionService);
  protected readonly labels = ROW_ACTION_LABELS;

  /** The page keeps the server's order (a tab of finished needs lists the newest first). */
  protected readonly sorted = computed(() => (this.scope() === 'page' ? this.needs() : [...this.needs()].sort(byNeedOrder)));
  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'priority', label: 'الأولوية', stackRole: 'end' },
    { key: 'number', label: 'الرقم', stackRole: 'main' },
    { key: 'who', label: this.scope() === 'family' ? 'لمن' : 'الأسرة / الفرد' },
    { key: 'what', label: 'البيان والنوع', stackRole: 'wide' },
    { key: 'required', label: 'المطلوب', numeric: true },
    ...(this.showFree() ? [{ key: 'free', label: 'المتاح', numeric: true, hideAt: 'drawer' } satisfies TableColumn] : []),
    { key: 'status', label: 'الحالة', stackRole: 'wide' },
    { key: 'action', label: 'إجراء', stackRole: 'action' },
  ]);

  protected readonly rowId = (n: NeedDto): string => n.id;
  protected readonly cellText = (n: NeedDto, key: string): string => {
    switch (key) {
      case 'required':
        return n.kind === 'Finance' ? money(n.amount) : qty(n.quantity, n.unitNameAr);
      default:
        return '';
    }
  };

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

  protected freeText(n: NeedDto): string {
    return qty(n.freeQty ?? 0, n.unitNameAr);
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
