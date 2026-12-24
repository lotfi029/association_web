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

/** True when every word of `query` occurs in `text`, both folded by `normalizeArabic`; an empty query matches.
 * It keeps «ال» as typed; `arabicSearch` is the one that drops it and says what to highlight. */
export function arabicIncludes(text: string, query: string): boolean {
  const haystack = normalizeArabic(text);
  return normalizeArabic(query)
    .split(' ')
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

/** A piece of a text as it was written; `hit` = highlight it. */
export interface TextPart {
  readonly text: string;
  readonly hit: boolean;
}

export interface ArabicSearchResult {
  /** Every word of the query is in the text; an empty query matches. */
  readonly matches: boolean;
  /** The whole text in order, cut at the highlights. The words found are marked even when another word is missing, so a
   * caller can match over a name and its description together and still highlight each one alone. */
  readonly parts: readonly TextPart[];
}

/**
 * A search that also says what to highlight. Folds like `normalizeArabic` and drops a leading «ال» from a query word when
 * at least 3 letters remain, so «الأصناف» finds «أصناف».
 */
export function arabicSearch(text: string, query: string): ArabicSearchResult {
  // Folding drops marks, so each folded letter remembers where it starts and ends in the original.
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const end = at + char.length;
    const letter = /\s/.test(char) ? ' ' : normalizeArabic(char);
    // A mark belongs to the letter before it, so the highlight never cuts between them.
    if (!letter && ends.length) ends[ends.length - 1] = end;
    for (const unit of letter.split('')) {
      folded += unit;
      starts.push(at);
      ends.push(end);
    }
    at = end;
  }

  const hits = new Array<boolean>(text.length).fill(false);
  let matches = true;
  for (const word of normalizeArabic(query).split(' ').filter(Boolean)) {
    const needle = word.startsWith('ال') && word.length >= 5 ? word.slice(2) : word;
    let i = folded.indexOf(needle);
    if (i < 0) matches = false;
    for (; i >= 0; i = folded.indexOf(needle, i + 1)) hits.fill(true, starts[i], ends[i + needle.length - 1]);
  }

  const parts: TextPart[] = [];
  for (let from = 0, to = 1; to <= text.length; to++) {
    if (to < text.length && hits[to] === hits[from]) continue;
    parts.push({ text: text.slice(from, to), hit: hits[from] });
    from = to;
  }
  return { matches, parts };
}
