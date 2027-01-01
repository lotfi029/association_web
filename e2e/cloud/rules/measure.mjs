// The hard design rules (association_docs#232), measured on the page as it is drawn. Each rule is one function that runs inside
// the page: `(l, w) => faults`, with `l` from `look.mjs` and `w` the window: `{ width, height, touch, page }`, `touch` up
// to 900px wide. A fault is made by `l.fault(rule, element, 'what is wrong')`.
// The numbers stand here and, for the letters, in `ink.mjs`.
import { look } from './look.mjs';
import { lists, place, text } from './eye.mjs';
import { cells, figures, first, rows, titles } from './rows.mjs';
import { menus, press } from './windows.mjs';

/** 38 for a button and a field; 32 too inside a row or a pager; 44 up to 900px. A tab 44, a menu item 40. An icon alone: square. */
export function heights(l, w) {
  const out = [];
  for (const c of l.controls) {
    const small = c.row || c.pager;
    const want = c.kind === 'tab' ? [44] : c.kind === 'menu' ? (w.touch ? null : [40]) : ['button', 'field'].includes(c.kind) ? (w.touch ? [44] : small ? [32, 38] : [38]) : null;
    if (!want) continue;
    const h = c.r.height;
    if (!want.some((v) => Math.abs(h - v) <= 0.5)) out.push(l.fault('heights', c.frame, `${Math.round(h * 10) / 10}px high, not ${want.join(' or ')}`));
    else if (c.kind === 'button' && !c.text && Math.abs(c.r.width - h) > 0.5) out.push(l.fault('heights', c.frame, `an icon alone is not square: ${Math.round(c.r.width)} by ${Math.round(h)}`));
  }
  return out;
}

/** Buttons and fields beside each other have one height and stand on one line. */
export function row(l) {
  const out = [];
  const all = l.controls.filter((c) => c.kind === 'button' || c.kind === 'field').sort((a, b) => a.r.top - b.r.top);
  const near = (a, b) => Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right);
  const together = (a, b) => {
    let up = a.frame;
    for (let i = 0; i < 6 && up; i++, up = up.parentElement) if (up.contains(b.frame)) return true;
    return false;
  };
  // What scrolls lies under what stays: a row that is out of sight is not beside the pager.
  const areas = new Map(all.map((c) => { let up = c.el.parentElement; while (up && !(/auto|scroll/.test(l.css(up).overflowY) && up.scrollHeight > up.clientHeight + 1)) up = up.parentElement; return [c, up]; }));
  all.forEach((a, i) => {
    for (let j = i + 1; j < all.length && all[j].r.top < a.r.bottom; j++) {
      const b = all[j];
      if (areas.get(a) !== areas.get(b)) continue;
      const both = Math.min(a.r.bottom, b.r.bottom) - b.r.top;
      const gap = near(a, b);
      if (gap < 0 || gap > 24 || both < Math.min(a.r.height, b.r.height) / 2 || !together(a, b)) continue;
      const [h, k] = [a.r.height, b.r.height].map((v) => Math.round(v * 10) / 10);
      if (Math.abs(h - k) > 0.5) out.push(l.fault('row', b.frame, `${k}px high beside «${a.name.slice(0, 20)}» of ${h}px`));
      else if (b.r.top - a.r.top > 1) out.push(l.fault('row', b.frame, `stands ${Math.round(b.r.top - a.r.top)}px lower than «${a.name.slice(0, 20)}» beside it`));
    }
  });
  return out;
}

