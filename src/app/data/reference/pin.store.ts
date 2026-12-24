import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, Signal, computed, effect, inject, signal, untracked } from '@angular/core';
import { Observable, Subscription, of, switchMap } from 'rxjs';
import { SessionResets } from '@core/auth/session-resets';
import { TokenStore } from '@core/auth/token-store';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { readJson, removeKey, writeJson } from '@util/safe-storage';
import { ToastBus } from '@util/toast-bus';

const PIN_KINDS = ['menuPins', 'createPins', 'reportPins'] as const;
/** The three lists of `GET /api/employees/me/preferences`: menu pages, create buttons, reports. */
export type PinKind = (typeof PIN_KINDS)[number];
type Pins = Readonly<Record<PinKind, readonly string[]>>;

interface Change {
  readonly kind: PinKind;
  /** The list after the change, from the list before it. */
  readonly apply: (ids: readonly string[]) => readonly string[];
}

export interface PinListOptions {
  readonly canOpen: (id: string) => boolean;
  readonly limit?: number;
  /** What the list shows while it has no pin to show. */
  readonly startWith?: () => readonly string[];
}

export interface PinList {
  /** The pins to show, in the order they were pinned. */
  readonly ids: Signal<readonly string[]>;
  /** The list is at its limit. */
  readonly full: Signal<boolean>;
  /** Pins `id`, or unpins it. */
  toggle(id: string): void;
}

const PREFERENCES = '/api/employees/me/preferences';
const KNOWN_KEY_PREFIX = 'ams.pins.';
/** Where this browser alone kept the menu's pins before the server did. */
const OLD_KEY_PREFIX = 'ams.sidebar.pins.';
/** The API's limits for one list. */
const MAX_IDS = 50;
const MAX_ID_LENGTH = 64;
const NONE: Pins = { menuPins: [], createPins: [], reportPins: [] };

/**
 * OP-71: the signed-in person's own pins, kept on the server. Read once after sign-in; until the read returns the last
 * known pins of this browser show (`ams.pins.<employeeId>`). A change shows at once and is saved, one save at a time for
 * each list; a refused one is taken back with a toast. The pins the browser kept before that are sent once, when the server
 * has none.
 */
@Injectable({ providedIn: 'root' })
export class PinStore {
  private readonly http = inject(HttpClient);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly tokenStore = inject(TokenStore);

  /** Whose pins to hold: nobody's until a first password is changed, as the API refuses every read before that. */
  private readonly person = computed(() => (this.tokenStore.mustChangePassword() ? null : this.permissions.employeeId()));
  private owner: string | null = null;

  /** The lists as the server last gave them. */
  private readonly saved = signal<Pins>(NONE);
  /** What the person changed since, oldest first, until the server has it. */
  private readonly changes = signal<readonly Change[]>([]);
  /** The server's lists have been read. Until then nothing is saved: a save replaces the whole list. */
  private known = false;
  private reading = false;
  private readonly saving = new Set<PinKind>();
  private requests = new Subscription();

  constructor() {
    this.follow();
    inject(SessionResets).register(() => this.follow());
    effect(() => {
      this.person();
      untracked(() => this.follow());
    });
  }

  /**
   * One kind of pin. A pin `canOpen` refuses is not shown and does not count towards `limit`; it stays saved, so it is
   * there again if the access comes back. With no pin to show, the list is `startWith`: nothing of it is saved until the
   * first change, which saves all of it with that change made, in one write.
   */
  list(kind: PinKind, options: PinListOptions): PinList {
    const { canOpen, limit = Infinity, startWith = () => [] } = options;
    const ids = computed(() => {
      const own = this.current(kind).filter(canOpen);
      return (own.length > 0 ? own : startWith()).slice(0, limit);
    });
    const full = computed(() => ids().length >= limit);
    return {
      ids,
      full,
      toggle: (id) => {
        const on = !ids().includes(id);
        if (!this.owner || (on && full())) return;
        const start = startWith();
        const apply = (now: readonly string[]): readonly string[] => {
          const from = now.some(canOpen) ? now : [...now, ...start];
          if (!on) return from.filter((x) => x !== id);
          return from.includes(id) ? from : [...from, id];
        };
        this.changes.update((all) => [...all, { kind, apply }]);
        this.save(kind);
      },
    };
  }

