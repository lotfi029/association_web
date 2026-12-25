import { ApplicationRef, type ComponentRef, EnvironmentInjector, type Injector, type Type, createComponent, inject } from '@angular/core';
import { NavigationStart, Router } from '@angular/router';

/** One window at a time over the current page, for the windows a feature opens but another feature owns. */
export interface WindowHost {
  /** Closes the window on screen and says how to know, once the new one is loaded, that it is no longer wanted. */
  ask(): () => boolean;
  /** `around` replaces the host's own `elementInjector` for this window. */
  show<T>(type: Type<T>, inputs: Readonly<Record<string, unknown>>, around?: Injector): ComponentRef<T>;
  close(): void;
  isOpen(window: ComponentRef<unknown>): boolean;
}

/** Creates windows on demand at the app root and destroys them when they close or the page is left. Call it in an injection
 * context; `elementInjector` carries what the windows inject from around them. */
export function windowHost(elementInjector?: Injector): WindowHost {
  const appRef = inject(ApplicationRef);
  const environmentInjector = inject(EnvironmentInjector);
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
    show(type, inputs, around = elementInjector) {
      close();
      const ref = createComponent(type, { environmentInjector, elementInjector: around });
      for (const [name, value] of Object.entries(inputs)) ref.setInput(name, value);
      appRef.attachView(ref.hostView);
      document.body.appendChild(ref.location.nativeElement as HTMLElement);
      current = ref;
      return ref;
    },
    isOpen: (window) => current === window,
  };
}
