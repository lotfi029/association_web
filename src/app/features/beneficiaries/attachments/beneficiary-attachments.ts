import { CdkTrapFocus } from '@angular/cdk/a11y';
import { HttpClient, HttpErrorResponse, HttpEventType } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  Directive,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiaryAttachmentsApiService } from '@data/beneficiaries/beneficiary-attachments-api.service';
import {
  ATTACHMENT_EXTENSIONS,
  ATTACHMENT_LIMIT,
  ATTACHMENT_MAX_MB,
  ATTACHMENT_TITLE_MAX,
  type BeneficiaryAttachmentItem,
} from '@data/beneficiaries/models/beneficiary.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { useFocusReturn } from '@ui/overlay/focus-return';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { attachmentErrorText } from '../beneficiary-errors';
import { BlobUrlCache, FetchQueue, fileKind, fileSize } from './thumb-loader';
import { safeHttpResource } from '@util/safe-resource';

/** W-R3: thumbnails in flight at once, and the object URLs kept (least recently used out, revoked). BS-W7 (C-1): the
 * cache holds a whole beneficiary's attachments, so one beneficiary never evicts its own thumbnails. */
const THUMBS_IN_FLIGHT = 4;
const CACHED_URLS = ATTACHMENT_LIMIT;

const KIND_LABEL: Readonly<Record<ReturnType<typeof fileKind>, string>> = {
  pdf: 'PDF',
  word: 'وورد',
  excel: 'إكسل',
  other: 'ملف',
};

/** Emits whether its element is on screen (IntersectionObserver; clipped by a scrolling drawer too). Without the API
 * (jsdom) it reports visible once. */
@Directive({ selector: '[appInView]' })
export class InView {
  readonly appInView = output<boolean>();

  constructor() {
    const el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    if (typeof IntersectionObserver === 'undefined') {
      afterNextRender(() => this.appInView.emit(true));
      return;
    }
    const observer = new IntersectionObserver((entries) =>
      this.appInView.emit(entries.some((e) => e.isIntersecting)),
    );
    afterNextRender(() => observer.observe(el));
    inject(DestroyRef).onDestroy(() => observer.disconnect());
  }
}

/**
 * BS-W3 (BS-A3): the beneficiary drawer's «المرفقات» tab (`Inventory.Beneficiaries.Attachments.View`).
 * - Images are thumbnails read through `HttpClient` as blobs (the bearer token applies), lazily: a thumbnail is fetched
 *   only once on screen, at most 4 at a time (`FetchQueue`), a skeleton until it loads. The object URLs live in a
 *   `BlobUrlCache` (sized `ATTACHMENT_LIMIT`) and are revoked on eviction, on a reload that dropped the row, and on
 *   destroy. BS-W7 (C-1): an eviction only drops the URL — it never re-requests; a thumbnail back on screen is requested
 *   by `onInView` as usual. The lightbox (prev / next, Escape, focus trapped and returned) reuses the cached blob or
 *   fetches it.
 * - BS-W7 (C-2): a thumbnail whose request failed shows «تعذّر التحميل» (still clickable) and is not retried from the
 *   queue; the lightbox retries it and shows the API's error text, and a success replaces the tile. A list reload
 *   (upload, remove) clears the failures, so each gets one fresh try per reload (N2) — never a loop.
 * - Other files are rows with a type badge and «تنزيل» (`downloadFile`: the server's `filename*`, so an Arabic name
 *   arrives exactly).
 * - With `.Manage`: one upload at a time (title 1..150 + a file checked client-side for type and 10 MB before any
 *   request; the form is disabled with «جارٍ الرفع…» while it runs, with a % when the backend reports upload progress
 *   — Angular's default fetch backend reports none) and «حذف» through a confirm dialog — BR-007
 *   exception #2 (the row and the file go).
 */
