import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'success' | 'danger';

/** NWF N5: a toast's one button (e.g. «فتح» on the document a press made). */
export interface ToastAction {
  readonly label: string;
  readonly run: () => void;
}

export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly kind: ToastKind;
  readonly action?: ToastAction;
}

/**
 * A generic, domain-free message queue — deliberately in `util/`, not `core/`, so both `core`
 * (the error interceptor, which has no business meaning of its own) and `ui` (the `ams-toast`
 * component that renders it) can import it without either reaching into the other. `ui` may
 * import only `util` (G1's boundary rule); this is exactly the kind of shared primitive that
 * rule is for.
 */
@Injectable({ providedIn: 'root' })
export class ToastBus {
  private nextId = 0;
  private readonly _messages = signal<readonly ToastMessage[]>([]);
  readonly messages = this._messages.asReadonly();

  /** A toast with an `action` stays 6 s (time to press it); a plain one 2.4 s. */
  show(text: string, kind: ToastKind = 'info', action?: ToastAction): void {
    const id = this.nextId++;
    this._messages.update((list) => [...list, action ? { id, text, kind, action } : { id, text, kind }]);
    setTimeout(() => this.dismiss(id), action ? 6000 : 2400);
  }

  dismiss(id: number): void {
    this._messages.update((list) => list.filter((m) => m.id !== id));
  }
}
