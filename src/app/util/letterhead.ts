/**
 * LH: the official letterhead printed at the top of every printed page - the Arabic lines on the right (ministry, name,
 * «المشهرة برقم … لسنة …» in Arabic-Indic digits), the logo in the centre, the same three lines in English on the left.
 * Pure data shared by `ui/print-page` (the print header), `data/reference` (the saved letterhead) and the settings page.
 */
export interface PrintLetterhead {
  /** The name used by the watermark. */
  readonly name: string;
  readonly arabicLines: readonly string[];
  readonly latinLines: readonly string[];
  /** The address · phone line under the letterhead; empty = none. */
  readonly contact: string;
  /** An image URL (the uploaded logo as an object URL, or the default asset). */
  readonly logoUrl: string;
}

/** The default letterhead logo (navy Rowad), the same image the API's exports print. */
export const DEFAULT_LETTERHEAD_LOGO = 'brand/rowad-letterhead.png';

/** 0-9 → Arabic-Indic digits (built from the code point, so no Arabic-Indic digit is written in source - date gate). */
export function arabicIndicDigits(value: string): string {
  return value.replace(/[0-9]/g, (d) => String.fromCharCode(0x0660 + Number(d)));
}

/** The letterhead lines, built the way the API builds them (`OrganizationBranding.ArabicLines` / `LatinLines`). */
export function letterheadLines(values: {
  readonly nameAr: string;
  readonly nameLatin: string | null;
  readonly ministryAr: string | null;
  readonly ministryLatin: string | null;
  readonly registrationNo: string | null;
  readonly registrationYear: string | null;
}): { readonly arabicLines: readonly string[]; readonly latinLines: readonly string[] } {
  const no = values.registrationNo?.trim() || null;
  const year = values.registrationYear?.trim() || null;
  const arabicLines: string[] = [];
  const latinLines: string[] = [];
  if (values.ministryAr?.trim()) arabicLines.push(values.ministryAr.trim());
  arabicLines.push(values.nameAr.trim());
  if (no) {
    arabicLines.push(
      year
        ? `المشهرة برقم ${arabicIndicDigits(no)} لسنة ${arabicIndicDigits(year)}`
        : `المشهرة برقم ${arabicIndicDigits(no)}`,
    );
  }
  if (values.ministryLatin?.trim()) latinLines.push(values.ministryLatin.trim());
  if (values.nameLatin?.trim()) latinLines.push(values.nameLatin.trim());
  if (no) latinLines.push(year ? `Registered with No. ${no} for the year ${year}` : `Registered with No. ${no}`);
  return { arabicLines, latinLines };
}

/** The defaults (`OrganizationBranding.Default*` in the API). */
export const DEFAULT_PRINT_LETTERHEAD: PrintLetterhead = {
  name: 'جمعية رواد للأعمال الخيرية',
  ...letterheadLines({
    nameAr: 'جمعية رواد للأعمال الخيرية',
    nameLatin: 'Rowad for Charitable Works',
    ministryAr: 'وزارة التضامن الاجتماعي',
    ministryLatin: 'The Ministry of Social Solidarity',
    registrationNo: '2157',
    registrationYear: '2014',
  }),
  contact: '',
  logoUrl: DEFAULT_LETTERHEAD_LOGO,
};