@Component({
  selector: 'app-beneficiary-attachments',
  imports: [
    CdkTrapFocus,
    AmsButton,
    AmsConfirmDialog,
    AmsDialog,
    AmsDate,
    AmsField,
    AmsFileDrop,
    AmsIcon,
    AmsLoadError,
    AmsLoading,
    AmsOpener,
    InView,
  ],
  templateUrl: './beneficiary-attachments.html',
  styleUrl: './beneficiary-attachments.scss',
})
export class BeneficiaryAttachments {
  private readonly api = inject(BeneficiaryAttachmentsApiService);
  private readonly http = inject(HttpClient);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly familyId = input.required<string>();
  /** FAM-W2: a merged family is read-only — its attachments are shown, never added or removed. */
  readonly readOnly = input(false);

  protected readonly limit = ATTACHMENT_LIMIT;
  protected readonly maxMb = ATTACHMENT_MAX_MB;
  protected readonly titleMax = ATTACHMENT_TITLE_MAX;
  protected readonly extensions = ATTACHMENT_EXTENSIONS;
  protected readonly canManage = computed(
    () => this.permissions.has(BeneficiariesPermissions.Attachments.Manage) && !this.readOnly(),
  );
  protected readonly fileSize = fileSize;
  protected readonly kindLabel = (name: string) => KIND_LABEL[fileKind(name)];
  protected readonly kindClass = (name: string) => `att-kind--${fileKind(name)}`;

  protected readonly list = safeHttpResource<readonly BeneficiaryAttachmentItem[]>(
    () => `/api/families/${this.familyId()}/attachments`,
  );
  protected readonly items = computed(() => (this.list.hasValue() ? this.list.value() : []));
  protected readonly images = computed(() => this.items().filter((a) => a.isImage));
  protected readonly files = computed(() => this.items().filter((a) => !a.isImage));
  protected readonly loadError = computed(() => {
    const e = this.list.error();
    return e instanceof HttpErrorResponse
      ? this.errorDisplay.messageFor(e)
      : e
        ? 'تعذّر تحميل المرفقات.'
        : null;
  });

  // ─── thumbnails ───────────────────────────────────────────────────────────────────────────
  /** id → object URL, for the template (the cache is the owner; this mirrors it). */
  protected readonly urls = signal<ReadonlyMap<string, string>>(new Map());
  /** C-2: the thumbnails whose request failed (until the next list reload or a lightbox success). */
  protected readonly failed = signal<ReadonlySet<string>>(new Set());
  private readonly visible = new Set<string>();
  private readonly requested = new Set<string>();
  private readonly queue = new FetchQueue(THUMBS_IN_FLIGHT);
  private readonly cache = new BlobUrlCache(CACHED_URLS, (id) => this.dropUrl(id));
  private loadedFor: string | null = null;

  constructor() {
    // A reload (upload, remove) keeps the URLs of rows still there and revokes the rest; another beneficiary drops all.
    effect(() => {
      const id = this.familyId();
      if (!this.list.hasValue()) return;
      const ids = this.list.value().map((a) => a.id);
      // Only the id and the list are tracked; `urls` is written here, so it is read untracked (no self-loop).
      untracked(() => {
        if (this.loadedFor !== id) this.cache.clear();
        else this.cache.retain(ids);
        this.loadedFor = id;
        const keep = new Set(ids);
        for (const set of [this.visible, this.requested])
          for (const x of [...set]) if (!keep.has(x)) set.delete(x);
        this.urls.set(new Map([...this.urls()].filter(([k]) => this.cache.has(k))));
        // N2: every reload gives a failed thumbnail one fresh try (the tiles still on screen are asked again below).
        if (this.failed().size) {
          this.failed.set(new Set());
          for (const x of this.visible) this.requestThumb(x);
        }
      });
    });
    useFocusReturn(() => this.lightboxIndex() !== null);
    inject(DestroyRef).onDestroy(() => {
      this.queue.stop();
      this.cache.clear();
    });
  }

  protected onInView(id: string, inView: boolean): void {
    if (inView) {
      this.visible.add(id);
      this.requestThumb(id);
    } else {
      this.visible.delete(id);
    }
  }

