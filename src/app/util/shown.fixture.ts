/** For specs: resolves once `done` is true of the page, asked again after each change under `el`. It polls nothing and has
 * no deadline of its own, so a slow machine only makes it later. */
export function shown(el: Element, done: () => boolean): Promise<void> {
  return new Promise((resolve) => {
    if (done()) return resolve();
    const observer = new MutationObserver(() => {
      if (!done()) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(el, { subtree: true, childList: true, attributes: true, characterData: true });
  });
}
