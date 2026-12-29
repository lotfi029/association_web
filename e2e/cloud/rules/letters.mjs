// The letters of the action words against the middle of their button, on every page. A picture is slow, and the same word in the
// same button looks the same everywhere, so each distinct button is read from a picture once.
import { ink, ROOM, SIDE, UP } from './ink.mjs';

/** `read(page, found, w)`: the faults among the buttons `found` (from `letters` in `measure.mjs`), those on the screen now. */
export function letterReader() {
  const known = new Map();
  let pictures = 0;
  /** What `ink` reads from a picture of the page as it stands now. On a busy computer the browser may still give the picture from before the last change
   * (a page made narrower stood 16px to the side in it): each one has a colour of its own in the corner, and one with another colour is taken again. */
  const read = async (page, clip, ask) => {
    for (let turn = 0; turn < 10; turn++) {
      const n = ++pictures * 7;
      const mark = [n % 256, (n >> 8) % 256, (n * 13) % 256];
      await page.evaluate(({ c, x, y }) => {
        const spot = document.getElementById('__spot') ?? document.documentElement.appendChild(Object.assign(document.createElement('div'), { id: '__spot' }));
        spot.style.cssText = `position:fixed;z-index:2147483647;pointer-events:none;left:${x}px;top:${y}px;width:3px;height:3px;background:rgb(${c})`;
      }, { c: mark, ...clip });
      const png = (await page.screenshot({ clip, timeout: 30_000 })).toString('base64');
      const said = await ask(png, mark);
      if (said) return said;
    }
    throw new Error('the browser gave no picture of the page as it stands');
  };
  const learn = async (page, found, w) => {
    const fresh = [...new Map(found.filter((b) => b.seen && !known.has(b.key)).map((b) => [b.key, b])).values()];
    if (!fresh.length) return;
    const where = (b) => `${b.key} ${b.x} ${b.y} ${b.seen}`;
    // Around them, with room for the mark in its corner.
    const [x, y] = ['x', 'y'].map((k) => Math.max(0, Math.min(...fresh.map((b) => b[k])) - 4));
    const clip = { x, y, width: Math.max(...fresh.map((b) => b.x + b.w)) + 1 - x, height: Math.max(...fresh.map((b) => b.y + b.h)) + 1 - y };
    const inked = await read(page, clip, async (png, mark) => {
      // Only a button that stands where it stood: a page that moved in between gives a picture of something else.
      const after = new Set((await page.evaluate((x) => window.__letters(x), w)).map(where));
      const boxes = fresh.filter((b) => after.has(where(b))).map(({ fault, ...b }) => ({ ...b, x: b.x - x, y: b.y - y, from: b.from - x, to: b.to - x }));
      return page.evaluate(ink, { png, boxes, scale: 1, mark });
    });
    for (const r of inked) known.set(r.key, r);
  };
  return async (page, found, w) => {
    await learn(page, found, w);
    // The catalogue is longer than the screen: go to each button that is not on it yet. One of them shows its neighbours too.
    if (w.mayScroll) {
      const tried = new Set();
      for (let b = found.find((x) => !known.has(x.key)); b; b = found.find((x) => !known.has(x.key) && !tried.has(x.key))) {
        tried.add(b.key);
        await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), b.y - w.height / 2);
        await learn(page, await page.evaluate((x) => window.__letters(x), w), w);
      }
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }));
    }
    return found.flatMap((b) => {
      const r = known.get(b.key);
      if (!r || !Number.isFinite(r.dy)) return [];
      const says = [];
      if (Math.abs(r.dy) > UP + ROOM) says.push(`${Math.abs(r.dy).toFixed(2)}px ${r.dy > 0 ? 'below' : 'above'} the middle`);
      if (!b.icon && Math.abs(r.dx) > SIDE + ROOM) says.push(`${Math.abs(r.dx).toFixed(2)}px to the side`);
      return says.length ? [{ ...b.fault, says: `its letters are ${says.join(' and ')}` }] : [];
    });
  };
}
