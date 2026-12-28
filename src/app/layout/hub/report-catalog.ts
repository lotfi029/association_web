import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { IaIcon } from '@core/nav/ia';
import { PinStore } from '@data/reference/pin.store';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPinButton } from '@ui/pin-button/pin-button';
import { arabicSearch, normalizeArabic, TextPart } from '@util/arabic-normalize';
import { PAGE_RELOAD } from '../session-notice/page-reload';

/** One card: a report of a module's registry (opens `/reports?m=&r=`), or a link to the list a document report is
 * launched from (R1 / plan / R2 — «يُفتح من سجله»). */
export interface CatalogCard {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>> | null;
  /** True for a link to another page («يُفتح من سجله»). */
  readonly external: boolean;
  /** The heading the card is listed under in its module; null = none. */
  readonly group: string | null;
}

export interface CatalogSection {
  /** The Reports tab id (`inventory` / `kitchen` / `finance`). */
  readonly id: string;
  readonly label: string;
  readonly icon: IaIcon;
  readonly cards: readonly CatalogCard[];
}

/** A card with its name and description cut at the search's highlights. */
interface ShownCard extends CatalogCard {
  readonly pinId: string;
  readonly nameParts: readonly TextPart[];
  readonly descriptionParts: readonly TextPart[];
}

interface CardGroup {
  readonly label: string | null;
  readonly cards: readonly ShownCard[];
}

/**
 * UIA-R: the Reports landing, one module at a time - a large button per module with its number of reports (`?m=`, so the
 * choice survives a reload and Back), then that module's cards under their group headings. The search covers every module
 * and replaces the module view while it has text. The hub decides which modules and reports are visible (their gates).
 * OP-74: the person's pinned reports come first, each with its module (`PinStore`), except during a search.
 */
@Component({
  selector: 'app-report-catalog',
  imports: [NgTemplateOutlet, RouterLink, AmsButton, AmsEmpty, AmsIcon, AmsLoadError, AmsLoading, AmsPageFrame, AmsPinButton],
  templateUrl: './report-catalog.html',
  styleUrl: './report-catalog.scss',
})
export class ReportCatalog {
  readonly sections = input.required<readonly CatalogSection[]>();
  /** The `m` of the URL; null, or a module with no card, shows the first module that has one. */
  readonly module = input<string | null>(null);
  /** Every registry is in: before that the first module could still change. */
  readonly ready = input.required<boolean>();
  /** A registry failed to load: the page says so rather than leave its module out. */
  readonly failed = input(false);

  /** «إعادة المحاولة» reloads the page: the browser never requests a chunk again once its `import()` has failed. */
  protected readonly reload = inject(PAGE_RELOAD);

  protected readonly search = signal('');
  /** Text that folds to nothing (spaces, a lone tashkeel) is not a search. */
  protected readonly searching = computed(() => normalizeArabic(this.search()) !== '');

  private readonly box = viewChild.required<ElementRef<HTMLInputElement>>('box');

  /** Every module that has a card, with the cards the search leaves (all of them when there is none). */
  private readonly modules = computed(() => {
    const q = this.search();
    return this.sections()
      .filter((s) => s.cards.length > 0)
      .map((s) => ({
        ...s,
        groups: groupsOf(
          s.cards
            .filter((c) => arabicSearch(`${c.label} ${c.description}`, q).matches)
            .map((c) => ({ ...c, pinId: pinId(s, c), nameParts: arabicSearch(c.label, q).parts, descriptionParts: arabicSearch(c.description, q).parts })),
        ),
      }));
  });

  /** Every report on this page by its pin id: a pinned one that is not here is not the person's to run. */
  private readonly pinnable = computed(
    () => new Map(this.sections().flatMap((s) => s.cards.map((card) => [pinId(s, card), { card, module: s.label, icon: s.icon }] as const))),
  );
  protected readonly pins = inject(PinStore).list('reportPins', { canOpen: (id) => this.pinnable().has(id) });
  protected readonly pinned = computed(() => (this.searching() ? [] : this.pins.ids().flatMap((id) => ({ id, ...this.pinnable().get(id)! }))));

  private readonly chosen = computed(() => {
    if (this.searching()) return null;
    const modules = this.modules();
    return (modules.find((s) => s.id === this.module()) ?? modules[0])?.id ?? null;
  });

  protected readonly buttons = computed(() =>
    this.modules().map((s) => ({
      id: s.id,
      label: s.label,
      icon: s.icon,
      count: s.groups.reduce((n, g) => n + g.cards.length, 0),
      on: s.id === this.chosen(),
    })),
  );

  protected readonly total = computed(() => this.buttons().reduce((n, b) => n + b.count, 0));

  /** The chosen module under its group headings; or each module with a result, as one list under the module's name. */
  protected readonly shown = computed(() => {
    if (!this.searching()) return this.modules().filter((s) => s.id === this.chosen());
    return this.modules()
      .filter((s) => s.groups.length > 0)
      .map((s) => ({ ...s, groups: [{ label: null, cards: s.groups.flatMap((g) => g.cards) }] }));
  });

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
  }

  /** A module button leaves the search, also when its module is already in the address (no navigation then). A click that
   * opens a new tab leaves this page as it is. */
  protected onModule(event: MouseEvent): void {
    if (event.button || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    this.search.set('');
  }

  /** Unpins inside «المثبّتة», where the pressed button goes away: the focus moves to the next pin's first. */
  protected unpin(id: string, list: HTMLElement): void {
    const at = this.pins.ids().indexOf(id);
    const buttons = list.querySelectorAll<HTMLElement>('button');
    (buttons[at + 1] ?? buttons[at - 1] ?? this.box().nativeElement).focus();
    this.pins.toggle(id);
  }

  protected clearSearch(): void {
    this.search.set('');
    // The button that had the focus is about to go.
    this.box().nativeElement.focus();
  }
}

/** A report's id among the pins: two modules may have a report with the same key. */
function pinId(section: CatalogSection, card: CatalogCard): string {
  return `${section.id}:${card.id}`;
}

/** The cards under their headings, in first-seen order (the hub sends them in their groups' order). */
function groupsOf(cards: readonly ShownCard[]): readonly CardGroup[] {
  const out: { label: string | null; cards: ShownCard[] }[] = [];
  for (const c of cards) {
    let g = out.find((x) => x.label === c.group);
    if (!g) out.push((g = { label: c.group, cards: [] }));
    g.cards.push(c);
  }
  return out;
}
