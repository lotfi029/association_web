// What a person sees at once on a picture of a page and no other rule said (association_docs#232, the sweep by eye): a number or a word broken into
// lines or cut, a text out of its row or its card, a row half shown, a list of two rows, a table that turned into cards where it has the room, a line
// spent on one icon. They run inside the page like the rules in `measure.mjs`: `(l, w) => faults`, with `l` from `look.mjs`.

/** The words themselves. No number, code or word is broken into lines, and no name stands one word a line; no number is cut in its middle, nor hidden where the text is there to say it; an
 * amount stands on one line, its currency on the left of the number; a pill shows its words; a code or a phone number starts at the right like the text
 * around it; and the text of a row stays inside the row. */
export function text(l) {
  const out = [];
  const bare = (s) => s.replace(/[\u200e\u200f\u2066-\u2069]/g, '');
  const say = (node, says, r) => out.push(l.fault('text', node.parentElement, says, r));
  /** The boxes of a part of a text, one for each line it stands on. */
  const linesOf = (node, from, to) => {
    const range = document.createRange();
    range.setStart(node, from);
    range.setEnd(node, to);
    return [...range.getClientRects()].filter((r) => r.width > 0.5).reduce((all, r) => (all.some((o) => Math.abs(o.top - r.top) < 7) ? all : [...all, r]), []);
  };
  const tokens = (node) => [...node.data.matchAll(/\S+/g)].map((m) => ({ node, t: bare(m[0]), from: m.index, to: m.index + m[0].length }));
  const AMOUNT = /^[+−-]?[\d,]+(\.\d+)?$/;
  const CURRENCY = /^ج\.م\.?$/;
  /** What ends the text with «…», if anything does. */
  const cutter = (el) => { for (let up = el, i = 0; up && i < 6; up = up.parentElement, i++) if (/hidden|clip/.test(l.css(up).overflow) && (l.css(up).textOverflow === 'ellipsis' || l.css(up).webkitLineClamp !== 'none')) return up; return null; };

  const cut = new Map();
  for (const { node, r } of l.words(l.root)) {
    const el = node.parentElement;
    const all = tokens(node);
    const rows = linesOf(node, 0, node.data.length).length;
    const by = cutter(el);
    if (by) cut.set(by, [...(cut.get(by) ?? []), ...all]);
    // The name of a row is one line at every width, a card on a phone included (spec 232). A pill beside it is not the name.
    if (rows > 1 && el.closest('.ams-stack-main, .ams-row__name') && !el.closest('.note, .hint, .ams-pill')) {
      const box = by?.getBoundingClientRect();
      const seen = linesOf(node, 0, node.data.length).filter((x) => !box || ((x.top + x.bottom) / 2 > box.top && (x.top + x.bottom) / 2 < box.bottom)).length;
      if (seen > 1) say(node, `the name of a row stands on ${seen} lines`, r);
    }
    if (rows > 1) {
      const broken = all.find((x) => x.t.length > 1 && x.t.length <= 28 && /[\d\p{L}]/u.test(x.t) && !/[@—]/.test(x.t) && linesOf(node, x.from, x.to).length > 1);
      if (!by && all.length >= 4 && rows > all.length * 0.7) say(node, `a text of ${all.length} words stands on ${rows} lines`, r);
      if (broken) say(node, `${/\d/.test(broken.t) ? 'the number or code' : 'the word'} «${broken.t}» is broken into ${linesOf(node, broken.from, broken.to).length} lines`, r);
    }
    // An amount: its number, then its currency on the same line and at its left.
    all.forEach((x, i) => {
      const next = all[i + 1];
      if (!next || !AMOUNT.test(x.t) || !CURRENCY.test(next.t)) return;
      const [n, c] = [linesOf(node, x.from, x.to)[0], linesOf(node, next.from, next.to)[0]];
      if (!n || !c) return;
      const apart = Math.abs(n.top - c.top) > 7;
      if (apart && all.length === 2) say(node, `the currency of «${x.t}» stands on a line of its own`, r);
      else if (!apart && c.left > n.left) say(node, `the currency stands on the right of «${x.t}»`, r);
    });
    // Left to right by itself, in a place where the texts start at the right.
    let place = el;
    while (place.parentElement && l.css(place).display.startsWith('inline')) place = place.parentElement;
    if (l.css(place).direction === 'ltr' && /^(start|left)$/.test(l.css(place).textAlign) && place.parentElement && l.css(place.parentElement).direction === 'rtl' && !place.closest('td, th, input, svg, pre, code') && /^[\w\s.@+/:()-]+$/.test(bare(node.data))) {
      const b = l.box(place);
      if (r.left - b.left < 4 && b.right - r.right > 24) say(node, `«${bare(node.data).trim().slice(0, 24)}» stands ${Math.round(b.right - r.right)}px from the right edge of its place`, r);
    }
  }

  // The first number of a cut text, or one near its start: a long text may end with «…» anywhere, and so may a list of codes.
  for (const [by, all] of cut) {
    const b = l.box(by);
    let numbers = 0;
    for (const [i, x] of all.entries()) {
      if ((x.t.match(/\d/g) ?? []).length < 1) continue;
      if (++numbers > 1 && i > 3) break;
      const [first] = linesOf(x.node, x.from, x.to);
      if (!first) continue;
      const gone = first.top > b.bottom - 4 || first.right < b.left + 1 || first.left > b.right - 1;
      const part = !gone && (first.left < b.left - 2 || first.right > b.right + 2);
      if (part && x.t.length > 2) say(x.node, `the number or code «${x.t}» is cut in its middle`, b);
      else if (gone && i <= 2) say(x.node, `«…» hides the number «${x.t}» of a short text`, b);
      else continue;
      break;
    }
  }

  for (const pill of [...l.root.querySelectorAll('.ams-pill')].filter(l.visible)) {
    const words = l.words(pill)[0]?.r;
    if (!words || words.width < 12) continue;
    let [left, right] = [words.left, words.right];
    for (let up = pill; up && up !== l.root; up = up.parentElement) if (/hidden|clip/.test(l.css(up).overflowX)) { left = Math.max(left, l.box(up).left); right = Math.min(right, l.box(up).right); }
    if (right - left < 12) out.push(l.fault('text', pill, 'a pill that shows none of its words'));
  }

  // The rows of a table: what is in a cell keeps a pixel from the lines of its row, a pill three.
  for (const table of [...l.root.querySelectorAll('tbody')].filter((t) => l.visible(t) && l.css(t).display === 'table-row-group')) {
    for (const tr of [...table.rows].slice(0, 12)) {
      if (!l.visible(tr)) continue;
      const row = l.box(tr);
      const hidden = (el) => { for (let up = el; up && up !== tr; up = up.parentElement) if (/hidden|clip/.test(l.css(up).overflowY) && l.box(up).bottom <= row.bottom) return true; return false; };
      const close = [...l.words(tr).filter((x) => !hidden(x.node.parentElement)).map((x) => ({ el: x.node.parentElement, r: x.r, least: 1 })), ...[...tr.querySelectorAll('.ams-pill')].filter(l.visible).map((el) => ({ el, r: l.box(el), least: 3 }))]
        .find((x) => x.r.top < row.top + x.least - 0.5 || x.r.bottom > row.bottom - x.least + 0.5);
      if (close) { out.push(l.fault('text', close.el, `runs out of its row, or touches its line: ${Math.round(close.r.top - row.top)}px from its top, ${Math.round(row.bottom - close.r.bottom)}px from its bottom`)); break; }
    }
  }
  return out;
}

