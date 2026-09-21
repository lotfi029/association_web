import { Injectable, signal } from '@angular/core';

export type ToastKind = 'info' | 'success' | 'danger';

export interface ToastMessage {
  readonly id: number;
  readonly text: string;
  readonly kind: ToastKind;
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

  show(text: string, kind: ToastKind = 'info'): void {
    const id = this.nextId++;
    this._messages.update((list) => [...list, { id, text, kind }]);
    setTimeout(() => this.dismiss(id), 2400);
  }

  dismiss(id: number): void {
    this._messages.update((list) => list.filter((m) => m.id !== id));
  }
}
