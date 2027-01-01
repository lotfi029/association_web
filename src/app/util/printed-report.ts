/** One table of a printed report: a string for each column in every row and in the footer, in the columns' order. A cell with a code under its
 * name is «name\ncode». */
export interface PrintedTable {
  readonly title: string | null;
  readonly columns: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly footer: readonly string[] | null;
  readonly empty: string | null;
}

interface PrintedPart {
  readonly title: string;
  readonly metrics: readonly { readonly label: string; readonly value: string; readonly detail: string | null }[];
  readonly notes: readonly string[];
  readonly tables: readonly PrintedTable[];
}

/** What a report has on paper: the body of `POST /api/exports/pdf` (association_docs#260). */
export interface PrintedReport extends PrintedPart {
  readonly fileName: string;
  /** The applied filters, and the page when it is not the whole report. */
  readonly meta: readonly { readonly key: string; readonly value: string }[];
  readonly sections: readonly PrintedPart[];
}

/** Has the PDF of a report made and hands it over for printing; one that is not `wanted` any more when it comes is dropped. Answers what to say
 * when it was not made, else null. */
export type PrintReport = (report: PrintedReport, wanted: () => boolean) => Promise<string | null>;
