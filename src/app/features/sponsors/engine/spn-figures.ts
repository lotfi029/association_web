import type { Signal } from '@angular/core';
import { mediaSignal } from '@util/media';

/** The figures over a list move with its rows here: with less room than this they and the rows do not fit in one window. */
export function figuresRoll(): Signal<boolean> {
  return mediaSignal('(max-width: 900px), (max-height: 800px)');
}
