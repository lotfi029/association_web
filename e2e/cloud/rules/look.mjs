// What a person sees on the page, for the rules (`measure.mjs`): the things that can be pressed or typed in, what kind each one
// is, and its box. This function runs inside the page, so it uses nothing from outside itself.

/** `look(root)`: `root` is the open window when there is one, else the whole page. */
export function look(root) {
  const vw = document.documentElement.clientWidth;
  const styles = new Map();
  const css = (el) => styles.get(el) ?? styles.set(el, getComputedStyle(el)).get(el);
  const box = (el) => el.getBoundingClientRect();
  const seen = new Map();
  /** On the page to be seen: not hidden, not kept for screen readers only, not waiting beside the screen. */
  const visible = (el) => {
    if (!seen.has(el)) {
      const r = box(el);
      seen.set(el, r.width > 1 && r.height > 1 && r.right > 0 && r.left < vw && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest('[aria-hidden="true"], [inert], .sr-only, .cdk-visually-hidden'));
    }
    return seen.get(el);
  };
  const clear = (color) => /^(transparent|rgba\(.*, 0\))$/.test(color);
  const bordered = (el) => ['Top', 'Bottom'].some((s) => parseFloat(css(el)[`border${s}Width`]) > 0 && !clear(css(el)[`border${s}Color`])) && parseFloat(css(el).borderLeftWidth) > 0;
  const painted = (el) => bordered(el) || !clear(css(el).backgroundColor) || css(el).boxShadow !== 'none';

  /** The words of an element as they are drawn: one box for each piece of text. */
  const words = (el) => {
    const out = [];
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.data.trim() || !visible(n.parentElement)) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) out.push({ node: n, r });
    }
    return out;
  };
  /** What stands on it to be read, without the words kept for a screen reader. */
  const text = (el) => words(el).map((w) => w.node.data.trim()).join(' ').replace(/\s+/g, ' ');
  const named = (el) => (text(el) || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.labels?.[0]?.innerText || el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  /** Two texts, or an icon and its text, one under the other: a card, a figure or a tile that opens something, not a button
   * with a word on it. */
  const stacked = (el) => {
    const w = [...words(el).map((x) => x.r), ...[...el.querySelectorAll('svg')].map(box).filter((r) => r.height > 1)];
    return w.some((a) => w.some((b) => b.top >= a.bottom - 2));
  };
  /** Its one text stands in the middle of a box with a ground or a border: a button, however high somebody made it. The text of a tile or of a card
   * that opens something starts at its side, or stands over another one. */
  const pressable = (el) => {
    const [w, r] = [words(el), box(el)];
    return painted(el) && w.length === 1 && r.width < 400 && Math.abs(w[0].r.left + w[0].r.right - r.left - r.right) < 48 && Math.abs(w[0].r.top + w[0].r.bottom - r.top - r.bottom) < 8 && w[0].r.height < 40;
  };
  /** The head of a part that folds, as wide as the part, or the title of a column that sorts. */
  const heads = (el) => el.localName === 'summary' || !!el.closest('thead, [role="columnheader"]') || (el.hasAttribute('aria-expanded') && !el.hasAttribute('aria-haspopup') && box(el).width > 300);

  const kindOf = (el) => {
    const role = el.getAttribute('role');
    const type = el.localName === 'input' ? el.type : '';
    if (['hidden', 'file', 'range', 'color'].includes(type)) return null;
    // A step of a form with steps is its tab.
    if (role === 'tab' || el.matches('.ams-wizard__step')) return 'tab';
    if (['checkbox', 'radio'].includes(type) || ['switch', 'checkbox'].includes(role)) return 'check';
    if (role === 'radio') return stacked(el) ? 'opener' : 'segment';
    if (['input', 'select', 'textarea'].includes(el.localName)) return el.localName === 'textarea' ? 'area' : 'field';
    if (['menuitem', 'option'].includes(role) || el.matches('app-sidebar .sb__scroll :is(a, button):not(ams-pin-button *), app-hub-side nav :is(a, button)')) return 'menu';
    const s = css(el);
    const bare = !painted(el) && parseFloat(s.paddingLeft) + parseFloat(s.paddingRight) < 8;
    if (el.localName === 'a' && !painted(el)) return 'link';
    // A message that goes away when it is pressed is no button either.
    if (el.closest('ams-opener, ams-toast')) return 'opener';
    // The empty sheet behind a window, pressed to close it.
    if (!text(el) && box(el).width > 100 && box(el).height > 100) return null;
    // From 60px up it is a tile or a card (`cards` compares those), but not with one short text in its middle.
    if ((box(el).height >= 60 && !pressable(el)) || stacked(el) || heads(el) || (bare && text(el) && inRow(el))) return 'opener';
    return 'button';
  };
  /** A list row; on a narrow window the shared table draws its rows as cards. A permission is a row of its matrix. */
  const inRow = (el) => !!el.closest('tbody tr, [role="row"], li, .ams-table-cards > *, .ams-pm__row');
  const inPager = (el) => !!el.closest('ams-pager');

  /** A field is as high as the frame around it: some have their border on the wrapper that also holds an icon. */
  const frameOf = (el) => {
    let at = el;
    for (let up = 0; up < 3 && !bordered(at) && at.parentElement; up++) at = at.parentElement;
    return bordered(at) && box(at).height < 90 ? at : el;
  };
  const PRESSED = 'button, a[href], summary, input, select, textarea, [role="button"], [role="tab"], [role="radio"], [role="switch"], [role="checkbox"], [role="menuitem"], [role="option"]';
  const controls = [];
  for (const el of root.querySelectorAll(PRESSED)) {
    if (!visible(el)) continue;
    const kind = kindOf(el);
    if (!kind) continue;
    const frame = kind === 'field' ? frameOf(el) : kind === 'check' ? (el.closest('label') ?? el) : el;
    controls.push({ el, frame, kind, r: box(frame), text: text(el), name: named(el), row: inRow(el), pager: inPager(el) });
  }

  // An icon that stands inside a field (the calendar, the eye) is a part of the field, not a button beside it.
  const frames = controls.filter((c) => c.kind === 'field').map((c) => c.r);
  for (const c of controls) {
    if (c.kind === 'button' && !c.text && frames.some((f) => c.r.left >= f.left - 1 && c.r.right <= f.right + 1 && c.r.top >= f.top - 1 && c.r.bottom <= f.bottom + 1)) c.kind = 'inner';
  }

  /** The cards of each strip, by the element that lays them out: the wrappers around a card hold nothing but it. */
  const strips = new Map();
  for (const el of root.querySelectorAll('*')) {
    if (!(el.offsetHeight >= 56 && el.offsetWidth >= 60) || el.closest('table, svg, [role="dialog"] header')) continue;
    if (parseFloat(css(el).borderTopLeftRadius) < 8 || !(bordered(el) || css(el).boxShadow !== 'none') || !visible(el)) continue;
    let up = el;
    while (up.parentElement && up.parentElement !== root && !/grid|flex/.test(css(up.parentElement).display)) up = up.parentElement;
    if (up.parentElement) strips.set(up.parentElement, [...(strips.get(up.parentElement) ?? []), { el, slot: up, r: box(el) }]);
  }

  // A small card whose largest text is a number, or the «—» of one that is not known.
  const isFigure = ({ el, r }) => {
    const all = r.height <= 200 ? words(el) : [];
    if (!all.length || all.length > 8) return false;
    const size = (x) => parseFloat(css(x.node.parentElement).fontSize);
    const big = all.reduce((a, b) => (size(b) > size(a) ? b : a));
    return size(big) >= 18 && /^[\s\u2066-\u2069+−-]*(\d|—\s*$)/.test(big.node.data);
  };
  /** The strips of figures, each with its two or more boxes, in the order of the page. */
  const figures = () => [...strips.values()].map((strip) => strip.filter(isFigure)).filter((all) => all.length > 1);

  // The accent colour as the browser writes it: the main button is painted with it.
  const swatch = document.createElement('i');
  swatch.style.background = 'var(--accent)';
  document.body.append(swatch);
  const accent = getComputedStyle(swatch).backgroundColor;
  swatch.style.color = 'var(--danger)';
  const danger = getComputedStyle(swatch).color;
  swatch.remove();
  /** A dangerous button: its words or its ground are in the danger colour. */
  const dangerous = (el) => [css(el).color, css(el).backgroundColor].includes(danger);
  /** The main buttons of a window or of a page's `place`, the first one first. On a page, a card with a save button and an open
   * window keep their own, and so does a row everywhere. */
  const mains = (place) => {
    const own = (el) => {
      if (place.matches('[role="dialog"]')) return false;
      for (let up = el.parentElement; up && up !== place; up = up.parentElement) if (parseFloat(css(up).borderTopLeftRadius) >= 8 && painted(up) && up.offsetHeight >= 56) return true;
      return !!el.closest('[role="dialog"]');
    };
    return controls.filter((c) => c.kind === 'button' && !c.pager && !c.row && css(c.el).backgroundColor === accent && place.contains(c.el) && !own(c.el));
  };
  /** The buttons at the bottom of a window, the first one first: those around its main button (around «إلغاء» when what it does is
   * dangerous and it has no main one), up to where the fields begin. The buttons of a question asked over them are its own. */
  const foot = () => {
    const buttons = controls.filter((c) => c.kind === 'button' && !c.pager && !c.el.closest('[role="alert"]'));
    const start = mains(root)[0] ?? buttons.findLast((c) => !c.row && /^(إلغاء|إغلاق|رجوع)$/.test(c.text));
    if (!start) return [];
    const level = (a, b) => Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > Math.min(a.r.height, b.r.height) / 2;
    let out = [start];
    for (let up = start.el.parentElement; up && up !== root; up = up.parentElement) {
      if (controls.some((c) => ['field', 'area', 'check'].includes(c.kind) && up.contains(c.el)) || up.querySelector('h1, h2, h3')) break;
      out = buttons.filter((c) => up.contains(c.el));
    }
    return out.sort((a, b) => (level(a, b) ? b.r.right - a.r.right : a.r.top - b.r.top));
  };
  /** Where the page's room ends: at the bottom bar when it shows, else at the window's end. */
  const bar = [...document.querySelectorAll('nav')].map(box).find((r) => r.height > 0 && r.height < 90 && r.width >= vw - 1 && r.bottom >= innerHeight - 1);
  const floor = bar?.top ?? innerHeight;

  /** The name of a part in a report and in the exceptions: the shared part it is in, its tag and its classes. */
  const part = (el) => {
    const host = el.closest('ams-button, ams-field') ?? el;
    let up = host.parentElement;
    while (up && !up.localName.includes('-')) up = up.parentElement;
    const own = [...el.classList].filter((c) => !/^(ng-|cdk-|is-|_ng)|--(on|active|open|busy)$/.test(c));
    return `${up?.localName ?? 'page'} ${el.localName}${own.map((c) => `.${c}`).join('')}`;
  };
  const fault = (rule, el, says, r = box(el)) => ({
    rule, part: part(el), text: named(el), says,
    box: { x: r.x + scrollX, y: r.y + scrollY, w: r.width, h: r.height },
  });
  return { root, vw, css, box, visible, painted, bordered, words, text, controls, strips, figures, mains, foot, dangerous, floor, fault };
}
