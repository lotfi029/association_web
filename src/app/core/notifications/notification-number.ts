import { HttpClient, HttpEventType, HttpInterceptorFn } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Subscription, tap } from 'rxjs';
import { TokenStore } from '@core/auth/token-store';
import { sessionNeutral } from '@core/http/session-neutral';

const EVERY_MS = 60_000;
/** The server looks for what waits a moment after a save. */
const AFTER_SAVE_MS = 2500;

/**
 * How many notifications the person has not opened: the number on the bell «الإشعارات». Asked while the shell has that bell: at
 * once, every minute the page is visible, when it becomes visible again, and after the person's own save. The question never
 * renews the session and is not asked once the token is past its time, so a page left open still ends. A failed one says
 * nothing: the last number stays.
 */
@Injectable({ providedIn: 'root' })
export class NotificationNumber {
  private readonly http = inject(HttpClient);
  private readonly tokens = inject(TokenStore);

  private readonly _unread = signal<number | null>(null);
  /** Null until the first answer. */
  readonly unread = this._unread.asReadonly();

  private readonly _answers = signal(0);
  /** Goes up with each answer, also when the number stays: an open notification reads itself again with it. */
  readonly answers = this._answers.asReadonly();

  private timer: ReturnType<typeof setInterval> | null = null;
  private afterSave: ReturnType<typeof setTimeout> | undefined;
  private asking = Subscription.EMPTY;
  private readonly onVisibility = (): void => this.ask();

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => this.ask(), EVERY_MS);
    document.addEventListener('visibilitychange', this.onVisibility);
    this.ask();
  }

  stop(): void {
    if (this.timer === null) return;
    clearInterval(this.timer);
    this.timer = null;
    clearTimeout(this.afterSave);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.asking.unsubscribe();
    this._unread.set(null);
  }

  /** Asks now. The answer to an older question no longer counts. */
  ask(): void {
    if (this.timer === null || document.visibilityState !== 'visible' || this.tokens.isAccessTokenExpired()) return;
    this.asking.unsubscribe();
    this.asking = this.http.get<{ readonly unread: number }>('/api/notifications/unread-count', { context: sessionNeutral() }).subscribe({
      next: ({ unread }) => {
        this._unread.set(unread);
        this._answers.update((n) => n + 1);
      },
      error: () => undefined,
    });
  }

  /** Several saves in a row are one question. */
  askAfterSave(): void {
    clearTimeout(this.afterSave);
    this.afterSave = setTimeout(() => this.ask(), AFTER_SAVE_MS);
  }
}

/** What the person saves may finish what a notification waits for, or bring one. Signing in and the notifications' own marks do neither. */
export const notificationNumberInterceptor: HttpInterceptorFn = (req, next) => {
  if (req.method === 'GET' || req.method === 'HEAD' || !req.url.startsWith('/api/') || /^\/api\/(auth|notifications)\//.test(req.url)) return next(req);
  const number = inject(NotificationNumber);
  return next(req).pipe(
    tap((event) => {
      if (event.type === HttpEventType.Response) number.askAfterSave();
    }),
  );
};
