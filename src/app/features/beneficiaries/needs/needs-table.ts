import { Component, computed, input, model, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, qty } from '@core/format/format';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { AmsButton } from '@ui/button/button';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel } from '@util/enum-labels';
import { byNeedOrder, needStatusVariant, needTagVariant } from './need-rules';

/** What the row's one button does (slice A: complete the data, or view). */
export type NeedRowAction = 'complete' | 'view';

/**
 * NWF (05 `needs-table`, D20 / D22): the one needs table, the same on the family tab and (slice B) the needs page.
 * Rows are sorted by priority (عاجل first), then the creation time. **A click anywhere on a row opens the need window
 * (D25)**; the checkbox, the number link and the action button keep their own job (they stop the click). Text columns
 * align to the start, figures and buttons to the centre; below the phone width each row is a card with the same fields
 * (`ams-table` stack mode). The «المتاح» column and the one-press «تنفيذ» / «شراء» buttons come with slice B.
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
          <ams-pill class="need-pill" [variant]="statusVariant(n.status)">{{ n.statusAr }}</ams-pill>
          @for (t of n.tags; track t) {
            <ams-pill class="need-pill" [variant]="tagVariant(t)">{{ tagLabel(t) }}</ams-pill>
          }
        </span>
      </ng-template>
      <ng-template amsCellTemplate="action" let-n>
        <ams-button
          class="need-action"
          variant="secondary"
          size="sm"
          (click)="$event.stopPropagation(); act(n)"
          [attr.data-testid]="'need-action-' + n.number"
          >{{ actionOf(n) === 'complete' ? 'إكمال البيانات' : 'عرض' }}</ams-button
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

  protected readonly sorted = computed(() => [...this.needs()].sort(byNeedOrder));
  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'priority', label: 'الأولوية', stackRole: 'end' },
    { key: 'number', label: 'الرقم', stackRole: 'main' },
    { key: 'who', label: this.scope() === 'family' ? 'لمن' : 'الأسرة / الفرد' },
    { key: 'what', label: 'البيان والنوع', stackRole: 'wide' },
    { key: 'required', label: 'المطلوب', numeric: true },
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

  protected statusVariant = needStatusVariant;
  protected tagVariant = needTagVariant;
  protected tagLabel(t: string): string {
    return enumLabel('needTag', t);
  }

  protected actionOf(n: NeedDto): NeedRowAction {
    return n.status === 'Draft' && n.missing.length > 0 && !n.tags.includes('AwaitingCompletion') ? 'complete' : 'view';
  }

  protected act(n: NeedDto): void {
    if (this.actionOf(n) === 'complete') this.completeRequested.emit(n);
    else this.opened.emit(n);
  }
}