/** No word is cut on a button, a tab, a menu item, a title or the name of a field; and on a phone, where a row is a card, no value of a card: only the name of the row is cut there, on one line. */
export function cut(l, w) {
  const out = [];
  for (const card of w.width <= 560 ? l.root.querySelectorAll('.ams-table-card, .ams-row-cards > li, table:is(.ams-cards, .ams-cards-phone) tbody tr') : []) {
    // «…» at the end of one line, or after the last line that a text may take.
    const ends = (node) => { for (let up = node.parentElement; up && up !== card; up = up.parentElement) if (/hidden|clip/.test(l.css(up).overflow) && (l.css(up).textOverflow === 'ellipsis' || l.css(up).webkitLineClamp !== 'none')) return up; return null; };
    const short = l.words(card).filter(({ node }) => !node.parentElement.closest('.ams-stack-main, .ams-row__name, .ams-row__sub, .ams-row__now, td:not([data-label]), th:not([data-label])')).map(({ node }) => ends(node)).find((e) => e && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 4));
    if (short) out.push(l.fault('cut', short, 'cut in the card of a phone'));
  }
  const pressed = l.controls.filter((c) => ['button', 'tab', 'menu', 'segment'].includes(c.kind)).map((c) => c.el);
  const named = [...l.root.querySelectorAll('h1, h2, h3, h4, [role="heading"], label, legend, thead th')].filter(l.visible);
  for (const el of new Set([...pressed, ...named])) {
    for (const { node, r } of l.words(el)) {
      // Whatever hides the end of the text, up to the part itself and a little above it. A strip that scrolls cuts nothing.
      let at = node.parentElement;
      let hidden = null;
      let below = false; // in a part that scrolls down: what is under its end is reached, not cut
      for (let up = 0; at && at !== document.body && up < 8; up++, at = at.parentElement) {
        const s = l.css(at);
        const b = l.box(at);
        if (/auto|scroll/.test(s.overflowX)) break;
        if (/hidden|clip/.test(s.overflowX) && (r.left < b.left - 1 || r.right > b.right + 1)) hidden = 'cut at the side';
        if (/auto|scroll/.test(s.overflowY)) below = true;
        if (!below && /hidden|clip/.test(s.overflowY) && r.bottom > b.bottom + 3) hidden = 'cut at the bottom';
        if (at === el && !hidden && pressed.includes(el) && (r.left < b.left - 1 || r.right > b.right + 1)) hidden = 'wider than its part';
        if (hidden) break;
      }
      if (hidden) { out.push(l.fault('cut', el, hidden)); break; }
    }
  }
  return out;
}

/** Cards beside each other are equally wide and start on one line, at most 1px apart. */
export function cards(l) {
  const out = [];
  const sort = (c) => `${c.el.localName}.${c.el.classList[0] ?? ''}`;
  for (const strip of l.strips.values()) {
    const list = strip.filter((c) => c.el.offsetWidth >= 120);
    for (let i = 1; i < list.length; i++) {
      const [a, b] = [list[i - 1], list[i]];
      if (a.slot === b.slot || a.el.contains(b.el) || sort(a) !== sort(b)) continue;
      const both = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (both < Math.min(a.r.height, b.r.height) / 2 || Math.min(a.r.right, b.r.right) > Math.max(a.r.left, b.r.left)) continue;
      const [wide, low] = [b.r.width - a.r.width, b.r.top - a.r.top].map((v) => Math.round(v * 10) / 10);
      if (Math.abs(wide) > 1) out.push(l.fault('cards', b.el, `${Math.abs(wide)}px ${wide > 0 ? 'wider' : 'narrower'} than the card beside it`));
      else if (Math.abs(low) > 1) out.push(l.fault('cards', b.el, `starts ${Math.abs(low)}px ${low > 0 ? 'lower' : 'higher'} than the card beside it`));
    }
  }
  return out;
}

/** Up to 900px whatever can be pressed is at least 44 high, and 44 wide when it has no word. (The height of a button, a field
 * and a tab is in `heights`: for a field that is the frame around it, so here is the part of it that takes the finger.) */
