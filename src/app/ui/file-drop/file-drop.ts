import { Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { AmsIcon } from '@ui/icon/icon';
import { tellChosen } from '@ui/overlay/typed-work';

/** Same allow-list and size limit as the existing HR contract upload
 * (`features/employees/models/employee.model.ts`'s `CONTRACT_ALLOWED_EXTENSIONS_DEFAULT`/
 * `CONTRACT_MAX_MB_DEFAULT`) — proof-of-receipt is the same shape of upload (image or PDF,
 * settings-driven size in the API, 10 MB default), so this component reuses those exact defaults
 * rather than inventing new ones. `ui/` may not import `features/employees` (the boundary G1 set
 * up forbids `ui -> feature`), so the values are copied, not imported — the same trade the HR
 * component itself made copying rather than referencing a shared constant that didn't exist yet. */
export const FILE_DROP_ALLOWED_EXTENSIONS = ['.pdf', '.jpg', '.jpeg', '.png'] as const;
export const FILE_DROP_MAX_MB_DEFAULT = 10;

/**
 * M0. Proof-of-receipt file upload — plan §3.5: "image/PDF... same size/type rules as the existing
 * HR contract upload." Drag-and-drop with a click-to-browse fallback; validates extension and size
 * client-side (the same two checks the HR upload does, the API re-validates both regardless) and
 * emits the raw `File` on success — this component never uploads anything itself (`ui` has no data
 * access), the caller's own feature does the actual `POST` with `FormData`.
 */
@Component({
  selector: 'ams-file-drop',
  imports: [AmsIcon],
  template: `
    <div
      class="ams-file-drop"
      [class.ams-file-drop--drag]="dragging()"
      [class.ams-file-drop--disabled]="disabled()"
      (dragover)="onDragOver($event)"
      (dragleave)="dragging.set(false)"
      (drop)="onDrop($event)"
    >
      @if (fileName(); as name) {
        <div class="ams-file-drop__chosen">
          <ams-icon name="file" [size]="18" />
          <span>{{ name }}</span>
          @if (!disabled()) {
            <button type="button" class="ams-file-drop__remove" (click)="clear()" aria-label="إزالة الملف">
              <ams-icon name="x" [size]="14" />
            </button>
          }
        </div>
      } @else {
        <label class="ams-file-drop__zone">
          <ams-icon name="download" [size]="20" />
          <span>{{ label() }}</span>
          <span class="ams-file-drop__hint"><span dir="ltr">{{ extensionList() }}</span> — حتى {{ maxMb() }} ميجابايت</span>
          <input type="file" class="ams-file-drop__input" [accept]="acceptAttr()" [disabled]="disabled()" (change)="onInputChange($event)" />
        </label>
      }
      @if (error(); as msg) {
        <span class="ams-file-drop__error">
          {{ msg }}
          @if (extensionError()) {
            (<span dir="ltr">{{ extensionList() }}</span> فقط)
          }
        </span>
      }
    </div>
  `,
  styleUrl: './file-drop.scss',
  host: { style: 'display: block' },
})
export class AmsFileDrop {
  readonly label = input<string>('اسحب ملفًا هنا أو اضغط للاختيار');
  readonly disabled = input(false);
  readonly allowedExtensions = input<readonly string[]>(FILE_DROP_ALLOWED_EXTENSIONS);
  readonly maxMb = input(FILE_DROP_MAX_MB_DEFAULT);

  readonly fileSelected = output<File>();
  readonly cleared = output<void>();

  protected readonly dragging = signal(false);
  protected readonly fileName = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);

  /** W12: the extensions are Latin, so they render inside `dir="ltr"` spans (the Arabic-only rule's exemption). */
  protected readonly extensionList = computed(() => this.allowedExtensions().join(' '));
  protected readonly extensionError = signal(false);
  protected readonly acceptAttr = computed(() => this.allowedExtensions().join(','));

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    if (!this.disabled()) this.dragging.set(true);
  }

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.dragging.set(false);
    if (this.disabled()) return;
    const file = event.dataTransfer?.files?.[0];
    if (file) this.validateAndEmit(file);
  }

  protected onInputChange(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    inputEl.value = '';
    if (file) this.validateAndEmit(file);
  }

  private validateAndEmit(file: File): void {
    const ext = '.' + (file.name.split('.').pop() ?? '').toLowerCase();
    if (!this.allowedExtensions().includes(ext)) {
      this.error.set('امتداد الملف غير مسموح به');
      this.extensionError.set(true);
      this.dropEarlier();
      return;
    }
    if (file.size > this.maxMb() * 1024 * 1024) {
      this.error.set(`حجم الملف أكبر من الحد المسموح به (${this.maxMb()} ميجابايت).`);
      this.extensionError.set(false);
      this.dropEarlier();
      return;
    }
    this.error.set(null);
    this.extensionError.set(false);
    this.fileName.set(file.name);
    this.fileSelected.emit(file);
    tellChosen(this.host);
  }

  /** FC-FIX-1: a rejected file replaces the earlier choice - the host must never upload a file the user meant to swap out. */
  private dropEarlier(): void {
    if (this.fileName() === null) return;
    this.fileName.set(null);
    this.cleared.emit();
  }

  protected clear(): void {
    this.fileName.set(null);
    this.error.set(null);
    this.extensionError.set(false);
    this.cleared.emit();
    tellChosen(this.host);
  }
}
