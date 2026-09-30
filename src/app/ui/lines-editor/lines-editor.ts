import { AfterContentInit, Component, ContentChildren, QueryList, computed, input, output } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { AmsButton } from '@ui/button/button';
import { AmsIcon } from '@ui/icon/icon';
import { AmsCellTemplateDirective } from '@ui/table/table';

export interface LinesEditorColumn {
  readonly key: string;
  readonly label: string;
  readonly numeric?: boolean;
}

/** The one shape every line row must have — an id to track it by, its quantity, and whether that
 * quantity may carry fractions (from the product's own `UnitOfMeasure.AllowsFractions`, via
 * `ReferenceStore.products()`/`.kitchenProducts` — this component never looks that up itself, `ui`
 * has no data access). Any other column (product name, batch, notes…) is rendered through an
 * `amsCellTemplate`, exactly like `ams-table`. */
export interface LinesEditorRow {
  readonly id: string;
  readonly quantity: number | null;
  readonly allowsFractions: boolean;
}

/**
 * M0. Document line-items editor — plan §3.5: "columns, an add row, remove, per-row quantity input
 * with the step taken from `AllowsFractions`, and read-only mode once a document is not Draft."
 * `readOnly` is driven by `status` so a caller can bind it straight to the document's own status
 * string rather than re-deriving a boolean (`status() !== 'Draft'` — every M3+ document type uses
 * exactly that rule: only a Draft document's lines are editable).
 *
 * `step` per row is `1` when `allowsFractions` is false, `0.01` when true — matching the smallest
 * fractional unit these documents deal in (kilograms/litres), not an arbitrary finer step.
 */
@Component({
  selector: 'ams-lines-editor',
  imports: [NgTemplateOutlet, AmsButton, AmsIcon],
  template: `
    <div class="ams-lines-editor">
      <table>
        <thead>
          <tr>
            @for (col of columns(); track col.key) {
              <th [class.num]="col.numeric">{{ col.label }}</th>
            }
            <th class="ams-lines-editor__qtycol">الكمية</th>
            @if (!readOnly()) {
              <th class="ams-lines-editor__actioncol"></th>
            }
          </tr>
        </thead>
        <tbody>
          @for (row of rows(); track row.id) {
            <tr>
              @for (col of columns(); track col.key) {
                <td [class.num]="col.numeric">
                  @if (templateFor(col.key); as tpl) {
                    <ng-container *ngTemplateOutlet="tpl; context: { $implicit: row, row: row }" />
                  }
                </td>
              }
              <td class="num ams-lines-editor__qtycol">
                @if (readOnly()) {
                  {{ row.quantity ?? '—' }}
                } @else {
                  <input
                    type="number"
                    class="ams-lines-editor__qty"
                    aria-label="الكمية"
                    [step]="row.allowsFractions ? 0.01 : 1"
                    min="0"
                    [value]="row.quantity ?? ''"
                    (input)="onQuantityInput(row.id, $event)"
                  />
                }
              </td>
              @if (!readOnly()) {
                <td class="ams-lines-editor__actioncol">
                  <ams-button variant="ghost" size="sm" [icon]="true" (click)="rowRemoved.emit(row.id)" aria-label="حذف السطر">
                    <ams-icon name="x" [size]="16" />
                  </ams-button>
                </td>
              }
            </tr>
          }
          @if (rows().length === 0) {
            <tr>
              <td [attr.colspan]="columns().length + (readOnly() ? 1 : 2)" class="ams-lines-editor__empty">لا توجد أسطر بعد.</td>
            </tr>
          }
        </tbody>
      </table>

      @if (!readOnly()) {
        <div class="ams-lines-editor__footer">
          <ams-button variant="secondary" size="sm" (click)="rowAdded.emit()">
            <ams-icon name="plus" [size]="16" />
            إضافة سطر
          </ams-button>
        </div>
      }
    </div>
  `,
  styleUrl: './lines-editor.scss',
  host: { style: 'display: block' },
})
export class AmsLinesEditor<T extends LinesEditorRow> implements AfterContentInit {
  readonly columns = input.required<readonly LinesEditorColumn[]>();
  readonly rows = input.required<readonly T[]>();
  /** Any status other than `'Draft'` makes the whole editor read-only — no quantity input, no add
   * row, no remove button. */
  readonly status = input<string>('Draft');
  protected readonly readOnly = computed(() => this.status() !== 'Draft');

  readonly rowAdded = output<void>();
  readonly rowRemoved = output<string>();
  readonly quantityChanged = output<{ readonly id: string; readonly quantity: number | null }>();

  @ContentChildren(AmsCellTemplateDirective)
  private cellTemplateList!: QueryList<AmsCellTemplateDirective<T>>;

  private readonly cellTemplates = new Map<string, AmsCellTemplateDirective<T>['templateRef']>();

  ngAfterContentInit(): void {
    const sync = () => {
      this.cellTemplates.clear();
      for (const t of this.cellTemplateList) {
        this.cellTemplates.set(t.columnKey, t.templateRef);
      }
    };
    sync();
    this.cellTemplateList.changes.subscribe(sync);
  }

  protected templateFor(key: string) {
    return this.cellTemplates.get(key);
  }

  protected onQuantityInput(id: string, event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.quantityChanged.emit({ id, quantity: raw === '' ? null : Number(raw) });
  }
}
