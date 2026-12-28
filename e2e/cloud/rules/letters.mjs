// The letters of the action words against the middle of their button, on every page. A picture is slow, and the same word in the
// same button looks the same everywhere, so each distinct button is read from a picture once.
import { ink, ROOM, SIDE, UP } from './ink.mjs';

/** `read(page, found, w)`: the faults among the buttons `found` (from `letters` in `measure.mjs`), those on the screen now. */
export function letterReader() {
  const known = new Map();
  const learn = async (page, found, w) => {
    const fresh = [...new Map(found.filter((b) => b.seen && !known.has(b.key)).map((b) => [b.key, b])).values()];
    if (!fresh.length) return;
    const png = (await page.screenshot({ timeout: 10_000 })).toString('base64');
    // Only a button that stands where it stood: a page that moved in between gives a picture of something else.
    const where = (b) => `${b.key} ${b.x} ${b.y} ${b.seen}`;
    const after = new Set((await page.evaluate((x) => window.__letters(x), w)).map(where));
    const boxes = fresh.filter((b) => after.has(where(b))).map(({ fault, ...b }) => b);
    for (const r of await page.evaluate(ink, { png, boxes, scale: 1 })) known.set(r.key, r);
  };
  return async (page, found, w) => {
    await learn(page, found, w);
    // The catalogue is longer than the screen: go down it for the buttons that are not on the screen yet.
    if (w.mayScroll && found.some((b) => !known.has(b.key))) {
      const end = await page.evaluate(() => document.documentElement.scrollHeight);
      for (let y = 0; y < end; y += Math.floor(w.height * 0.8)) {
        await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), y);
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