  private requestThumb(id: string): void {
    if (this.cache.has(id) || this.requested.has(id) || this.failed().has(id)) return;
    this.requested.add(id);
    const familyId = this.familyId();
    this.queue
      .run(() => firstValueFrom(this.api.content(familyId, id)))
      .then((blob) => {
        this.requested.delete(id);
        if (this.familyId() !== familyId || !this.items().some((a) => a.id === id))
          return;
        const url = this.cache.put(id, blob);
        this.urls.set(new Map(this.urls()).set(id, url));
      })
      .catch(() => {
        this.requested.delete(id);
        // A stopped queue (destroyed) or another beneficiary: nothing to show.
        if (this.familyId() !== familyId || !this.items().some((a) => a.id === id))
          return;
        this.failed.set(new Set(this.failed()).add(id));
      });
  }

  private clearFailed(id: string): void {
    if (!this.failed().has(id)) return;
    const next = new Set(this.failed());
    next.delete(id);
    this.failed.set(next);
  }

  private dropUrl(id: string): void {
    if (!this.urls().has(id)) return;
    const next = new Map(this.urls());
    next.delete(id);
    this.urls.set(next);
  }

  // ─── lightbox ─────────────────────────────────────────────────────────────────────────────
  protected readonly lightboxIndex = signal<number | null>(null);
  protected readonly lightboxItem = computed(() => {
    const i = this.lightboxIndex();
    return i === null ? null : (this.images()[i] ?? null);
  });
  protected readonly lightboxUrl = signal<string | null>(null);
  protected readonly lightboxError = signal<string | null>(null);
  protected readonly lightboxTitleId = 'att-lightbox-title';
  private readonly lightboxOverlay = useOverlay(
    () => this.lightboxIndex() !== null,
    'attachment-lightbox',
  );

  protected openLightbox(index: number): void {
    this.lightboxIndex.set(index);
    void this.showInLightbox();
  }

  protected step(delta: number): void {
    const n = this.images().length;
    const i = this.lightboxIndex();
    if (i === null || n < 2) return;
    this.lightboxIndex.set((i + delta + n) % n);
    void this.showInLightbox();
  }

  protected closeLightbox(): void {
    this.lightboxIndex.set(null);
    this.lightboxUrl.set(null);
  }