export function touch(l, w) {
  if (!w.touch) return [];
  return l.controls.flatMap((c) => {
    if (c.kind === 'link') return [];
    const [wide, high] = [c.r.width, c.r.height];
    const low = !['button', 'field', 'tab'].includes(c.kind) && high < 43.5;
    const inner = c.kind === 'field' && l.box(c.el);
    if (inner && inner.height < 43.5) return [l.fault('touch', c.el, `${Math.round(inner.height)}px of the field take a finger, not 44: its frame is ${Math.round(high)}px`)];
    return low || (!c.text && wide < 43.5) ? [l.fault('touch', c.frame, `${Math.round(wide)} by ${Math.round(high)}px small for a finger, not 44 by 44`)] : [];
  });
}

/** The name of a field stands 4px above it; an error or a hint 4px under it, and a second one 4px under the first. */
export function field(l) {
  const out = [];
  const off = (gap) => Math.abs(gap - 4) > 1;
  const px = (n) => Math.round(n * 10) / 10;
  for (const c of l.controls) {
    if (!['field', 'area'].includes(c.kind) || c.pager) continue;
    const name = [...(c.el.labels ?? [])].find((n) => !n.contains(c.el) && l.visible(n));
    const above = name && c.r.top - l.box(name).bottom;
    if (name && off(above)) out.push(l.fault('field', c.frame, `its name is ${px(above)}px above it, not 4`));
    // What is said about it and stands with it; one sentence about two fields stands elsewhere.
    const said = (c.el.getAttribute('aria-describedby') ?? '').split(' ').map((id) => id && document.getElementById(id))
      .filter((e) => e && l.visible(e) && l.text(e) && (e.parentElement === name?.parentElement || (e.parentElement.contains(c.el) && e.parentElement.querySelectorAll('input, select, textarea').length === 1))).map((e) => ({ e, r: l.box(e) })).sort((a, b) => a.r.top - b.r.top);
    let end = c.r.bottom;
    for (const { e, r } of said) {
      if (off(r.top - end)) out.push(l.fault('field', c.frame, `«${l.text(e).slice(0, 30)}» is ${px(r.top - end)}px under it, not 4`));
      end = r.bottom;
    }
  }
  return out;
}

/** A window: its title and the buttons at its bottom stay where they are while its content moves, and nothing in it is wider than
 * the window, however narrow a person made it. On a phone it opens with the whole of the figures it starts with: a
 * first one in sight and a last one that is not. */
