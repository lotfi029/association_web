import { Component, input, output, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';

/** «حفظ الملف» (association_docs#312), in the app on the home screen of an iPhone: it opens the phone's share sheet with the file. */
@Component({
  selector: 'app-save-file-window',
  imports: [AmsButton, AmsDrawer],
  template: `
    <ams-drawer title="الملف جاهز" sizeKey="save-file" initialSize="s" [open]="true" (closed)="closed.emit()">
      <div data-testid="save-file">
        <p><span dir="ltr">{{ file().name }}</span></p>
        <div role="alert">
          @if (failed()) {
            <p class="failed">تعذّر حفظ الملف. حاول مرة أخرى، أو افتح النظام في متصفح <span dir="ltr">Safari</span> واحفظه منه.</p>
          }
        </div>
      </div>
      <ams-button amsDrawerFoot variant="primary" [busy]="sharing()" (click)="save()">حفظ الملف</ams-button>
    </ams-drawer>
  `,
  styles: `
    p { margin: 0; color: var(--text); font-size: var(--fs-body); overflow-wrap: anywhere; }
    .failed { margin-block-start: var(--s3); color: var(--danger); }
  `,
  host: { style: 'display: contents' },
})
export class SaveFileWindow {
  readonly file = input.required<File>();
  readonly closed = output<void>();
  /** The sheet is open. */
  protected readonly sharing = signal(false);

  protected readonly failed = signal(false);

  protected async save(): Promise<void> {
    if (this.sharing()) return;
    this.failed.set(false);
    this.sharing.set(true);
    const files = [this.file()];
    try {
      if (!navigator.canShare?.({ files })) throw new Error('no share sheet for it');
      await navigator.share({ files });
      this.closed.emit();
    } catch (error) {
      // The person closed the sheet with nothing chosen: the file still waits.
      this.failed.set(!(error instanceof DOMException && error.name === 'AbortError'));
    } finally {
      this.sharing.set(false);
    }
  }
}
