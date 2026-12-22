import { Injectable, signal } from '@angular/core';
import type { NeedDto } from '@data/beneficiaries/models/need.model';

export type NeedPressMode = 'execute' | 'buy';

/** The outcome of one press for the screen: per-need refusals (the server's Arabic sentence) and how many documents. */
export interface NeedPressOutcome {
  readonly made: number;
  readonly refused: Readonly<Record<string, string>>;
}

/** What the confirmation window was opened for. */
export interface NeedPressRequest {
  readonly mode: NeedPressMode;
  readonly needs: readonly NeedDto[];
  readonly answer: (outcome: NeedPressOutcome | null) => void;
}

/**
 * «تنفيذ» / «شراء» for one or many needs: every button calls `run`, which opens the one confirmation window
 * (`app-need-press-window`, mounted by the need window) and resolves with what was made, or null when the user went back.
 */
@Injectable({ providedIn: 'root' })
export class NeedPressRunner {
  readonly request = signal<NeedPressRequest | null>(null);
  /** True while the documents are being made (the lists disable their buttons). */
  readonly busy = signal(false);

  run(mode: NeedPressMode, needs: readonly NeedDto[]): Promise<NeedPressOutcome | null> {
    this.request()?.answer(null);
    return new Promise((answer) => this.request.set({ mode, needs, answer }));
  }
}
