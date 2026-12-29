// Where the letters of a button are, read from its picture. The box of a label says nothing: the font draws most Arabic words
// above the middle of their line. Used by `button.mjs` (the shared button, every word) and by `rules.mjs` (every page).

/** The standard action words. The rule about the middle is about these. */
export const WORDS = [
  'حفظ', 'إلغاء', 'إغلاق', 'تعديل', 'إضافة', 'حذف', 'استلام', 'صرف', 'تحويل', 'تسوية', 'شراء', 'إرجاع', 'تمديد', 'تصدير', 'طباعة',
  'تنفيذ', 'تأكيد الأمر', 'مستند جديد', 'إعادة المحاولة', 'عرض الكل',
];
/** How far the letters may be from the middle, in CSS pixels: up or down, and to a side. */
export const UP = 1.5;
export const SIDE = 1;
/** For the arithmetic, not for the eye. */
export const ROOM = 0.01;

/** In the page: where the ink of each box is, from the picture: its distance from the box's middle, in CSS pixels. `from` and
 * `to` keep the search to the label of a button that has an icon too. `mark`: the colour the picture has in its corner; null when it
 * has another one there, so the picture is an older one (`letters.mjs`). */
export async function ink({ png, boxes, scale, mark }) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(img, 0, 0);
  if (mark && mark.some((v, i) => Math.abs(v - x.getImageData(1, 1, 1, 1).data[i]) > 2)) return null;
  return boxes.map((b) => {
    const [bx, by, bw, bh] = [b.x, b.y, b.w, b.h].map((v) => Math.round(v * scale));
    const { data } = x.getImageData(bx, by, bw, bh);
    const at = (px, py) => data.subarray((py * bw + px) * 4, (py * bw + px) * 4 + 3);
    const inset = Math.round(6 * scale);
    const first = b.from === undefined ? inset : Math.max(inset, Math.floor(b.from * scale) - bx);
    const end = b.to === undefined ? bw - inset : Math.min(bw - inset, Math.ceil(b.to * scale) - bx);
    const paper = at(inset, Math.floor(bh / 2));
    const far = (q) => Math.abs(q[0] - paper[0]) + Math.abs(q[1] - paper[1]) + Math.abs(q[2] - paper[2]);
    let most = 0;
    for (let py = inset / 2; py < bh - inset / 2; py++) for (let px = first; px < end; px++) most = Math.max(most, far(at(px, Math.floor(py))));
    let [top, bottom, left, right] = [bh, -1, bw, -1];
    for (let py = Math.ceil(inset / 2); py < bh - inset / 2; py++) for (let px = first; px < end; px++) if (far(at(px, py)) > most * 0.35) {
      top = Math.min(top, py); bottom = Math.max(bottom, py); left = Math.min(left, px); right = Math.max(right, px);
    }
    // From the button's exact box, not the rounded one the picture was cut by. + = below the middle.
    return { ...b, dy: (by + (top + bottom + 1) / 2) / scale - (b.y + b.h / 2), dx: (bx + (left + right + 1) / 2) / scale - (b.x + b.w / 2) };
  });
}
