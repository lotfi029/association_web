import { HttpErrorResponse } from '@angular/common/http';
import { effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer } from '@core/errors/lost-answer';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { LineStore } from './line-store';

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

/**
 * The rows of a line that are edited in place (its extras, its other costs): what is typed over each, which one is open or
 * asked to go, and why the server refused one. Each row makes its own call, and the line is read again whatever the answer,
 * because a refusal means that the row on screen is out of date.
 */
export class RowEdits<D extends object> {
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

  /** Makes the row's call; true when it went through. A refused row keeps what was typed. A row that adds gives `lost`, what
   * may have happened when no answer came («الصنف أُضيف إلى البند»): sending it again could add it twice. */
  async send(id: string, call: Observable<unknown>, success: string, lost?: string): Promise<boolean> {
    if (this.busy()) return false;
    return this.store.calls.run(async (here) => {
      this.refuse(id, null);
      this.store.failure.set(null);
      try {
        await firstValueFrom(call, { defaultValue: null });
        this.forget(id);
        this.toast.show(success, 'success');
        return true;
      } catch (e) {
        const unsure = lost && noAnswer(e) ? lost : null;
        // The line says it too, for when it cannot be read again and the row goes with it.
        if (unsure && !this.store.sayLost(unsure, here)) return false;
        this.refuse(id, unsure ? mayBeDone(unsure) : e instanceof HttpErrorResponse ? this.messages.refusalFor(e) : 'تعذّر الحفظ.');
        if (this.removing() === id) this.removing.set(null);
        return false;
      } finally {
        if (here()) this.store.reload();
      }
    });
  }
}