/** A list. Above a phone and a tablet it opens with whole rows only and with three of them at least, each of one fixed height; it is a table wherever it has a
 * table's room, and no line of it is spent on one icon. */
export function lists(l, w) {
  const out = [];
  if (w.width <= 900 || w.mayScroll) return out;
  const px = Math.round;
  const open = l.root.matches('[role="dialog"]');

  if (!open && !w.record) {
    for (const area of [...l.root.querySelectorAll('.ams-frame-scroll')].filter(l.visible)) {
      const rows = [...area.querySelectorAll('tbody > tr')].filter((r) => l.visible(r) && l.css(r).display === 'table-row');
      if (!rows.length || area.scrollHeight <= area.clientHeight + 1) continue;
      const was = area.scrollTop;
      area.scrollTo({ top: 0, behavior: 'instant' });
      const end = Math.min(l.box(area).bottom, l.floor);
      const boxes = rows.map((el) => ({ el, r: l.box(el) }));
      // Steps to take or a card of figures stand before the rows, and move with them: no list, but a page with a table in it.
      if (boxes[0].r.top - l.box(area).top > 160) { area.scrollTo({ top: was, behavior: 'instant' }); continue; }
      const whole = boxes.filter((x) => x.r.bottom <= end + 1).length;
      const part = boxes.find((x) => x.r.top < end - 1.5 && x.r.bottom > end + 1.5);
      if (whole < 3 && rows.length > whole) out.push(l.fault('lists', area, `${whole} whole rows in sight, not 3 at least`));
      if (part) out.push(l.fault('lists', part.el, `a row half shown: ${px(end - part.r.top)}px of its ${px(part.r.height)}px`));
      const high = boxes.find((x) => x.r.height > 78);
      if (high) out.push(l.fault('lists', high.el, `a row ${px(high.r.height)}px high: the rows of a list have one fixed height`));
      area.scrollTo({ top: was, behavior: 'instant' });
    }
  }

  // 760px is the room from which a table is a table (`ui/table/table.scss`).
  if (w.width > 1180) {
    const cards = [...l.root.querySelectorAll('.ams-table-cards, table.ams-cards')].find((e) => l.visible(e) && l.box(e).width >= 760);
    if (cards) out.push(l.fault('lists', cards, `a table drawn as cards with ${px(l.box(cards).width)}px of room`));
  }

  const card = (el) => { for (let up = el.parentElement; up && up !== l.root; up = up.parentElement) if (parseFloat(l.css(up).borderTopLeftRadius) >= 8 && l.painted(up) && up.offsetHeight >= 100) return up; return l.root.querySelector('main') ?? l.root; };
  for (const c of l.controls) {
    if (c.kind !== 'button' || c.text || c.r.height < 24 || !c.el.closest('main, [role="dialog"]') || c.el.closest('header')) continue;
    const place = card(c.el);
    const beside = (r) => Math.min(r.bottom, c.r.bottom) - Math.max(r.top, c.r.top) > 6;
    if (l.controls.some((o) => o !== c && place.contains(o.el) && beside(o.r)) || l.words(place).some((x) => beside(x.r))) continue;
    out.push(l.fault('lists', c.el, `an icon alone takes a line of ${px(c.r.height)}px`));
  }
  return out;
}

