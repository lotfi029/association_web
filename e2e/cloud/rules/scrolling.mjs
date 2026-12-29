// The page fills the window and never scrolls (association_docs#232, "Fitting the window"), measured on the page as it is drawn. `rules.mjs`
// runs it on every page at every size and with every state, but not on `/design-system`, which may scroll (`mayScroll` in `pages.mjs`);
// `page-frame.mjs` runs the same function with the keyboard and with text at 200 %.

/** The rule is measured: `rules.mjs` runs it and the self-test breaks it. */
export const READY = true;

/** Runs inside the page, like the rules in `measure.mjs`: `(l, w) => faults`, with `w.record` for the page of one record or form. It looks at where things are and at what moves when
 * it is pushed, and leaves everything where it was. */
export function scrolling(l, w) {
  const out = [];
  const say = (el, says) => out.push(l.fault('scrolling', el, says));
  const px = (n) => `${Math.round(n)}px`;
  const doc = document.scrollingElement;
  const page = document.querySelector('main') ?? document.body;
  /** The page itself, by a short name and with a box that is on the screen. */
  const whole = (says) => out.push({ rule: 'scrolling', part: 'the page', text: '', says, box: { x: 0, y: 0, w: innerWidth, h: innerHeight } });
  const move = (el, top, left = el.scrollLeft) => el.scrollTo({ top, left, behavior: 'instant' });

  // 1. The page and the shell around it are the window, and do not move when they are pushed.
  const shell = [];
  for (let up = page; up && up !== doc; up = up.parentElement) shell.push(up);
  if (doc.scrollHeight > innerHeight) whole(`is ${px(doc.scrollHeight)} tall in a window of ${px(innerHeight)}`);
  if (doc.scrollWidth > l.vw) whole(`is ${px(doc.scrollWidth)} wide in a window of ${px(l.vw)}`);
  const around = shell.filter((e) => e !== document.body && l.box(e).height > 0).at(-1);
  if (around && doc.scrollHeight <= innerHeight && Math.abs(l.box(around).height - innerHeight) > 0.5) whole(`is ${px(l.box(around).height)} tall in a window of ${px(innerHeight)}`);
  for (const e of shell) {
    const [top, left] = [e.scrollTop, e.scrollLeft];
    move(e, top + 400);
    if (e.scrollTop !== top) say(e, `scrolls down by ${px(e.scrollTop - top)}`);
    move(e, top, left - 400);
    if (e.scrollLeft === left) move(e, top, left + 400);
    if (e.scrollLeft !== left) say(e, `scrolls to the side by ${px(Math.abs(e.scrollLeft - left))}`);
    move(e, top, left);
  }

  // 2. One scrolling area under the mouse: none inside another. (What the words of a text field do is not a part of the page.)
  const scrolls = (e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(l.css(e).overflowY) && !e.matches('textarea, select');
  const areas = [...document.body.querySelectorAll('*')].filter((e) => scrolls(e) && l.visible(e));
  for (const e of areas) {
    // A window is fixed over the page: it does not move with what it was drawn in.
    const fixed = (o) => { for (let up = e; up && up !== o; up = up.parentElement) if (l.css(up).position === 'fixed') return true; return false; };
    const outer = areas.find((o) => o !== e && o.contains(e) && !fixed(o));
    if (outer) say(e, `scrolls inside ${outer.localName}.${outer.classList[0] ?? ''}, which scrolls too`);
  }

  // 3. What the spec names as fixed is in the window, at the start of the content and at its end: the title, the tabs, the main button and
  // the pager, and on a page the search and the figures. Two of them may move: the figures on a phone, which cannot show a whole
  // overview at once, and those inside a record or a form, where they are a part of its content.
  const open = l.root.matches('[role="dialog"]');
  const place = open ? l.root : page;
  const [ceiling, floor] = open ? [0, innerHeight] : [Math.max(0, l.box(page).top), l.floor];
  const first = (what) => [...place.querySelectorAll(what)].find((e) => l.visible(e) && (open || !e.closest('[role="dialog"]')));
  const mainButton = l.mains(place)[0]?.el;
  // One big number is a figure too, when it stands alone.
  const figure = () => l.figures().find(([f]) => place.contains(f.el))?.[0].el
    ?? l.words(place).find(({ node }) => parseFloat(l.css(node.parentElement).fontSize) >= 26 && /^\s*[\d,.]+\s*$/.test(node.data) && !node.parentElement.closest('h1, h2, h3'))?.node.parentElement;
  /** In a card: a section's own search, not the page's. */
  const inCard = (e) => { for (let up = e.parentElement; up && up !== place; up = up.parentElement) if (up.offsetHeight >= 56 && parseFloat(l.css(up).borderTopLeftRadius) >= 8 && l.painted(up)) return true; return false; };
  const search = open ? null : [...place.querySelectorAll('input[type="search"]')].find((e) => l.visible(e) && !e.closest('[role="dialog"]') && !inCard(e));
  // A record or a window may hold a list among other things: its pager stays with its rows (3b).
  const own = open || w.record;
  const stay = Object.entries({
    title: first(open ? 'h1, h2' : 'h1'), figures: own || w.width <= 560 ? null : figure(), tabs: first('[role="tablist"]'), search, 'main button': mainButton, pager: own ? null : first('ams-pager > *'),
  }).filter(([, e]) => e);
  const away = new Set();
  const inside = (when) => {
    for (const [name, e] of stay) {
      const r = l.box(e);
      if (away.has(name) || (r.top >= ceiling - 0.5 && r.bottom <= floor + 0.5 && r.left >= -0.5 && r.right <= l.vw + 0.5)) continue;
      away.add(name);
      say(e, `the ${name} is outside the window ${when}: ${px(r.top)} to ${px(r.bottom)}, the window is ${px(ceiling)} to ${px(floor)}`);
    }
  };
  const were = [doc, ...areas].map((e) => [e, e.scrollTop]);
  inside('at the start');
  for (const [e] of were) move(e, e.scrollHeight);
  inside('at the end of the content');

  // 3b. The pager of a list inside a record or a window is in sight as long as the first of its rows is.
  if (own) {
    for (const pager of [...place.querySelectorAll('ams-pager > *')].filter((e) => l.visible(e))) {
      let list = pager.parentElement;
      while (list && list !== place && !list.querySelector('tbody, .ams-table-cards, ul, ol')) list = list.parentElement;
      const rows = list && list !== place && [...list.querySelectorAll('tbody, .ams-table-cards, ul, ol')].find((e) => !pager.contains(e) && l.visible(e));
      const area = rows && areas.find((a) => a.contains(rows));
      if (!area) continue;
      const was = area.scrollTop;
      move(area, was + l.box(rows).top - l.box(area).top - 60);
      const [r, view] = [l.box(pager), l.box(area)];
      if (r.bottom > Math.min(view.bottom, floor) + 0.5 || r.top < view.top - 0.5) say(pager, `the pager is out of sight while its first rows are read: ${px(r.top)} to ${px(r.bottom)}, the part that moves is ${px(view.top)} to ${px(view.bottom)}`);
      move(area, was);
    }
  }

  // 4. At the end of the content everything in it is in sight: over the main button that is fixed under it, and not cut.
  if (!open) {
    for (const [e] of were) move(e, e.scrollHeight);
    // The hidden lines of a name that is cut with «…» are not something to reach.
    const clamped = (el) => { for (let up = el; up && up !== page; up = up.parentElement) if (l.css(up).webkitLineClamp !== 'none') return l.box(up).bottom; return Infinity; };
    const over = (el) => { for (let up = el; up && up !== page; up = up.parentElement) if (l.css(up).position === 'fixed') return up; return null; };
    const button = mainButton && over(mainButton);
    const end = button && l.box(button);
    const things = [...l.controls.map((c) => ({ el: c.el, r: l.box(c.frame) })), ...l.words(page).map(({ node, r }) => ({ el: node.parentElement, r }))]
      .map(({ el, r }) => ({ el, r: new DOMRect(r.x, r.y, r.width, Math.min(r.bottom, clamped(el)) - r.y) })).filter(({ r }) => r.height > 0)
      .filter(({ el }) => page.contains(el) && !over(el) && !el.closest('[role="dialog"]'));
    const lowest = (all) => all.reduce((a, b) => (a && a.r.bottom >= b.r.bottom ? a : b), null);
    const cut = lowest(things.filter(({ r }) => r.bottom > floor + 0.5));
    if (cut) say(cut.el, `cannot be reached: it ends at ${px(cut.r.bottom)}, the window at ${px(floor)}, and nothing scrolls to it`);
    const covered = end && lowest(things.filter(({ r }) => r.bottom > end.top + 0.5 && r.top < end.bottom && r.right > end.left && r.left < end.right));
    if (covered) say(covered.el, `is covered by the main button: it ends at ${px(covered.r.bottom)}, the button starts at ${px(end.top)}`);
    const held = (el) => { for (let up = el; up && up !== page; up = up.parentElement) if (/auto|scroll|hidden|clip/.test(l.css(up).overflowX)) return true; return false; };
    const side = things.find(({ el, r }) => (r.left < -0.5 || r.right > l.vw + 0.5) && !held(el));
    if (side) say(side.el, 'is cut at the side of the window, and nothing scrolls to it');
  }
  for (const [e, top] of were) move(e, top);
  return out;
}
