import { EnvironmentInjector, Injector, inject } from '@angular/core';
import type { CloseProgram } from '@core/nav/close-program';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { windowHost } from './window-host';

/** The app root's `CLOSE_PROGRAM`: the closing window created on demand over the current page or window, in its feature's own chunk. */
export function closeProgram(): CloseProgram {
  const host = windowHost(Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: inject(EnvironmentInjector) }));
  return {
    open(program, closed) {
      const left = host.ask();
      void import('@features/sponsors/engine/sponsorships/spn-close-window').then(({ SpnCloseWindow }) => {
        if (left()) return;
        const { instance } = host.show(SpnCloseWindow, { program });
        instance.dismissed.subscribe(() => host.close());
        instance.done.subscribe(() => {
          host.close();
          closed();
        });
      });
    },
  };
}
