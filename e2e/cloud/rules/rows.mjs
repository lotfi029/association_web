// The rules of lists and of figures (association_docs#232, "Rows, cards, spacing" and "Fitting the window"). They run inside the page like the
// rules in `measure.mjs`: `(l, w) => faults`, with `l` from `look.mjs`.

/** Every row of a list has one height. The buttons of a row stand in its last column, in the middle of its height, and those of all
 * rows start at one line. A row with fields in it is a form, not a row of a list. */
export function rows(l) {
  const out = [];
  const px = (n) => Math.round(n * 10) / 10;
  for (const list of l.root.querySelectorAll('tbody, .ams-table-cards, .ams-row-cards')) {
    const all = [...list.children].filter((r) => l.visible(r) && !r.querySelector('input:not([type="checkbox"]), select, textarea') && !r.matches('.ams-table-card--footer'));
    const usual = all.map((r) => l.box(r).height).sort((a, b) => a - b)[Math.floor(all.length / 2)];
    const odd = all.find((r) => Math.abs(l.box(r).height - usual) > 1);
    if (odd) out.push(l.fault('rows', odd, `${px(l.box(odd).height)}px high in a list whose rows are ${px(usual)}px`));
    if (!list.matches('tbody')) continue;
    let line = null;
    for (const r of all) {
      const buttons = l.controls.filter((c) => c.kind === 'button' && r.contains(c.el)).sort((a, b) => b.r.right - a.r.right);
      if (!buttons.length) continue;
      const at = l.box(r);
      const first = buttons[0];
      const aside = buttons.find((c) => !r.lastElementChild.contains(c.el));
      const off = buttons.map((c) => ({ c, by: px((c.r.top + c.r.bottom) / 2 - (at.top + at.bottom) / 2) })).find((x) => Math.abs(x.by) > 1.5);
      line ??= first.r.right;
      if (aside) out.push(l.fault('rows', aside.el, 'a button of a row that is not in its last column'));
      else if (off) out.push(l.fault('rows', off.c.el, `${Math.abs(off.by)}px ${off.by > 0 ? 'under' : 'over'} the middle of its row`));
      else if (Math.abs(first.r.right - line) > 1) out.push(l.fault('rows', first.el, `starts ${px(Math.abs(first.r.right - line))}px from the line where the buttons of the other rows start`));
      else continue;
      break;
    }
  }
  return out;
}

/** The texts of one cell or of one card stand beside or under each other: none lies over another, none runs out of its cell, and no number is cut or broken. */
export function cells(l) {
  const out = [];
  const hides = (el, cell) => { for (let up = el; up && up !== cell.parentElement; up = up.parentElement) if (/hidden|clip/.test(l.css(up).overflowX + l.css(up).overflowY)) return up; return null; };
  for (const cell of l.root.querySelectorAll('td, tbody th, .ams-table-card, li, dl > div')) {
    if (!l.visible(cell) || cell.querySelector('td, li, .ams-table-card')) continue;
    // Each line of each text, without the lines that a cut name hides.
    const lines = l.words(cell).flatMap(({ node, r }) => {
      const by = hides(node.parentElement, cell);
      const end = by ? l.box(by) : null;
      const range = document.createRange();
      range.selectNodeContents(node);
      return [...range.getClientRects()].filter((q) => q.width > 1 && (!end || q.top < end.bottom - 4)).map((q) => ({ node, whole: r, by: end, r: end ? new DOMRect(Math.max(q.left, end.left), q.top, Math.max(0, Math.min(q.right, end.right) - Math.max(q.left, end.left)), q.height) : q })).filter((x) => x.r.width > 3);
    });
    const over = lines.find((a, i) => lines.slice(0, i).some((b) => a.node !== b.node && Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > 3
      && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > Math.min(a.r.height, b.r.height) * 0.5));
    const at = l.box(cell);
    const wide = lines.find((a) => !a.by && (a.r.left < at.left - 1.5 || a.r.right > at.right + 1.5));
    const number = lines.find((a) => a.by && /^[\s\u2066-\u2069+−-]*\d[\d,]*(\.\d+)?\s*(ج\.م\.)?\s*$/.test(a.node.data) && (a.whole.left < a.by.left - 1.5 || a.whole.right > a.by.right + 1.5));
    // A figure on more lines than itself and its currency was broken inside its digits.
    const digits = l.words(cell).find(({ node }) => {
      const said = node.data.trim();
      if (!/^\d[\d,]*(\.\d+)?(\s*ج\.م\.)?$/.test(said)) return false;
      const range = document.createRange();
      range.selectNodeContents(node);
      return new Set([...range.getClientRects()].filter((q) => q.width > 1).map((q) => Math.round(q.top / 6))).size > (said.includes('ج') ? 2 : 1);
    });
    if (over) out.push(l.fault('cells', over.node.parentElement, `«${over.node.data.trim().slice(0, 20)}» lies over another text of its cell`, over.r));
    else if (wide) out.push(l.fault('cells', wide.node.parentElement, `«${wide.node.data.trim().slice(0, 20)}» runs ${Math.round(Math.max(at.left - wide.r.left, wide.r.right - at.right))}px out of its cell`, wide.r));
    else if (digits) out.push(l.fault('cells', digits.node.parentElement, `the number «${digits.node.data.trim().slice(0, 20)}» is broken into lines`, digits.r));
    else if (number) out.push(l.fault('cells', number.node.parentElement, `the number «${number.node.data.trim().slice(0, 20)}» is cut`, number.r));
  }
  return out;
}

