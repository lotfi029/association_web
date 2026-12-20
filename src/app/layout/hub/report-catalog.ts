import { Component, computed, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { IaIcon } from '@core/nav/ia';
import { AmsIcon } from '@ui/icon/icon';
import { arabicIncludes } from '@util/arabic-normalize';

/** One card: a report of a module's registry (opens `/reports?m=&r=`), or a link to the list a document report is
 * launched from (R1 / plan / R2 — «يُفتح من سجله»). */
export interface CatalogCard {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  /** «يحتاج اختيار»: the report has required filters (`requires.length > 0`). */
  readonly needsChoice: boolean;
  readonly path: string;
  readonly query: Readonly<Record<string, string>> | null;
  /** True for a link to another page («يُفتح من سجله»). */
  readonly external: boolean;
  /** FRD: the sub-heading inside the section (Finance's four groups); null = none. */
  readonly group?: string | null;
}

export interface CatalogSection {
  /** The Reports tab id (`inventory` / `kitchen` / `finance`). */
  readonly id: string;
  readonly label: string;
  readonly icon: IaIcon;
  readonly cards: readonly CatalogCard[];
}

/**
 * UIA-R (`docs/UI-REDESIGN-A-PLAN.md` §R.2): the Reports landing — a search over each report's name and description
 * (Arabic-folded, `util/arabic-normalize.ts`), «الكل» plus one chip per module the caller may open (`?m=`, so the choice
 * survives a reload), then one section per module (its icon, name and count) with a 3 / 2 / 1-column grid of link cards.
 * No favourites, no recents (owner decision). The hub decides which modules and reports are visible (their gates).
 */
@Component({
  selector: 'app-report-catalog',
  imports: [RouterLink, AmsIcon],
  templateUrl: './report-catalog.html',
  styleUrl: './report-catalog.scss',
})
export class ReportCatalog {
  readonly sections = input.required<readonly CatalogSection[]>();
  /** The `m` of the URL: one module, or null for «الكل». */
  readonly module = input<string | null>(null);

  protected readonly search = signal('');

  protected readonly shown = computed(() => {
    const module = this.module();
    const q = this.search();
    return this.sections()
      .filter((s) => !module || s.id === module)
      .map((s) => ({ ...s, cards: s.cards.filter((c) => arabicIncludes(`${c.label} ${c.description}`, q)) }))
      .filter((s) => s.cards.length > 0);
  });

  protected readonly empty = computed(() => this.shown().length === 0);

  /** FRD: a section's cards under their sub-headings, in first-seen order; one untitled group when none has a group. */
  protected groupsOf(cards: readonly CatalogCard[]): readonly { readonly label: string | null; readonly cards: readonly CatalogCard[] }[] {
    const out: { label: string | null; cards: CatalogCard[] }[] = [];
    for (const c of cards) {
      const label = c.group ?? null;
      let g = out.find((x) => x.label === label);
      if (!g) out.push((g = { label, cards: [] }));
      g.cards.push(c);
    }
    return out;
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }
}