  /** Escape closes (top overlay only); in RTL ArrowLeft is «التالي», ArrowRight «السابق». */
  protected onLightboxKey(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.stopPropagation();
      event.preventDefault();
      if (this.lightboxOverlay.isTop()) this.closeLightbox();
    } else if (event.key === 'ArrowLeft') {
      this.step(1);
    } else if (event.key === 'ArrowRight') {
      this.step(-1);
    }
  }

  private async showInLightbox(): Promise<void> {
    const item = this.lightboxItem();
    if (!item) return;
    this.lightboxError.set(null);
    const cached = this.cache.get(item.id);
    if (cached) {
      this.lightboxUrl.set(cached);
      return;
    }
    this.lightboxUrl.set(null);
    try {
      const blob = await firstValueFrom(this.api.content(this.familyId(), item.id));
      const url = this.cache.put(item.id, blob);
      this.urls.set(new Map(this.urls()).set(item.id, url));
      this.clearFailed(item.id);
      if (this.lightboxItem()?.id === item.id) this.lightboxUrl.set(url);
    } catch (error: unknown) {
      // The content route is read as a blob: its ProblemDetails arrives as a Blob (C-2: show the API's own text).
      const readable = await withParsedBlobError(error);
      if (this.lightboxItem()?.id === item.id)
        this.lightboxError.set(attachmentErrorText(readable, this.errorDisplay));
    }
  }

  // ─── download ─────────────────────────────────────────────────────────────────────────────
  protected readonly downloadingId = signal<string | null>(null);

  protected async download(item: BeneficiaryAttachmentItem): Promise<void> {
    this.downloadingId.set(item.id);
    try {
      await downloadFile(this.http, this.api.contentUrl(this.familyId(), item.id), {
        fallbackName: item.originalName,
      });
    } catch (error: unknown) {
      this.toast.show(
        attachmentErrorText(await withParsedBlobError(error), this.errorDisplay),
        'danger',
      );
    } finally {
      this.downloadingId.set(null);
    }
  }

  // ─── upload ───────────────────────────────────────────────────────────────────────────────
  protected readonly title = signal('');
  protected readonly chosen = signal<File | null>(null);
  protected readonly uploading = signal(false);
  protected readonly progress = signal<number | null>(null);
  protected readonly uploadError = signal<string | null>(null);
  protected readonly triedUpload = signal(false);
  /** Bumped after an upload so the file drop renders fresh (it keeps the chosen name otherwise). */
  protected readonly dropKey = signal(0);
  protected readonly full = computed(() => this.items().length >= ATTACHMENT_LIMIT);
  protected readonly titleError = computed(() => {
    if (!this.triedUpload()) return null;
    const t = this.title().trim();
    if (!t) return 'عنوان المرفق مطلوب.';
    if (t.length > ATTACHMENT_TITLE_MAX)
      return `عنوان المرفق لا يزيد على ${ATTACHMENT_TITLE_MAX} حرفًا.`;
    return null;
  });

  protected readonly uploadOpen = signal(false);

  protected pick(file: File): void {
    this.chosen.set(file);
    this.uploadError.set(null);
    this.triedUpload.set(false);
    this.uploadOpen.set(true);
  }

  /** The dialog closed without uploading: the drop zone forgets the file. */
  protected cancelUpload(): void {
    if (this.uploading()) return;
    this.chosen.set(null);
    this.title.set('');
    this.dropKey.update((k) => k + 1);
  }

  protected async upload(): Promise<void> {
    if (this.uploading()) return;
    this.triedUpload.set(true);
    const file = this.chosen();
    const title = this.title().trim();
    if (this.titleError()) return;
    if (!file) {
      this.uploadError.set('اختر ملفًا للرفع.');
      return;
    }
    this.uploading.set(true);
    // A % only when the backend reports upload progress (the default fetch backend reports none).
    this.progress.set(null);
    this.uploadError.set(null);
    try {
      await new Promise<void>((resolve, reject) => {
        this.api.upload(this.familyId(), file, title).subscribe({
          next: (event) => {
            if (event.type === HttpEventType.UploadProgress && event.total)
              this.progress.set(Math.round((100 * event.loaded) / event.total));
          },
          error: reject,
          complete: resolve,
        });
      });
      this.toast.show('تم رفع المرفق.', 'success');
      this.uploadOpen.set(false);
      this.title.set('');
      this.chosen.set(null);
      this.triedUpload.set(false);
      this.dropKey.update((k) => k + 1);
      this.list.reload();
    } catch (error: unknown) {
      this.uploadError.set(attachmentErrorText(error, this.errorDisplay));
      if (error instanceof HttpErrorResponse && error.status === 409) this.list.reload();
    } finally {
      this.uploading.set(false);
      this.progress.set(null);
    }
  }

  // ─── remove (BR-007 exception #2) ─────────────────────────────────────────────────────────
  private readonly confirm = viewChild.required(AmsConfirmDialog);
  protected readonly removing = signal<BeneficiaryAttachmentItem | null>(null);
  protected readonly removeBusy = signal(false);

  protected async remove(item: BeneficiaryAttachmentItem): Promise<void> {
    this.removing.set(item);
    if (!(await this.confirm().request())) {
      this.removing.set(null);
      return;
    }
    this.removeBusy.set(true);
    try {
      await firstValueFrom(this.api.remove(this.familyId(), item.id));
      if (this.lightboxItem()?.id === item.id) this.closeLightbox();
      this.toast.show('تم حذف المرفق.', 'success');
      this.list.reload();
    } catch (error: unknown) {
      this.toast.show(attachmentErrorText(error, this.errorDisplay), 'danger');
    } finally {
      this.removeBusy.set(false);
      this.confirm().close();
      this.removing.set(null);
    }
  }
}