/** The column titles of a list stay while its rows scroll: with the area at its end, they are at its top. A list is a table that is most of
 * what scrolls; a record may hold a table among other things. */
export function titles(l) {
  const out = [];
  const scrolls = (e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(l.css(e).overflowY);
  for (const area of [...l.root.querySelectorAll('*')].filter((e) => scrolls(e) && l.visible(e) && e.querySelector('thead'))) {
    const was = area.scrollTop;
    area.scrollTo({ top: area.scrollHeight, behavior: 'instant' });
    // Its place is the top of what moves, or right under the tabs that stay there too.
    const tabs = [...area.querySelectorAll('[role="tablist"]')].find((e) => l.visible(e) && Math.abs(l.box(e).top - l.box(area).top) < 6);
    const top = tabs ? l.box(tabs).bottom : l.box(area).top + area.clientTop;
    for (const table of area.querySelectorAll('table')) {
      const title = [...table.querySelectorAll('thead th')].find(l.visible);
      if (!title) continue;
      const [t, h] = [l.box(table), l.box(title)];
      if (t.height < area.scrollHeight * 0.6 || t.top > top - 1 || t.bottom < top + h.height * 2) continue;
      if (Math.abs(h.top - top) > 5) out.push(l.fault('titles', title, `a column title leaves its place by ${Math.round(Math.abs(h.top - top))}px as the rows scroll`));
    }
    area.scrollTo({ top: was, behavior: 'instant' });
  }
  return out;
}

/** Figures beside each other are equal boxes, and a phone has at most 3 of them in a row. */
export function figures(l, w) {
  const out = [];
  for (const all of l.figures()) {
    const first = all[0];
    const level = (f) => all.filter((o) => Math.abs(o.r.top - f.r.top) <= 1);
    const odd = all.find((f) => Math.abs(f.r.width - first.r.width) > 1 || level(f).some((o) => o.r.height - f.r.height > 1));
    if (odd) out.push(l.fault('figures', odd.el, `${Math.round(odd.r.width)} by ${Math.round(odd.r.height)}px, not the box of the figures beside it`));
    const most = Math.max(...all.map((f) => level(f).length));
    if (w.width <= 560 && most > 3) out.push(l.fault('figures', first.el, `${most} figures in one row of a phone, not 3 at most`));
  }
  return out;
}

/** A list that has rows shows a whole one before anything is scrolled (association_docs#232). It is asked of the page that is a list (`ams-list-frame`), not of a
 * report, a record or a window. Rows drawn as cards are let off twice: a card higher than all the room, which nothing over it pushed out, and a card under something
 * that is pressed (filters, steps to take), which a person must meet before the rows. The rows of a table are never let off. */
export function first(l, w) {
  const out = [];
  if (w.record || w.mayScroll || l.root.matches('[role="dialog"]')) return out;
  const px = Math.round;
  for (const area of [...l.root.querySelectorAll('ams-list-frame .ams-frame-scroll')].filter(l.visible)) {
    const row = [...area.querySelectorAll('tbody > tr, .ams-table-cards > *, .ams-row-cards > *')].find(l.visible);
    if (!row || area.scrollHeight <= area.clientHeight + 1) continue;
    const was = area.scrollTop;
    area.scrollTo({ top: 0, behavior: 'instant' });
    const [r, room] = [l.box(row), l.box(area)];
    const end = Math.min(room.bottom, l.floor);
    const card = l.css(row).display !== 'table-row';
    const pressed = l.controls.some((c) => area.contains(c.el) && l.box(c.el).bottom <= r.top + 1);
    const letOff = card && (r.height > end - room.top || pressed);
    if (r.bottom > end + 1 && !letOff) out.push(l.fault('first', row, `no whole row in sight: the first one starts ${px(r.top - room.top)}px down and is ${px(r.height)}px high, in a room of ${px(end - room.top)}px`));
    area.scrollTo({ top: was, behavior: 'instant' });
  }
  return out;
}
