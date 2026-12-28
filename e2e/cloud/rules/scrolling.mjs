// THE PLACE FOR THE FRAME'S MEASUREMENTS (ticket 252). Nothing is measured here yet.
//
// "The page never scrolls, in either direction" and "one scrolling area, never one inside another" are measured with the page
// frame. To plug them in:
//   1. Write the measuring as `scrolling(l, w)` below: a function like those in `measure.mjs`. It runs inside the page, so it
//      uses nothing from outside itself. `l` is what `look.mjs` sees, `w` is `{ width, height, page }`. It gives back
//      `l.fault('scrolling', element, 'what is wrong')` for each fault, or an empty list.
//   2. Set `READY` to true.
//   3. Break it in `self-test.mjs` (`BROKEN`): the self-test fails for a rule that is ready and is not broken there.
// `rules.mjs` then runs it on every page at every size and with every state, but not on `/design-system`, which may scroll
// (`mayScroll` in `pages.mjs`). Pages on the not-moved list are only counted, as for every rule.

export const READY = false;

export function scrolling() {
  return [];
}
