/** Tashkeel (harakat, tanween, shadda, sukun, dagger alif) and the tatweel. */
const MARKS = /[ً-ٰٟـ]/g;

/**
 * UIA-R [W7]: Arabic text folded for a search, so «اصناف» finds «الأصناف» and «جمعيه» finds «جمعية»: alef forms
 * (أ إ آ ٱ) → ا, ة → ه, ى → ي, tashkeel and tatweel removed, Latin lower-cased, spaces collapsed. Search only — never
 * shown and never sent to the API.
 */
export function normalizeArabic(text: string): string {
  return text
    .replace(MARKS, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when every word of `query` occurs in `text`, both folded by `normalizeArabic`; an empty query matches. */
export function arabicIncludes(text: string, query: string): boolean {
  const haystack = normalizeArabic(text);
  return normalizeArabic(query)
    .split(' ')
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
