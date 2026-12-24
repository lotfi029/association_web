import { afterNextRender, Component, inject, Injector, input, model, output } from '@angular/core';
import { AmsDialog } from '@ui/dialog/dialog';

/** One action of «المزيد». */
export interface FamilyAction {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly danger?: boolean;
}

/**
 * BRD (the owner's design): «المزيد» of the family file - «إجراءات على الأسرة», a side window with one button per action.
 * The caller passes only the actions the user may take. Picking one closes this window first and reports it after the
 * close is rendered, so focus is back on «المزيد» before the action opens a window of its own (and returns there).
 */
@Component({
  selector: 'app-family-actions-window',
  imports: [AmsDialog],
  template: `
    <ams-dialog [(open)]="open" title="إجراءات على الأسرة" [subtitle]="familyName()" size="sm" [showSave]="false" testId="family-actions">
      <div class="fam-actions">
        @for (a of actions(); track a.id) {
          <button type="button" class="fam-actions__item" [class.fam-actions__item--danger]="a.danger" [attr.data-action-id]="a.id" (click)="pick(a.id)">
            <b>{{ a.label }}</b>
            @if (a.detail) {
              <span>{{ a.detail }}</span>
            }
          </button>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .fam-actions {
      display: flex;
      flex-direction: column;
      gap: var(--s2);
    }
    .fam-actions__item {
      display: flex;
      flex-direction: column;
      justify-content: center;
      gap: var(--s1);
      min-height: 44px;
      padding: var(--s2) var(--s4);
      border: 1px solid var(--border);
      border-radius: var(--r-btn);
      background: var(--surface);
      color: var(--text);
      font: inherit;
      text-align: start;
      cursor: pointer;
    }
    .fam-actions__item:hover {
      background: var(--hover);
    }
    .fam-actions__item:focus-visible {
      outline: 2px solid var(--accent);
      outline-offset: 2px;
    }
    .fam-actions__item b {
      font-weight: 600;
    }
    .fam-actions__item span {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .fam-actions__item--danger {
      border-color: var(--danger-bd);
    }
    .fam-actions__item--danger b {
      color: var(--danger);
    }
  `,
})
export class FamilyActionsWindow {
  private readonly injector = inject(Injector);
  readonly open = model(false);
  readonly familyName = input.required<string>();
  readonly actions = input.required<readonly FamilyAction[]>();
  readonly picked = output<string>();

  protected pick(id: string): void {
    this.open.set(false);
    afterNextRender(() => this.picked.emit(id), { injector: this.injector });
  }
}