export function window_(l, w) {
  if (!l.root.matches('[role="dialog"]')) return [];
  const out = [];
  const say = (el, says) => out.push(l.fault('window', el, says));
  const title = [...l.root.querySelectorAll('h1, h2')].find(l.visible);
  const fixed = [...(title ? [['the title', title]] : []), ...l.foot().map((c) => ['a button of its bottom', c.el])].map(([name, el]) => ({ name, el, at: l.box(el).top }));
  const frame = l.box(l.root);
  for (const { name, el } of fixed) {
    const r = l.box(el);
    if (r.top < frame.top - 0.5 || r.bottom > Math.min(frame.bottom, innerHeight) + 0.5) say(el, `${name} is outside the window`);
  }
  const all = [l.root, ...l.root.querySelectorAll('*')];
  const areas = all.filter((e) => /auto|scroll/.test(l.css(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && !e.matches('textarea, select'));
  const were = areas.map((e) => [e, e.scrollTop]);
  const first = w.width <= 560 ? l.figures()[0] : null;
  const figure = first?.at(-1);
  const around = figure && areas.find((e) => e.contains(figure.el) && e.scrollTop === 0);
  if (around && first[0].r.bottom <= l.box(around).bottom && figure.r.bottom > l.box(around).bottom + 1) say(figure.el, `a figure is cut as the window opens: it ends at ${Math.round(figure.r.bottom)}px, its room at ${Math.round(l.box(around).bottom)}px`);
  for (const e of areas) e.scrollTo({ top: e.scrollHeight, behavior: 'instant' });
  for (const { name, el, at } of fixed) if (Math.abs(l.box(el).top - at) > 0.5) say(el, `${name} moves with the content of the window`);
  for (const [e, top] of were) e.scrollTo({ top, behavior: 'instant' });
  // A strip of tabs or steps may scroll to the side; what holds fields, a table or the whole content may not.
  for (const e of all) {
    if (e.scrollWidth <= e.clientWidth + 1 || !l.visible(e) || l.css(e).overflowX === 'visible' || e.matches('input, select, textarea, [role="tablist"], nav')) continue;
    if (e === l.root || areas.includes(e) || e.querySelector('input, select, textarea, table')) say(e, `its content is ${e.scrollWidth - e.clientWidth}px wider than its room in a window of ${Math.round(l.box(l.root).width)}px`);
  }
  return out;
}

/** One main button. On a page it ends the title's row, on the left; up to 900px it stands above the bottom bar. In a window it is
 * the first of the buttons at the bottom, and «إلغاء» or «إغلاق» is the last; a dangerous one never stands in the first place. */
export function main(l, w) {
  const out = [];
  const buttons = l.controls.filter((c) => c.kind === 'button' && !c.pager);
  const level = (a, b) => Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > Math.min(a.r.height, b.r.height) / 2;

  if (l.root.matches('[role="dialog"]')) {
    const mains = l.mains(l.root);
    for (const c of mains.slice(1)) out.push(l.fault('main', c.el, 'a second main button in one window'));
    const foot = l.foot();
    const cancel = foot.findIndex((c) => /^(إلغاء|إغلاق|رجوع)$/.test(c.text));
    if (cancel >= 0 && cancel !== foot.length - 1) out.push(l.fault('main', foot[cancel].el, `not the last button of its window: «${foot.at(-1).name}» is after it`));
    // The first place, at the right, is the main button's: a hand that presses it by habit must find nothing dangerous there.
    if (foot[0] && l.dangerous(foot[0].el) && Math.max(...l.words(l.root).map((x) => x.r.right)) - foot[0].r.right < 60) out.push(l.fault('main', foot[0].el, 'a dangerous button stands where the main one does'));
    const first = mains[0];
    if (!first) return out;
    const under = l.box(l.root).bottom - Math.max(...foot.map((c) => c.r.bottom));
    if (under > 40) out.push(l.fault('main', first.el, `${Math.round(under)}px above the bottom of its window`));
    if (foot[0] !== first) out.push(l.fault('main', first.el, `not the first button of its window: «${foot[0].name}» is before it`));
    return out;
  }

  /** The last button of the title's row: from the title up to the first box that holds a button on its line, and no further than its card. */
  const beside = (title, place) => {
    const row = { r: l.box(title) };
    for (let up = title.parentElement; up && place.contains(up) && !(l.painted(up) && up !== place && up.offsetHeight >= 56); up = up.parentElement) {
      const there = buttons.filter((c) => up.contains(c.el) && !c.row && level(c, row));
      if (there.length) return there.reduce((a, b) => (b.r.left < a.r.left ? b : a));
    }
    return null;
  };

  // A page has one place for it. The catalogue of parts shows many tops of a page: each of them is one.
  const places = w.page === 'design-system' ? l.root.querySelectorAll('ams-page-header, ams-record-top, ams-module-home, ams-list-frame, ams-page-frame') : [l.root.querySelector('main') ?? l.root];
  for (const place of places) {
    const mains = l.mains(place);
    for (const c of mains.slice(1)) out.push(l.fault('main', c.el, `a second main button; the first is «${mains[0].name}»`));
    const title = [...place.querySelectorAll('h1')].find(l.visible);
    if (!title) continue;
    // With no main button the last of the others ends the row, at the same edge.
    const first = mains[0] ?? (w.touch ? null : beside(title, place));
    if (!first) continue;
    if (w.touch) {
      if (w.page === 'design-system') continue; // there the phone's place is inside a sample, not on the screen
      const room = l.floor - first.r.bottom;
      if (room < 0 || room > 24) out.push(l.fault('main', first.el, `${Math.round(room)}px above the bottom bar, not fixed on it`));
      continue;
    }
    // The title with what belongs to it (its line of text, its way back): all of its side that does not hold the button.
    let head = title;
    while (!head.parentElement.contains(first.el)) head = head.parentElement;
    const t = l.box(head);
    if (first.r.top > t.bottom || first.r.bottom < t.top) { out.push(l.fault('main', first.el, `${Math.round(first.r.top - t.bottom)}px under the title's row`)); continue; }
    const edge = l.box(place).left + parseFloat(l.css(place).paddingLeft) + parseFloat(l.css(place).borderLeftWidth);
    // The other buttons of the row may stand after it; nothing else may.
    const last = Math.min(...buttons.filter((c) => place.contains(c.el) && level(c, first)).map((c) => c.r.left));
    if (Math.abs(last - edge) > 2) out.push(l.fault('main', first.el, `its row of buttons ends ${Math.round(last - edge)}px from the left edge of the page`));
  }
  return out;
}

/** The buttons with a standard action word, for the picture of their letters (`letters.mjs` reads the ink). */
export function letters(l, w) {
  // A page wider than the window is a fault of its own (`scrolling`), and the picture of one starts at another edge.
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth) return [];
  return l.controls.flatMap((c) => {
    if (c.kind !== 'button' || !w.words.includes(c.text)) return [];
    const s = l.css(c.el);
    const t = l.words(c.el)[0]?.r;
    if (!t || (parseFloat(s.opacity) < 1 && s.color === 'rgba(0, 0, 0, 0)')) return [];
    const r = l.box(c.el);
    const icon = !!c.el.querySelector('svg, img');
    const whole = r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= l.vw;
    // Nothing lies over it: not a bar that is fixed over the page, not a window.
    const open = whole && [[0.5, 0.5], [0.1, 0.15], [0.9, 0.15], [0.1, 0.85], [0.9, 0.85]].every(([i, j]) => c.el.contains(document.elementFromPoint(r.x + r.width * i, r.y + r.height * j)));
    const key = [c.text, r.width, r.height, (r.y + scrollY) % 1, r.x % 1, t.top - r.top, t.left - r.left, s.fontSize, s.fontWeight, icon].map((v) => (typeof v === 'number' ? v.toFixed(2) : v)).join('|');
    // The box as it is painted: the browser puts its edges on whole pixels.
    const [x, y] = [Math.round(r.left), Math.round(r.top)];
    return [{ key, x, y, w: Math.round(r.right) - x, h: Math.round(r.bottom) - y, from: t.left - 1, to: t.right + 1, icon, seen: open, fault: l.fault('letters', c.el, '') }];
  });
}

/** Every rule that is measured, in the order of the report. A new one is added here and broken once in `self-test.mjs`. */
export const RULES = { heights, row, rows, cells, titles, first, field, cut, cards, figures, touch, main, window: window_, text, lists, place };
/** `letters` needs a picture too, `menus` presses first (`windows.mjs`), and `scrolling` has a file of its own (`scrolling.mjs`). */
export const RULE_NAMES = ['letters', ...Object.keys(RULES), 'menus', 'scrolling'];

/** The code that puts the rules into a page, as `window.__measure(window)`. */
export const inPage = (more = {}) => {
  const rules = Object.entries({ ...RULES, ...more }).map(([name, f]) => `${JSON.stringify(name)}: ${f}`).join(',\n');
  return `(() => {
    const look = ${look};
    const letters = ${letters};
    const rules = {${rules}};
    const seen = () => look([...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d.getBoundingClientRect().height > 0).at(-1) ?? document.body);
    window.__press = (what) => (${press})({ look, what });
    window.__menus = (w) => (${menus})({ look, w });
    window.__letters = (w) => letters(seen(), w);
    window.__measure = (w) => {
      const l = seen();
      return { faults: Object.entries(rules).flatMap(([name, rule]) => (w.skip?.includes(name) ? [] : rule(l, w))), letters: letters(l, w) };
    };
  })()`;
};
