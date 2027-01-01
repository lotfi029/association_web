import { HttpClient, HttpErrorResponse, type HttpContext } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { type Observable, firstValueFrom, from, switchMap, timeout } from 'rxjs';
import { TokenStore } from '@core/auth/token-store';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, wasDone } from '@core/errors/lost-answer';
import { sessionNeutral } from '@core/http/session-neutral';
import { inIphoneBrowser } from '@util/apple-device';
import { readJson, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';
import { newUuid } from '@util/uuid';

const DEVICES = '/api/notifications/devices';
/** The browser's own small script (`public/push-sw.js`). */
const SCRIPT = '/push-sw.js';
/** The number this browser is known by; it says nothing about the person. There is none until «تفعيل» is pressed here. */
const NUMBER_KEY = 'ams.push.device';

const CHANGED = 'التغيير حُفظ';
/** How long someone who signs out waits for the API at most, and then for the browser. */
const LEAVES_WITHIN_MS = 5000;
/** The page heard nothing of its device: how long it waits before it asks again, each time. After the last one it asks when the person comes back. */
const ASKS_AGAIN_MS = [5_000, 30_000, 120_000];
/** The API answered and says no. Any other failure leaves open how the device stands. */
const isRefused = (error: unknown): boolean => error instanceof HttpErrorResponse && error.status >= 400 && error.status < 500 && ![401, 408, 429].includes(error.status);

/** `not-on-home-screen`: an iPhone shows them only for an app on its home screen. */
export type PushProblem = 'not-on-home-screen' | 'unsupported' | 'blocked' | 'failed';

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
  /** Settled when no registration is on its way. */
  registered: Promise<unknown> = Promise.resolve();
  /** The page is registering the device by itself. */
  asking = false;
  /** When it does so again. */
  next: ReturnType<typeof setTimeout> | undefined;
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
  private readonly tokens = inject(TokenStore);
  private readonly visit = signal<Visit | null>(null);
  /** The person left the shell and is still signed in («كلمة مرور جديدة»): what the sign-out button there needs. */
  private outside: Visit | null = null;
  private readonly permission = signal<NotificationPermission>('default');

  /** Whether anything about push shows. */
  readonly available = computed(() => this.visit() !== null);
  /** Null until it is known. */
  readonly isOn = computed(() => (this.permission() === 'denied' ? false : (this.visit()?.isOn() ?? null)));
  /** A press is on its way. */
  readonly busy = computed(() => this.visit()?.busy() ?? false);
  /** «تفعيل» can be pressed here. */
  readonly canTurnOn = computed(() => !['not-on-home-screen', 'unsupported'].includes(this.problem() ?? ''));
  /** Why it cannot be on here now; null: nothing known stands in the way. */
  readonly problem = computed<PushProblem | null>(() => {
    if (inIphoneBrowser()) return 'not-on-home-screen';
    if (!canPush()) return 'unsupported';
    if (this.permission() === 'denied') return 'blocked';
    return this.visit()?.failed() ? 'failed' : null;
  });

  /** The person comes back: they may have changed it in the browser's settings, and a page that lost the connection has it again. */
  private readonly onVisibility = (): void => {
    const [visit, before, now] = [this.visit(), this.permission(), permissionNow()];
    if (!visit) return;
    this.permission.set(now);
    // The old address ended when it was blocked.
    if (now !== before && now === 'granted') return void this.registerAgain(visit);
    if (document.visibilityState === 'visible' && visit.isOn() === null && !visit.asking && !visit.busy()) void this.registerAgain(visit);
  };

  start(key: string): void {
    const visit = new Visit(key);
    clearTimeout(this.visit()?.next);
    this.outside = null;
    this.visit.set(visit);
    this.permission.set(permissionNow());
    document.addEventListener('visibilitychange', this.onVisibility);
    void this.registerAgain(visit);
  }

  stop(): void {
    const visit = this.visit();
    clearTimeout(visit?.next);
    this.outside = this.tokens.isAuthenticated() ? (visit ?? this.outside) : null;
    this.visit.set(null);
    document.removeEventListener('visibilitychange', this.onVisibility);
  }

  /** The person leaves by the sign-out button, still signed in: this device gets nothing more for them until they sign in here again. */
  async leave(): Promise<void> {
    const [visit, number] = [this.visit() ?? this.outside, readJson<string | null>(NUMBER_KEY, null)];
    this.stop();
    this.outside = null;
    if (number === null) return;
    try {
      // The API was never heard, or has no key now: it is asked nothing.
      if (!visit) throw new Error('no key');
      const pause = this.http.put<void>(`${DEVICES}/${number}/paused`, null);
      // After a registration that is on its way: that one ends a pause.
      await firstValueFrom(from(visit.registered).pipe(switchMap(() => pause), timeout(LEAVES_WITHIN_MS)));
    } catch {
      // The API may still send here. What it sends reaches nobody, and the next sign-in here makes a new address.
      await firstValueFrom(from(giveUpAddress()).pipe(timeout(LEAVES_WITHIN_MS))).catch(() => undefined);
    }
  }

  /** The person pressed. The browser asks them its own question only here. */
  async turnOn(): Promise<void> {
    const visit = this.visit();
    if (!visit || !canPush() || visit.busy()) return;
    visit.busy.set(true);
    visit.failed.set(false);
    clearTimeout(visit.next);
    let isAsked = false;
    try {
      this.permission.set(await Notification.requestPermission());
      if (this.permission() !== 'granted') return;
      const number = readJson<string | null>(NUMBER_KEY, null) ?? newUuid();
      writeJson(NUMBER_KEY, number);
      await this.register(visit, number);
      isAsked = true;
      await this.change(visit, number, true);
    } catch (error) {
      if (this.visit() !== visit) return;
      if (isAsked && noAnswer(error)) this.toast.show(mayBeDone(CHANGED), 'danger');
      else if (error instanceof HttpErrorResponse && !noAnswer(error)) this.errors.toastFor(error);
      else visit.failed.set(true);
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
      await this.register(visit, number).catch(() => this.askLater(visit));
      if (visit.isOn() !== isOn) throw error;
      this.toast.show(wasDone(CHANGED), 'success');
    }
  }

  /** Tells the API that this person is on this device now, and the address it has today: the browser may have renewed it. The page does this
   * by itself, so it asks nobody and says nothing. */
  private async registerAgain(visit: Visit, failures = 0): Promise<void> {
    const number = readJson<string | null>(NUMBER_KEY, null);
    if (number === null || this.permission() !== 'granted') return visit.isOn.set(false);
    clearTimeout(visit.next);
    visit.asking = true;
    try {
      await this.register(visit, number, sessionNeutral());
    } catch (error) {
      if (isRefused(error)) visit.isOn.set(false);
      else this.askLater(visit, failures);
    } finally {
      visit.asking = false;
    }
  }

  /** Nobody knows now whether it is on here, so nothing says that it is off. */
  private askLater(visit: Visit, failures = 0): void {
    visit.isOn.set(null);
    clearTimeout(visit.next);
    if (this.visit() === visit && failures < ASKS_AGAIN_MS.length) visit.next = setTimeout(() => void this.registerAgain(visit, failures + 1), ASKS_AGAIN_MS[failures]);
  }

  private register(visit: Visit, number: string, context?: HttpContext): Promise<void> {
    const registering = this.sendAddress(visit, number, context);
    visit.registered = registering.catch(() => undefined);
    return registering;
  }

  private async sendAddress(visit: Visit, number: string, context?: HttpContext): Promise<void> {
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

/** Nothing sent to it is shown from here on, also when the push server cannot be told. */
async function giveUpAddress(): Promise<void> {
  const script = await navigator.serviceWorker?.getRegistration(SCRIPT);
  await (await script?.pushManager.getSubscription())?.unsubscribe();
}

const base64Url = (bytes: ArrayBuffer): string => btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
