// The hard design rules (association_docs#232), measured on the page as it is drawn. Each rule is one function that runs inside
// the page: `(l, w) => faults`, with `l` from `look.mjs` and `w` the window: `{ width, height, touch, phone, page }`, `touch` up
// to 900px wide and `phone` up to 560. A fault is made by `l.fault(rule, element, 'what is wrong')`.
// The numbers stand here and, for the letters, in `ink.mjs`.
import { look } from './look.mjs';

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
  all.forEach((a, i) => {
    for (let j = i + 1; j < all.length && all[j].r.top < a.r.bottom; j++) {
      const b = all[j];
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

/** No word is cut on a button, a tab, a menu item, a title or the name of a field. */
export function cut(l) {
  const out = [];
  const pressed = l.controls.filter((c) => ['button', 'tab', 'menu', 'segment'].includes(c.kind)).map((c) => c.el);
  const named = [...l.root.querySelectorAll('h1, h2, h3, h4, [role="heading"], label, legend, thead th')].filter(l.visible);
  for (const el of new Set([...pressed, ...named])) {
    for (const { node, r } of l.words(el)) {
      // Whatever hides the end of the text, up to the part itself and a little above it. A strip that scrolls cuts nothing.
      let at = node.parentElement;
      let hidden = null;
      for (let up = 0; at && at !== document.body && up < 8; up++, at = at.parentElement) {
        const s = l.css(at);
        const b = l.box(at);
        if (/auto|scroll/.test(s.overflowX)) break;
        if (/hidden|clip/.test(s.overflowX) && (r.left < b.left - 1 || r.right > b.right + 1)) hidden = 'cut at the side';
        if (/hidden|clip/.test(s.overflowY) && !/auto|scroll/.test(s.overflowY) && r.bottom > b.bottom + 3) hidden = 'cut at the bottom';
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
  const groups = new Map();
  for (const el of l.root.querySelectorAll('*')) {
    if (!(el.offsetHeight >= 56 && el.offsetWidth >= 120) || el.closest('table, svg, [role="dialog"] header')) continue;
    if (parseFloat(l.css(el).borderTopLeftRadius) < 8 || !(l.bordered(el) || l.css(el).boxShadow !== 'none') || !l.visible(el)) continue;
    // The strip of cards it stands in: its wrappers hold nothing but it.
    let up = el;
    while (up.parentElement && up.parentElement !== l.root && !/grid|flex/.test(l.css(up.parentElement).display)) up = up.parentElement;
    if (up.parentElement) groups.set(up.parentElement, [...(groups.get(up.parentElement) ?? []), { el, slot: up, r: l.box(el) }]);
  }
  const sort = (c) => `${c.el.localName}.${c.el.classList[0] ?? ''}`;
  for (const list of groups.values()) {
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
 * and a tab is in `heights`.) */
export function touch(l, w) {
  if (!w.touch) return [];
  return l.controls.flatMap((c) => {
    if (c.kind === 'link') return [];
    const [wide, high] = [c.r.width, c.r.height];
    const low = !['button', 'field', 'tab'].includes(c.kind) && high < 43.5;
    return low || (!c.text && wide < 43.5) ? [l.fault('touch', c.frame, `${Math.round(wide)} by ${Math.round(high)}px small for a finger, not 44 by 44`)] : [];
  });
}

/** One main button. On a page it ends the title's row, on the left; on a phone it stands above the bottom bar. In a window it is
 * the first of the buttons at the bottom, and «إلغاء» or «إغلاق» is the last. */
export function main(l, w) {
  const out = [];
  const swatch = document.createElement('i');
  swatch.style.background = 'var(--accent)';
  document.body.append(swatch);
  const accent = getComputedStyle(swatch).backgroundColor;
  swatch.remove();
  const buttons = l.controls.filter((c) => c.kind === 'button' && !c.pager);
  const isMain = (c) => l.css(c.el).backgroundColor === accent;
  const level = (a, b) => Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > Math.min(a.r.height, b.r.height) / 2;

  if (l.root.matches('[role="dialog"]')) {
    const mains = buttons.filter((c) => isMain(c) && !c.row);
    for (const c of mains.slice(1)) out.push(l.fault('main', c.el, 'a second main button in one window'));
    const first = mains[0];
    if (!first) return out;
    // Its bottom: the buttons around the main one, up to where the fields begin.
    let up = first.el.parentElement;
    let foot = [first];
    for (; up && up !== l.root; up = up.parentElement) {
      if (l.controls.some((c) => ['field', 'area', 'check'].includes(c.kind) && up.contains(c.el)) || up.querySelector('h1, h2, h3')) break;
      foot = buttons.filter((c) => up.contains(c.el));
    }
    foot.sort((a, b) => (level(a, b) ? b.r.right - a.r.right : a.r.top - b.r.top));
    const under = l.box(l.root).bottom - Math.max(...foot.map((c) => c.r.bottom));
    if (under > 40) out.push(l.fault('main', first.el, `${Math.round(under)}px above the bottom of its window`));
    if (foot[0] !== first) out.push(l.fault('main', first.el, `not the first button of its window: «${foot[0].name}» is before it`));
    const cancel = foot.findIndex((c) => /^(إلغاء|إغلاق)$/.test(c.text));
    if (cancel >= 0 && cancel !== foot.length - 1) out.push(l.fault('main', foot[cancel].el, `not the last button of its window: «${foot.at(-1).name}» is after it`));
    return out;
  }

  // A page has one place for it. The catalogue of parts shows many tops of a page: each of them is one.
  const places = w.page === 'design-system' ? l.root.querySelectorAll('ams-page-header, ams-record-top, ams-module-home, ams-list-frame') : [l.root.querySelector('main') ?? l.root];
  for (const place of places) {
    // A card with a save button, a row and a window keep their own.
    const own = (el) => {
      for (let up = el.parentElement; up && up !== place; up = up.parentElement) if (parseFloat(l.css(up).borderTopLeftRadius) >= 8 && l.painted(up) && up.offsetHeight >= 56) return true;
      return !!el.closest('[role="dialog"]');
    };
    const mains = buttons.filter((c) => place.contains(c.el) && isMain(c) && !c.row && !own(c.el));
    for (const c of mains.slice(1)) out.push(l.fault('main', c.el, `a second main button; the first is «${mains[0].name}»`));
    const first = mains[0];
    const title = [...place.querySelectorAll('h1')].find(l.visible);
    if (!first || !title) continue;
    if (w.phone) {
      if (w.page === 'design-system') continue; // there the phone's place is inside a sample, not on the screen
      const bar = [...document.querySelectorAll('nav')].map(l.box).find((r) => r.height > 0 && r.height < 90 && r.width >= l.vw - 1 && r.bottom >= innerHeight - 1);
      const room = (bar?.top ?? innerHeight) - first.r.bottom;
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
export const RULES = { heights, row, cut, cards, touch, main };
/** `letters` needs a picture too, and `scrolling` comes with the page frame (`scrolling.mjs`). */
export const RULE_NAMES = ['letters', ...Object.keys(RULES), 'scrolling'];

/** The code that puts the rules into a page, as `window.__measure(window)`. */
export const inPage = (more = {}) => {
  const rules = Object.entries({ ...RULES, ...more }).map(([name, f]) => `${JSON.stringify(name)}: ${f}`).join(',\n');
  return `(() => {
    const look = ${look};
    const letters = ${letters};
    const rules = {${rules}};
    const seen = () => look([...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].filter((d) => d.getBoundingClientRect().height > 0).at(-1) ?? document.body);
    window.__letters = (w) => letters(seen(), w);
    window.__measure = (w) => {
      const l = seen();
      return { faults: Object.entries(rules).flatMap(([name, rule]) => (w.skip?.includes(name) ? [] : rule(l, w))), letters: letters(l, w) };
    };
  })()`;
};
