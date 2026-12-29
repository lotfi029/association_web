import { Component, input } from '@angular/core';
import type { SpnRecipient } from '@data/sponsors/models/spn.model';
import { recipientText } from './spn-shared';

/** A recipient in a row or a sentence, as `recipientText` says it. The family's code is never broken or cut before its name is. */
@Component({
  selector: 'app-spn-recipient-name',
  template: `@if (of()?.kind !== 'Sponsor' && of()?.number; as number) {<bdi dir="ltr">{{ number }}</bdi> {{ of()?.nameAr }}} @else {{{ text(of()) }}}`,
})
export class SpnRecipientName {
  readonly of = input.required<SpnRecipient | null | undefined>();
  protected readonly text = recipientText;
}