/** Where things stand. Nothing runs out of its card; what is under the tabs keeps its distance; no mark is underlined with a link; the title of a column and its
 * numbers share an edge; the buttons of the items of a list start at one line; and a pager is not in sight without a row of its list. */
export function place(l, w) {
  const out = [];
  const px = Math.round;
  const fixed = (el, to) => { for (let up = el; up && up !== to; up = up.parentElement) if (/absolute|fixed|sticky/.test(l.css(up).position)) return true; return false; };
  const clips = (el, to) => { for (let up = el; up && up !== to; up = up.parentElement) if (/hidden|clip|auto|scroll/.test(l.css(up).overflowX)) return true; return false; };

  // 1. Out of a card: its texts and the boxes in it.
  const boxes = [...l.root.querySelectorAll('*')].filter((e) => e.offsetHeight >= 40 && e.offsetWidth >= 100 && parseFloat(l.css(e).borderTopLeftRadius) >= 8 && l.painted(e) && l.visible(e));
  const isBox = new Set(boxes);
  const around = (el) => { for (let up = el.parentElement; up && up !== l.root; up = up.parentElement) if (isBox.has(up)) return up; return null; };
  const past = (r, b) => Math.max(b.left - r.left, r.right - b.right);
  const seen = new Set();
  const leaves = (el, r) => {
    const b = around(el);
    if (!b || seen.has(b)) return;
    const by = past(r, l.box(b));
    if (by <= 2 || fixed(el, b) || /auto|scroll/.test(l.css(b).overflowX) || clips(el.parentElement === b ? el : el.parentElement, b)) return;
    seen.add(b);
    out.push(l.fault('place', el, `runs ${px(by)}px out of its card`, r));
  };
  for (const e of boxes) leaves(e, l.box(e));
  for (const { node, r } of l.words(l.root)) {
    const el = node.parentElement;
    const b = around(el);
    if (b && !seen.has(b) && past(r, l.box(b)) > 2 && !clips(el, b)) leaves(el, r);
  }

  // 2. Under the tabs.
  for (const tabs of [...l.root.querySelectorAll('[role="tablist"]')].filter(l.visible)) {
    const t = l.box(tabs);
    // What was scrolled lies under the tabs, and is not what stands there.
    const scrolled = (el) => { for (let up = el; up && up !== l.root; up = up.parentElement) if (up.scrollTop > 0) return true; return false; };
    const under = l.words(l.root).filter(({ node, r }) => !tabs.contains(node) && !scrolled(node.parentElement) && r.top > t.bottom - 12 && r.top < t.bottom + 6 && r.left < t.right && r.right > t.left && r.bottom > t.bottom + 4 && !fixed(node.parentElement, l.root))[0];
    if (under) out.push(l.fault('place', under.node.parentElement, `stands ${px(under.r.top - t.bottom)}px under the tabs`, under.r));
  }

  // 3. A mark that belongs to nothing.
  for (const a of [...l.root.querySelectorAll('a')].filter(l.visible)) {
    const mark = ['::before', '::after'].map((p) => getComputedStyle(a, p)).find((s) => /^"[^\w\p{L}\s]"$/u.test(s.content));
    if (mark && l.css(a).textDecorationLine.includes('underline')) out.push(l.fault('place', a, `the mark ${mark.content} is underlined with its link`));
  }

  // 4. Numbers under their title.
  const number = /^[\s\u200e\u200f\u2066-\u2069+−-]*[\d,]+(\.\d+)?(\s*(ج\.م\.?|%))?\s*$/;
  for (const table of [...l.root.querySelectorAll('table')].filter((t) => l.visible(t) && l.css(t).display === 'table')) {
    const titles = [...(table.tHead?.rows[0]?.cells ?? [])];
    const row = [...(table.tBodies[0]?.rows ?? [])].find((r) => l.visible(r) && r.cells.length === titles.length);
    if (!row) continue;
    titles.forEach((th, i) => {
      const [a, b] = [l.words(th).filter((x) => !x.node.parentElement.closest('.ams-pop')), l.words(row.cells[i])];
      if (!a.length || b.length !== 1 || !number.test(b[0].node.data) || row.cells[i].querySelector('input')) return;
      // A title that sorts is its whole button, with the arrow; a number in a pill is the pill.
      const title = l.controls.find((c) => th.contains(c.el) && c.text)?.r;
      const pill = b[0].node.parentElement.closest('.ams-pill');
      const n = pill ? l.box(pill) : b[0].r;
      const edge = (side, pick) => title?.[side] ?? pick(...a.map((x) => x.r[side]));
      const [left, right] = [Math.abs(edge('left', Math.min) - n.left), Math.abs(edge('right', Math.max) - n.right)];
      if (Math.min(left, right) > 5) out.push(l.fault('place', row.cells[i], `its numbers stand ${px(Math.min(left, right))}px from the edges of the title «${l.text(th).slice(0, 20)}»`));
    });
  }

  // 5. The buttons of a list's items.
  for (const list of [...l.root.querySelectorAll('ul, ol')].filter(l.visible)) {
    const items = [...list.children].filter((e) => l.visible(e)).map((li) => ({ li, r: l.box(li), buttons: l.controls.filter((c) => c.kind === 'button' && c.el.closest('li') === li).sort((a, b) => b.r.right - a.r.right) })).filter((x) => x.buttons.length > 1);
    if (!items.length) continue;
    const wraps = items.find((x) => x.buttons.some((c) => Math.abs(c.r.top + c.r.bottom - x.buttons[0].r.top - x.buttons[0].r.bottom) > 12));
    const first = items[0];
    const off = w.width > 900 && items.find((x) => Math.abs(x.r.left - first.r.left) < 1 && x.buttons.length === first.buttons.length && Math.abs(x.buttons[0].r.right - first.buttons[0].r.right) > 1.5);
    if (wraps && w.width > 900) out.push(l.fault('place', wraps.buttons.at(-1).el, 'a button of an item on a line of its own'));
    else if (off) out.push(l.fault('place', off.buttons[0].el, `starts ${px(Math.abs(off.buttons[0].r.right - first.buttons[0].r.right))}px from the line where the buttons of the other items start`));
  }

  // 6. A pager in sight, and nothing it pages through.
  if (w.record || l.root.matches('[role="dialog"]')) {
    for (const pager of [...l.root.querySelectorAll('ams-pager > *')].filter(l.visible)) {
      let list = pager.parentElement;
      while (list && list !== l.root && !list.querySelector('tbody, .ams-table-cards, ul, ol')) list = list.parentElement;
      const rows = list && [...list.querySelectorAll('tbody, .ams-table-cards, ul, ol')].find((e) => !pager.contains(e) && l.visible(e));
      const p = l.box(pager);
      if (rows && p.top < l.floor && l.box(rows).top > p.top) out.push(l.fault('place', pager, 'a pager in sight with no row of its list over it'));
    }
  }
  return out;
}
