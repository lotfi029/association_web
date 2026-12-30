/**
 * BRD (the needs page in three groups): the page's sentences count in words up to ten («ثلاثة جاهزة الآن»), as the approved
 * design writes them, and in digits above.
 */
const WORDS: readonly string[] = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة'];

function word(n: number): string {
  return WORDS[n] ?? String(n);
}

function readyPhrase(n: number): string {
  if (n === 1) return 'واحد جاهز الآن';
  if (n === 2) return 'اثنان جاهزان الآن';
  return `${word(n)} جاهزة الآن`;
}

function lackingPhrase(n: number): string {
  if (n === 1) return 'واحد ينقصه شيء منك';
  if (n === 2) return 'اثنان ينقصهما شيء منك';
  return `${word(n)} ينقصها شيء منك`;
}

/** The line under the page title: what is ready now and what lacks something from the user. */
export function needsSummary(ready: number, lacking: number): string {
  const parts = [ready > 0 ? readyPhrase(ready) : null, lacking > 0 ? lackingPhrase(lacking) : null].filter((p): p is string => p !== null);
  return parts.length ? `${parts.join('، و')}.` : 'لا شيء ينتظرك الآن.';
}

/** The first group's button: the `n` needs it sends, out of the `ready` ones (more than one press takes). Null = how many is
 *  not known yet, so no number is said. */
export function executeAllLabel(n: number | null, ready: number | null = n): string {
  if (n === null) return 'تنفيذ الجاهز معًا';
  if (ready !== null && ready > n) return `تنفيذ أول ${n} من ${ready} معًا`;
  if (n === 2) return 'تنفيذ الاثنين معًا';
  return n <= 10 ? `تنفيذ ال${word(n)} معًا` : `تنفيذ الكل معًا (${n})`;
}

/** The confirmation's title for many needs. */
export function executeManyTitle(n: number): string {
  if (n === 2) return 'تنفيذ احتياجين';
  return n <= 10 ? `تنفيذ ${word(n)} احتياجات` : `تنفيذ ${n} احتياجًا`;
}
