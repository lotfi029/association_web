/** RD2 (redesign v2, A2): the shared filter shape - one state for the desktop facet panel and the tablet/phone bar. */
export interface FacetOption {
  readonly value: string;
  readonly label: string;
}

export interface FacetGroup {
  readonly key: string;
  readonly label: string;
  readonly options: readonly FacetOption[];
  readonly collapsed?: boolean;
}

/** group key → the values chosen in it (OR inside a group, AND across groups). */
export type FacetSelection = Readonly<Record<string, readonly string[]>>;

/** group key → value → how many rows that value would give (every OTHER filter applied). */
export type FacetCounts = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** The selection with one value toggled in one group (immutable). */
export function toggleFacet(selection: FacetSelection, group: string, value: string): FacetSelection {
  const current = selection[group] ?? [];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  const out: Record<string, readonly string[]> = { ...selection };
  if (next.length) out[group] = next;
  else delete out[group];
  return out;
}

/** The selection with one group replaced (an empty list removes it). */
export function setFacet(selection: FacetSelection, group: string, values: readonly string[]): FacetSelection {
  const out: Record<string, readonly string[]> = { ...selection };
  if (values.length) out[group] = [...values];
  else delete out[group];
  return out;
}

/** How many values are chosen across all groups (the «فلاتر (n)» badge). */
export function facetCount(selection: FacetSelection): number {
  return Object.values(selection).reduce((n, v) => n + v.length, 0);
}
