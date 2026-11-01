/**
 * BS-W3 (W-R3): the attachment thumbnails' plumbing, kept free of Angular so it is unit-tested as is.
 * - `BlobUrlCache`: object URLs by attachment id, least recently used first out. Every URL it creates is revoked exactly
 *   once — on eviction, on `delete` / `retain` (a reload dropped the row) and on `clear` (the tab is destroyed) — so the
 *   page's create count equals its revoke count once the tab closes.
 * - `FetchQueue`: at most `limit` tasks run at a time (4 thumbnails in flight); the rest wait in order.
 */
export class BlobUrlCache {
  private readonly urls = new Map<string, string>();

  constructor(
    readonly max: number,
    private readonly onEvict: (id: string) => void = () => undefined,
    private readonly create: (blob: Blob) => string = (b) => URL.createObjectURL(b),
    private readonly revoke: (url: string) => void = (u) => URL.revokeObjectURL(u),
  ) {}

  get size(): number {
    return this.urls.size;
  }

  has(id: string): boolean {
    return this.urls.has(id);
  }

  /** The URL, marked as most recently used. */
  get(id: string): string | null {
    const url = this.urls.get(id);
    if (url === undefined) return null;
    this.urls.delete(id);
    this.urls.set(id, url);
    return url;
  }

  /** Stores the blob's URL (replacing and revoking an older one for the same id), evicting the oldest beyond `max`. */
  put(id: string, blob: Blob): string {
    this.delete(id);
    const url = this.create(blob);
    this.urls.set(id, url);
    while (this.urls.size > this.max) {
      const oldest = this.urls.keys().next().value as string;
      this.delete(oldest);
      this.onEvict(oldest);
    }
    return url;
  }

  delete(id: string): void {
    const url = this.urls.get(id);
    if (url === undefined) return;
    this.urls.delete(id);
    this.revoke(url);
  }

  /** Keeps only these ids (a list reload): the others are revoked. */
  retain(ids: Iterable<string>): void {
    const keep = new Set(ids);
    for (const id of [...this.urls.keys()]) if (!keep.has(id)) this.delete(id);
  }

  clear(): void {
    for (const id of [...this.urls.keys()]) this.delete(id);
  }
}

export class FetchQueue {
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  private stopped = false;

  constructor(readonly limit: number) {}

  get inFlight(): number {
    return this.running;
  }

  get queued(): number {
    return this.waiting.length;
  }

  /** Runs `task` when a slot is free. A stopped queue (the tab was destroyed) drops waiting tasks: they never start. */
  run<T>(task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const start = () => {
        if (this.stopped) {
          reject(new Error('stopped'));
          return;
        }
        this.running++;
        task().then(resolve, reject).finally(() => {
          this.running--;
          this.waiting.shift()?.();
        });
      };
      if (this.running < this.limit) start();
      else this.waiting.push(start);
    });
  }

  stop(): void {
    this.stopped = true;
    for (const start of this.waiting.splice(0)) start();
  }
}

/** The file-type badge for a non-image row: PDF / Word / Excel by extension, else the generic file. */
export function fileKind(name: string): 'pdf' | 'word' | 'excel' | 'other' {
  const ext = (name.split('.').pop() ?? '').toLowerCase();
  if (ext === 'pdf') return 'pdf';
  if (ext === 'doc' || ext === 'docx') return 'word';
  if (ext === 'xls' || ext === 'xlsx') return 'excel';
  return 'other';
}

/** A size in Latin digits with an Arabic unit: «820 بايت», «12.4 ك.ب», «3.1 م.ب». */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} بايت`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} ك.ب`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} م.ب`;
}
