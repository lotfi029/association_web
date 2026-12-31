import { HttpClient, HttpErrorResponse, type HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { type Observable, firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, wasDone } from '@core/errors/lost-answer';
import { sessionNeutral } from '@core/http/session-neutral';
import { readJson, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';
import { newUuid } from '@util/uuid';

const DEVICES = '/api/notifications/devices';
/** The browser's own small script (`public/push-sw.js`). */
const SCRIPT = '/push-sw.js';
/** The number this browser is known by; it says nothing about the person. There is none until «تفعيل» is pressed here. */
const NUMBER_KEY = 'ams.push.device';

const CHANGED = 'التغيير حُفظ';

export type PushProblem = 'unsupported' | 'blocked' | 'failed';

/** Also false on a page that is not `https`, and in Safari on an iPhone outside the home screen. */
const canPush = (): boolean => typeof Notification !== 'undefined' && typeof PushManager !== 'undefined' && !!navigator.serviceWorker;
const permissionNow = (): NotificationPermission => (canPush() ? Notification.permission : 'default');

/** From the shell's start to its end: one person, and the server's key. */
class Visit {
  /** Null until it is known. */
  readonly isOn = signal<boolean | null>(null);
  readonly busy = signal(false);
  /** The last press on «تفعيل» did not get there. */
  readonly failed = signal(false);
  constructor(readonly key: string) {}
}

/**
 * Web push on this device (association_docs#307). The shell starts it with the server's key; with none, nothing about push shows. A device
 * that was turned on here before is registered again at each start, for the person who is signed in now.
 */
@Injectable({ providedIn: 'root' })
export class PushDevice {
  private readonly http = inject(HttpClient);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly visit = signal<Visit | null>(null);
  private readonly permission = signal<NotificationPermission>('default');

  /** Whether anything about push shows. */
  readonly available = computed(() => this.visit() !== null);
  /** Null until it is known. */
  readonly isOn = computed(() => (this.permission() === 'denied' ? false : (this.visit()?.isOn() ?? null)));
  /** A press is on its way. */
  readonly busy = computed(() => this.visit()?.busy() ?? false);
  /** Why it cannot be on here now; null: nothing known stands in the way. */
  readonly problem = computed<PushProblem | null>(() => {
    if (!canPush()) return 'unsupported';
    if (this.permission() === 'denied') return 'blocked';
    return this.visit()?.failed() ? 'failed' : null;
  });

  /** The person may have changed it in the browser's settings, and come back. */
  private readonly onVisibility = (): void => {
    const [visit, before, now] = [this.visit(), this.permission(), permissionNow()];
    if (!visit || now === before) return;
    this.permission.set(now);
    // The old address ended when it was blocked.
    if (now === 'granted') void this.registerAgain(visit);
  };

  start(key: string): void {
    const visit = new Visit(key);
    this.visit.set(visit);
    this.permission.set(permissionNow());
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.registerAgain(visit);
  }

  stop(): void {
    this.visit.set(null);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** The person pressed. The browser asks them its own question only here. */
  async turnOn(): Promise<void> {
    const visit = this.visit();
    if (!visit || !canPush() || visit.busy()) return;
    visit.busy.set(true);
    visit.failed.set(false);
    try {
      this.permission.set(await Notification.requestPermission());
      if (this.permission() !== 'granted') return;
      const number = readJson<string | null>(NUMBER_KEY, null) ?? newUuid();
      writeJson(NUMBER_KEY, number);
      await this.register(visit, number);
      await this.change(visit, number, true);
    } catch {
      visit.failed.set(true);
    } finally {
      visit.busy.set(false);
    }
  }

  /** The address stays, so turning it on again needs no question of the browser. */
  async turnOff(): Promise<void> {
    const visit = this.visit();
    const number = readJson<string | null>(NUMBER_KEY, null);
    if (!visit || number === null || visit.busy()) return;
    visit.busy.set(true);
    try {
      await this.change(visit, number, false);
    } catch (error) {
      if (this.visit() !== visit) return;
      if (noAnswer(error)) this.toast.show(mayBeDone(CHANGED), 'danger');
      else if (error instanceof HttpErrorResponse) this.errors.toastFor(error);
    } finally {
      visit.busy.set(false);
    }
  }

  /** When the answer is lost the device is registered again, which says how it stands now. */
  private async change(visit: Visit, number: string, isOn: boolean): Promise<void> {
    try {
      await this.send(visit, this.http.put<void>(`${DEVICES}/${number}/on`, { isOn }));
      visit.isOn.set(isOn);
    } catch (error) {
      if (!noAnswer(error)) throw error;
      await this.register(visit, number).catch(() => undefined);
      if (visit.isOn() !== isOn) throw error;
      this.toast.show(wasDone(CHANGED), 'success');
    }
  }

  /** Tells the API that this person is on this device now, and the address it has today: the browser may have renewed it. The page does this
   * by itself, so it asks nobody and says nothing. */
  private async registerAgain(visit: Visit): Promise<void> {
    const number = readJson<string | null>(NUMBER_KEY, null);
    if (number === null || this.permission() !== 'granted') return visit.isOn.set(false);
    await this.register(visit, number, sessionNeutral()).catch(() => visit.isOn.set(false));
  }

  private async register(visit: Visit, number: string, context?: HttpContext): Promise<void> {
    const { endpoint, keys } = (await addressWith(visit.key)).toJSON();
    const body = { endpoint, p256dh: keys?.['p256dh'], auth: keys?.['auth'] };
    const { isOn } = await this.send(visit, this.http.put<{ readonly isOn: boolean }>(`${DEVICES}/${number}`, body, { context }));
    visit.isOn.set(isOn);
  }

  /** Nothing is sent for a person who left meanwhile: the next one may be signed in by now. */
  private async send<T>(visit: Visit, request: Observable<T>): Promise<T> {
    if (this.visit() !== visit) throw new Error('the person left');
    return firstValueFrom(request);
  }
}

/** The push address of this browser, made with the server's key. */
async function addressWith(key: string): Promise<PushSubscription> {
  await navigator.serviceWorker.register(SCRIPT, { updateViaCache: 'none' });
  const { pushManager } = await navigator.serviceWorker.ready;
  const now = await pushManager.getSubscription();
  const madeWith = now?.options?.applicationServerKey;
  // The browser refuses a second key beside the first.
  const isOld = !!madeWith && base64Url(madeWith) !== key;
  if (now && !isOld) return now;
  await now?.unsubscribe();
  return pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

const base64Url = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
