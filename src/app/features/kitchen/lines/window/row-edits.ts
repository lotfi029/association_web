import { HttpErrorResponse } from '@angular/common/http';
import { effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, SAFE_TO_REPEAT, wasDone } from '@core/errors/lost-answer';
import { savedBefore } from '@core/errors/request-key';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { LineStore, ROW_LABELS, type SentRow } from './line-store';

/** The key of the row that adds. */
export const NEW_ROW = 'new';

/** A read of its own beside the line's: made while `on`, and again with every `LineStore.reload()`, staying on screen meanwhile. */
export function lineRead<T>(read: (lineId: string) => Observable<T>, on: () => boolean) {
  const store = inject(LineStore);
  const res = safeRxResource({ params: () => (on() ? (store.id() ?? undefined) : undefined), stream: ({ params }) => read(params) });
  effect(() => {
    if (store.version()) untracked(() => res.reload());
  });
  return res;
}

/** The row that adds: its one-time number, the list it adds to, and what is chosen beside its draft (`put(null)` empties it). */
interface AddingRow<B> {
  readonly once: keyof typeof ROW_LABELS;
  readonly rows: () => readonly { readonly id: string }[] | undefined;
  readonly beside?: { get(): B; put(value: B | null): void };
}
interface TypedRow<D, B> {
  readonly draft: Partial<D>;
  readonly beside: B | undefined;
  readonly opened: boolean;
}

/**
 * The rows of a line that are edited in place (its extras, its other costs): what is typed over each, which one is open or
 * asked to go, and why the server refused one. Each row makes its own call, and the line is read again whatever the answer,
 * because a refusal means that the row on screen is out of date.
 */
export class RowEdits<D extends object, B = never> {
  private readonly store = inject(LineStore);
  private readonly messages = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly drafts = signal<Readonly<Record<string, Partial<D>>>>({});
  private readonly refusals = signal<Readonly<Record<string, string | null>>>({});
  readonly busy = this.store.busy;
  /** The row whose further fields show. */
  readonly opened = signal<string | null>(null);
  /** The row that asks before it goes. */
  readonly removing = signal<string | null>(null);

  constructor(private readonly adding: AddingRow<B>) {
    // A row built again after a read that failed shows what was sent and has no answer yet.
    effect(() => {
      const sent = this.store.sentRows()[adding.once];
      if (!sent || !this.store.once(adding.once).unanswered()) return;
      const { draft, beside, opened } = sent.typed as TypedRow<D, B>;
      untracked(() => {
        this.drafts.update((all) => ({ ...all, [NEW_ROW]: draft }));
        if (beside !== undefined) adding.beside?.put(beside);
        if (opened) this.opened.set(NEW_ROW);
        this.refuse(NEW_ROW, SAFE_TO_REPEAT);
      });
    });
    // The list shows the row whose answer was lost: it is in, so the next one is a request of its own.
    effect(() => {
      const [sent, rows] = [this.store.sentRows()[adding.once], adding.rows()];
      if (!sent?.known || !rows || this.busy()) return;
      const { known, like, done } = sent;
      if (!rows.some((row) => !known.has(row.id) && Object.entries(like).every(([k, v]) => (row as Record<string, unknown>)[k] === v))) return;
      untracked(() => {
        this.forgetSent();
        this.store.once(adding.once).renew();
        this.empty();
        this.refuse(NEW_ROW, wasDone(done));
      });
    });
  }
  private forgetSent(): void {
    this.store.unsay(this.adding.once);
    this.store.sentRows.update((all) => ({ ...all, [this.adding.once]: undefined }));
  }
  private empty(): void {
    this.forget(NEW_ROW);
    this.adding.beside?.put(null);
  }

  draft(id: string): Partial<D> {
    return this.drafts()[id] ?? {};
  }
  patch(id: string, change: Partial<D>): void {
    this.drafts.update((all) => ({ ...all, [id]: { ...all[id], ...change } }));
    this.refuse(id, null);
  }
  /** Why the row's last call was not made or was refused. */
  why(id: string): string | null {
    return this.refusals()[id] ?? null;
  }
  refuse(id: string, sentence: string | null): void {
    this.refusals.update((all) => ({ ...all, [id]: sentence }));
  }
  toggle(id: string): void {
    this.opened.update((open) => (open === id ? null : id));
  }
  askRemove(id: string): void {
    this.refuse(id, null);
    this.removing.set(id);
  }
  /** The row as it is stored. */
  forget(id: string): void {
    this.drafts.update((all) => ({ ...all, [id]: {} }));
    this.refuse(id, null);
    if (this.opened() === id) this.opened.set(null);
    if (this.removing() === id) this.removing.set(null);
  }

  /** Adds the row, then empties it. `like` is what tells it in the list, and `done` what may have happened when no answer came
   * («الصنف أُضيف إلى البند»). */
  async add(call: (key: string) => Observable<unknown>, like: SentRow['like'], success: string, done: string): Promise<void> {
    const rows = this.adding.rows();
    const typed: TypedRow<D, B> = { draft: this.draft(NEW_ROW), beside: this.adding.beside?.get(), opened: this.opened() === NEW_ROW };
    const sent = { known: rows ? new Set(rows.map((r) => r.id)) : null, like, done, typed };
    if (await this.send(NEW_ROW, this.store.once(this.adding.once).send(call, like), success, sent)) this.adding.beside?.put(null);
  }

  /** Makes the row's call; true when it went through. A refused row keeps what was typed. */
  async send(id: string, call: Observable<unknown>, success: string, sent?: SentRow): Promise<boolean> {
    if (this.busy()) return false;
    const step = sent ? { id: this.adding.once, number: this.store.once(this.adding.once).number, button: ROW_LABELS[this.adding.once] } : null;
    return this.store.calls.run(async (here) => {
      this.refuse(id, null);
      this.store.nextAction();
      try {
        await firstValueFrom(call, { defaultValue: null });
        if (sent && here()) this.forgetSent();
        this.forget(id);
        this.toast.show(success, 'success');
        return true;
      } catch (e) {
        const unsure = sent && noAnswer(e) ? sent : null;
        // The line says it too, for when it cannot be read again and the row goes with it.
        if (unsure && !this.store.sayLost(this.adding.once, unsure.done, here, step)) return false;
        const safe = this.store.holds(step);
        if (unsure && safe) this.store.sentRows.update((all) => ({ ...all, [this.adding.once]: unsure }));
        if (sent && !unsure && here()) this.store.unsay(this.adding.once);
        if (sent && savedBefore(e) && here()) this.forgetSent();
        this.refuse(id, unsure ? (safe ? SAFE_TO_REPEAT : mayBeDone(unsure.done)) : e instanceof HttpErrorResponse ? this.messages.refusalFor(e) : 'تعذّر الحفظ.');
        if (this.removing() === id) this.removing.set(null);
        return false;
      } finally {
        if (here()) this.store.reload();
      }
    });
  }
}