  /** Holds the pins of whoever is signed in now. The same person keeps theirs: a master-data write also resets. */
  private follow(): void {
    const person = this.person();
    if (person === this.owner) return;
    // Whatever is on its way belongs to the person before.
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.owner = person;
    this.known = false;
    this.reading = false;
    this.saving.clear();
    this.changes.set([]);
    this.saved.set(person ? lastKnown(person) : NONE);
    if (person) this.read();
  }

  /** What the server has, with the person's own changes on top. */
  private current(kind: PinKind): readonly string[] {
    return this.changes()
      .filter((c) => c.kind === kind)
      .reduce((ids, c) => c.apply(ids), this.saved()[kind]);
  }

  private read(): void {
    if (this.reading) return;
    this.reading = true;
    this.requests.add(
      this.readFromServer().subscribe({
        next: (pins) => {
          this.reading = false;
          this.known = true;
          this.keep(pins);
          removeKey(OLD_KEY_PREFIX + this.owner);
          for (const kind of PIN_KINDS) this.save(kind);
        },
        error: (error: unknown) => {
          this.reading = false;
          if (this.changes().length === 0) return;
          this.changes.set([]);
          this.sayNotSaved(error);
        },
      }),
    );
  }

  private readFromServer(): Observable<Pins> {
    const old = this.owner ? oldPins(this.owner) : [];
    return this.http
      .get<Pins>(PREFERENCES)
      .pipe(switchMap((pins) => (old.length > 0 && pins.menuPins.length === 0 ? this.put('menuPins', old) : of(pins))));
  }

  private put(kind: PinKind, ids: readonly string[]): Observable<Pins> {
    return this.http.put<Pins>(`${PREFERENCES}/${kind}`, { ids });
  }

  private save(kind: PinKind): void {
    if (!this.known) return this.read();
    const sent = this.changes().filter((c) => c.kind === kind);
    if (this.saving.has(kind) || sent.length === 0) return;
    this.saving.add(kind);
    const settle = (): void => {
      this.saving.delete(kind);
      this.changes.update((all) => all.filter((c) => !sent.includes(c)));
      this.save(kind);
    };
    this.requests.add(
      this.put(kind, this.current(kind)).subscribe({
        next: (pins) => {
          this.keep({ ...this.saved(), [kind]: pins[kind] });
          settle();
        },
        error: (error: unknown) => {
          this.sayNotSaved(error);
          settle();
        },
      }),
    );
  }

  private keep(pins: Pins): void {
    this.saved.set(pins);
    writeJson(KNOWN_KEY_PREFIX + this.owner, pins);
  }

  private sayNotSaved(error: unknown): void {
    const refusal = error instanceof HttpErrorResponse && this.errors.problemOf(error) ? this.errors.refusalFor(error) : '';
    this.toast.show(`لم يُحفظ تغيير المثبّتة، فعادت كما كانت. ${refusal}`.trim(), 'danger');
  }
}

/** This browser's copy of the person's pins, with anything that is not a list of ids left out. */
function lastKnown(person: string): Pins {
  const copy = readJson<Partial<Record<PinKind, unknown>> | null>(KNOWN_KEY_PREFIX + person, null);
  if (!copy) return { ...NONE, menuPins: oldPins(person) };
  return { menuPins: idsFrom(copy.menuPins), createPins: idsFrom(copy.createPins), reportPins: idsFrom(copy.reportPins) };
}

/** What the API would refuse is left out: it would refuse the whole list. */
function oldPins(person: string): readonly string[] {
  return idsFrom(readJson<unknown>(OLD_KEY_PREFIX + person, []))
    .filter((id) => id.trim() !== '' && id.length <= MAX_ID_LENGTH)
    .slice(0, MAX_IDS);
}

function idsFrom(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
}
