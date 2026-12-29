import { onTestFinished } from 'vitest';

/**
 * For a spec: what a page brings into sight with `scrollIntoView`, which the test page (jsdom) does not have.
 *
 * The stand-in goes on `HTMLElement.prototype` and is taken off when the test ends, leaving that prototype as it was. Test
 * files share one page, so a stand-in left behind, or put back as an own `undefined`, hides the one a later file puts on
 * `Element.prototype`: that file then sees nothing brought into sight, and only when it runs after the first.
 */
export function watchScrollIntoView(read: (el: HTMLElement) => string = (el) => (el.textContent ?? '').trim()): string[] {
  const seen: string[] = [];
  const proto = HTMLElement.prototype;
  const before = Object.getOwnPropertyDescriptor(proto, 'scrollIntoView');
  Object.defineProperty(proto, 'scrollIntoView', {
    configurable: true,
    writable: true,
    value: function (this: HTMLElement): void {
      seen.push(read(this));
    },
  });
  onTestFinished(() => {
    if (before) Object.defineProperty(proto, 'scrollIntoView', before);
    else delete (proto as { scrollIntoView?: unknown }).scrollIntoView;
  });
  return seen;
}
