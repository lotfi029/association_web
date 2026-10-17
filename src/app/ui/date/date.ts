import { Component, computed, input } from '@angular/core';
import { formatDateOnly, formatInstantCairo, plainText } from '@util/date';

/**
 * BS-W0: a date in a template — `<ams-date [value]="d.receiptDate" />` (a `DateOnly`, `dd/mm/yyyy`) or
 * `<ams-date [value]="x.createdAtUtc" time />` (an instant, Cairo `dd/mm/yyyy HH:mm`). One `dir="ltr"` span with Latin
 * digits, «—» when empty. The text comes from `core/date/date.ts`, the one formatter.
 */
@Component({
  selector: 'ams-date',
  template: `<span class="num" dir="ltr">{{ text() }}</span>`,
  host: { style: 'display: inline' },
})
export class AmsDate {
  readonly value = input<string | null | undefined>(null);
  /** An instant (`*AtUtc`): shown in Cairo time with hours and minutes. */
  readonly time = input(false, { transform: (v: boolean | string) => v === '' || v === true || v === 'true' });

  protected readonly text = computed(() => {
    const v = this.value();
    return plainText(this.time() ? formatInstantCairo(v) : formatDateOnly(v));
  });
}
