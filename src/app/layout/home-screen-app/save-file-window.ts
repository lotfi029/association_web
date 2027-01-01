import { Component, computed, input, output, signal } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import type { WaitingFile } from '@util/file-to-save';

/** The file that waits on an iPhone or an iPad (`util/file-to-save.ts`): its button, «حفظ الملف» or «طباعة», opens the share sheet with it. */
@Component({
  selector: 'app-save-file-window',
  imports: [AmsButton, AmsDrawer],
  template: `
    <ams-drawer title="الملف جاهز" sizeKey="save-file" initialSize="s" [open]="true" (closed)="closed.emit()">
      <div data-testid="save-file">
        <p><span dir="ltr">{{ file().name }}</span></p>
        @if (prints()) {
          <p class="how">اضغط «طباعة»، ثم اختر الطباعة من قائمة الآيفون.</p>
        }
        <div role="alert">
          @if (failed() && prints()) {
            <p class="failed">تعذّر فتح قائمة الطباعة. حاول مرة أخرى.</p>
          } @else if (failed()) {
            <p class="failed">تعذّر حفظ الملف. حاول مرة أخرى، أو افتح النظام في متصفح <span dir="ltr">Safari</span> واحفظه منه.</p>
          }
        </div>
      </div>
      <ams-button amsDrawerFoot variant="primary" [busy]="sharing()" (click)="share()">{{ prints() ? 'طباعة' : 'حفظ الملف' }}</ams-button>
    </ams-drawer>
  `,
  styles: `
    p { margin: 0; color: var(--text); font-size: var(--fs-body); overflow-wrap: anywhere; }
    .how, .failed { margin-block-start: var(--s3); }
    .failed { color: var(--danger); }
  `,
  host: { style: 'display: contents' },
})
export class SaveFileWindow {
  readonly file = input.required<File>();
  readonly use = input.required<WaitingFile['use']>();
  readonly closed = output<void>();
  /** The sheet is open. */
  protected readonly sharing = signal(false);

  protected readonly failed = signal(false);
  protected readonly prints = computed(() => this.use() === 'print');

  protected async share(): Promise<void> {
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
