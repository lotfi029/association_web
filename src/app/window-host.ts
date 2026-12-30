import { ApplicationRef, type ComponentRef, EnvironmentInjector, Injector, type Type, createComponent, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';

/** One window at a time over the current page, for the windows a feature opens but another feature owns. */
export interface WindowHost {
  /** Closes the window on screen and says how to know, once the new one is loaded, that it is no longer wanted. */
  ask(): () => boolean;
  show<T>(type: Type<T>, inputs: Readonly<Record<string, unknown>>): ComponentRef<T>;
  close(): void;
  isOpen(window: ComponentRef<unknown>): boolean;
}

/** Creates windows on demand at the app root and destroys them when they close or the page is left. They are made outside the routes,
 * so it gives them the placement at the side, also to the ones built on `ams-dialog`. Call it in an injection context. */
export function sideWindowHost(): WindowHost {
  const appRef = inject(ApplicationRef);
  const environmentInjector = inject(EnvironmentInjector);
  const elementInjector = Injector.create({ providers: [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' }], parent: environmentInjector });
  let current: ComponentRef<unknown> | null = null;
  /** Counts what was asked for: a window still loading when another is opened, or the page is left, never appears. */
  let asked = 0;

  const close = () => {
    asked++;
    if (!current) return;
    appRef.detachView(current.hostView);
    current.destroy();
    current = null;
  };
  inject(Router).events.subscribe((event) => {
    if (event instanceof NavigationStart) close();
  });

  return {
    close,
    ask() {
      close();
      const mine = asked;
      return () => mine !== asked;
    },
    show(type, inputs) {
      close();
      const ref = createComponent(type, { environmentInjector, elementInjector });
      for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
      appRef.attachView(ref.hostView);
      document.body.appendChild(ref.location.nativeElement as HTMLElement);
      current = ref;
      return ref;
    },
    isOpen: (window) => current === window,
  };
}
