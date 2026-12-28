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

/** The column titles of a list stay while its rows scroll: with the area at its end, they are at its top. A list is a table that is most of
 * what scrolls; a record may hold a table among other things. */
export function titles(l) {
  const out = [];
  const scrolls = (e) => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(l.css(e).overflowY);
  for (const area of [...l.root.querySelectorAll('*')].filter((e) => scrolls(e) && l.visible(e) && e.querySelector('thead'))) {
    const was = area.scrollTop;
    area.scrollTo({ top: area.scrollHeight, behavior: 'instant' });
    const top = l.box(area).top + area.clientTop;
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
  // A small card whose largest text is a number, or the «—» of one that is not known.
  const isFigure = ({ el, r }) => {
    const words = r.height <= 200 ? l.words(el) : [];
    if (!words.length || words.length > 8) return false;
    const size = (x) => parseFloat(l.css(x.node.parentElement).fontSize);
    const big = words.reduce((a, b) => (size(b) > size(a) ? b : a));
    return size(big) >= 18 && /^[\s\u2066-\u2069+−-]*(\d|—\s*$)/.test(big.node.data);
  };
  for (const strip of l.strips.values()) {
    const all = strip.filter(isFigure);
    if (all.length < 2) continue;
    const first = all[0];
    const level = (f) => all.filter((o) => Math.abs(o.r.top - f.r.top) <= 1);
    const odd = all.find((f) => Math.abs(f.r.width - first.r.width) > 1 || level(f).some((o) => o.r.height - f.r.height > 1));
    if (odd) out.push(l.fault('figures', odd.el, `${Math.round(odd.r.width)} by ${Math.round(odd.r.height)}px, not the box of the figures beside it`));
    const most = Math.max(...all.map((f) => level(f).length));
    if (w.width <= 560 && most > 3) out.push(l.fault('figures', first.el, `${most} figures in one row of a phone, not 3 at most`));
  }
  return out;
}
