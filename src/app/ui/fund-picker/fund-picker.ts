import { Component, computed, input, output } from '@angular/core';
import { AmsField, type FieldOption } from '@ui/field/field';
import { type FundNode, pocketsOf, topFunds } from '@util/fund-tree';

/**
 * A fund, and the program inside it when it holds the sponsorship programs' pockets (association_docs#158): the pockets are not among the
 * funds; choosing theirs opens a second list. `value` is one id either way, the pocket's once a program is chosen. Data-free: the caller
 * passes the funds, and checks `needsProgram` before it sends.
 */
@Component({
  selector: 'ams-fund-picker',
  imports: [AmsField],
  template: `
    <ams-field [label]="label()" kind="select" [hint]="hint()" [error]="fundError()" [disabled]="disabled()" [options]="fundOptions()" [value]="top()" (valueChange)="pickFund($any($event))" />
    @if (programs().length > 0) {
      <ams-field label="البرنامج" kind="select" data-testid="fund-program" [error]="error()" [disabled]="disabled()" [options]="programOptions()" [value]="program()" (valueChange)="pickProgram($any($event))" />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s3);
      align-content: start;
      min-width: 0;
    }
  `,
})
export class AmsFundPicker {
  readonly label = input('الصندوق');
  readonly funds = input.required<readonly FundNode[]>();
  readonly value = input<string | null>(null);
  /** Not offered: the other side of a transfer, or the fund being left. */
  readonly not = input<string | null>(null);
  /** The current fund's name when it is not among the caller's running ones. */
  readonly currentName = input<string | null>(null);
  /** The empty first choice; null when there is none. */
  readonly placeholder = input<string | null>('اختر الصندوق');
  readonly hint = input('');
  readonly error = input('');
  readonly disabled = input(false);
  readonly valueChange = output<string | null>();

  private readonly running = computed(() => this.funds().filter((f) => f.isActive && f.id !== this.not()));
  private readonly picked = computed(() => this.funds().find((f) => f.id === this.value()) ?? null);
  /** The fund's own list shows the pocket's fund. */
  protected readonly top = computed(() => {
    const f = this.picked();
    return f?.parentFundId && this.funds().some((p) => p.id === f.parentFundId) ? f.parentFundId : (this.value() ?? '');
  });
  /** A pocket that is not offered (it closed) stays readable while it is the value. */
  protected readonly programs = computed(() => pocketsOf(this.running(), this.top()));
  protected readonly program = computed(() => (this.value() === this.top() ? '' : (this.value() ?? '')));
  protected readonly fundError = computed(() => (this.programs().length > 0 ? '' : this.error()));

  protected readonly fundOptions = computed<readonly FieldOption[]>(() => {
    const offered = topFunds(this.running());
    const top = this.top();
    const named = top && !offered.some((f) => f.id === top) ? (this.funds().find((f) => f.id === top)?.nameAr ?? this.currentName()) : null;
    const first = this.placeholder();
    return [
      ...(first === null ? [] : [{ value: '', label: first }]),
      ...(named ? [{ value: top, label: named }] : []),
      ...offered.map((f) => ({ value: f.id, label: f.nameAr })),
    ];
  });
  protected readonly programOptions = computed<readonly FieldOption[]>(() => {
    const own = this.funds().find((f) => f.id === this.top())?.balance;
    const p = this.program();
    const named = p && !this.programs().some((f) => f.id === p) ? (this.picked()?.nameAr ?? this.currentName()) : null;
    return [
      { value: '', label: own ? 'الصندوق نفسه، بلا برنامج' : 'اختر البرنامج' },
      ...(named ? [{ value: p, label: named }] : []),
      ...this.programs().map((f) => ({ value: f.id, label: f.nameAr })),
    ];
  });

  protected pickFund(id: string | null): void {
    if ((id || '') !== this.top()) this.valueChange.emit(id || null);
  }

  protected pickProgram(id: string | null): void {
    if ((id || '') !== this.program()) this.valueChange.emit(id || this.top() || null);
  }
}
