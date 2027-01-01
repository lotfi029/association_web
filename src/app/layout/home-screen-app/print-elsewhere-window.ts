import { Component, output } from '@angular/core';
import { AmsDrawer } from '@ui/drawer/drawer';

/** What a print button says in the app on the home screen of an iPhone, once it is known that it cannot print (association_docs#312, #313). */
@Component({
  selector: 'app-print-elsewhere-window',
  imports: [AmsDrawer],
  template: `
    <ams-drawer title="الطباعة" sizeKey="print-elsewhere" initialSize="s" [open]="true" (closed)="closed.emit()">
      <p data-testid="print-elsewhere">للطباعة، افتح النظام في متصفح <span dir="ltr">Safari</span>.</p>
    </ams-drawer>
  `,
  styles: 'p { margin: 0; color: var(--text); font-size: var(--fs-body); }',
  host: { style: 'display: contents' },
})
export class PrintElsewhereWindow {
  readonly closed = output<void>();
}
