import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, inject, input, linkedSignal, signal, type TemplateRef, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { groupedCreateTypes, searchCreateTypes, usualCreateTypes } from '@core/nav/create-type-rules';
import type { CreateGroupId, CreateType } from '@core/nav/create-types';
import { PinStore } from '@data/reference/pin.store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPinButton } from '@ui/pin-button/pin-button';
import { AmsTabs } from '@ui/tabs/tabs';
import { useOverlay } from '@ui/overlay/overlay-stack';
import { countAr } from '@util/date';
import { inputValue } from '@util/dom';
import { mediaSignal, PHONE_QUERY } from '@util/media';

/** A person's buttons are at most this many. */
const MAX_BUTTONS = 6;
const FULL = 'أزرارك ستة. أزل واحدًا أولًا.';
const USUAL_BACK = 'لم يبقَ زر مثبّت، فعادت الأزرار المعتادة.';
const NO_MATCH = 'لا يوجد مستند بهذا الاسم.';

/**
 * «ماذا تريد أن تضيف؟»: the person's own six types as large buttons, a search over every type they may create, and the full
 * list by group, where a pin beside each type makes it a button - in place on a computer, in a sheet with a tab for each
 * group on a phone. Every type is a real link to the
 * screen that owns it, which opens its create window (`core/nav/create-types.ts`).
 */
@Component({
  selector: 'app-home-create',
  imports: [NgTemplateOutlet, RouterLink, AmsButton, AmsDrawer, AmsIcon, AmsPinButton, AmsTabs],
  templateUrl: './home-create.html',
  styleUrl: './home-create.scss',
  host: { '(document:keydown.escape)': 'onEscape($event)' },
})
export class HomeCreate {
  /** The types this person may create, at least one. */
  readonly types = input.required<readonly CreateType[]>();
  /** False: the page draws the phone's `sheet` itself, outside its part that scrolls. */
  readonly ownSheet = input(true);
  readonly sheet = viewChild.required<TemplateRef<unknown>>('sheet');

  protected readonly phone = mediaSignal(PHONE_QUERY);
  protected readonly query = signal('');
  /** The full list: in place on a computer, the sheet on a phone. */
  protected readonly open = signal(false);
  private readonly pickedTab = signal<CreateGroupId | null>(null);

  /** The person's own buttons, kept on the server; the usual types until they pin one. */
  protected readonly pins = inject(PinStore).list('createPins', {
    canOpen: (id) => this.types().some((t) => t.id === id),
    limit: MAX_BUTTONS,
    startWith: () => usualCreateTypes(this.types()).map((t) => t.id),
  });
  protected readonly buttons = computed(() => this.pins.ids().flatMap((id) => this.types().filter((t) => t.id === id)));
  /** What the last press of a pin has to say, beside the count; gone when the list on screen changes. */
  protected readonly notes = linkedSignal<unknown, readonly { readonly text: string }[]>({
    source: () => [this.open(), this.query(), this.pickedTab()],
    computation: () => [],
  });
  protected readonly groups = computed(() => groupedCreateTypes(this.types()));
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly found = computed(() => searchCreateTypes(this.types(), this.query()));
  /** What the status region says of the search: the number of matches, or that there is none. */
  protected readonly said = computed(() => {
    if (!this.searching()) return '';
    const n = this.found().length;
    return n ? countAr(n, 'نتيجة واحدة', 'نتيجتان', 'نتائج', 'نتيجة') : NO_MATCH;
  });
  protected readonly maxButtons = MAX_BUTTONS;
  protected readonly noMatch = NO_MATCH;
  protected readonly tab = computed(() => this.groups().find((g) => g.id === this.pickedTab()) ?? this.groups()[0]);

  protected readonly inputValue = inputValue;
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly toggle = viewChild<unknown, ElementRef<HTMLElement>>('toggle', { read: ElementRef });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  /** On the overlay stack while there is something to close, so a window, a menu or the search over the page has Escape first. */
  private readonly overlay = useOverlay(() => !this.phone() && (this.open() || this.query() !== ''), 'home-create');

  protected setOpen(open: boolean): void {
    this.open.set(open);
    this.query.set('');
  }

  protected pickTab(id: string): void {
    this.pickedTab.set(id as CreateGroupId);
    this.query.set('');
  }

  protected togglePin(id: string): void {
    if (this.pins.full() && !this.pins.ids().includes(id)) return this.notes.set([{ text: FULL }]);
    const last = this.pins.ids().length === 1 && this.pins.ids()[0] === id;
    this.pins.toggle(id);
    this.notes.set(last && this.pins.ids().length > 0 ? [{ text: USUAL_BACK }] : []);
  }

  /** From anywhere on the page; the phone's sheet closes itself. A focused type goes away with the list, so the focus moves
   * to what opened it; a focus elsewhere on the page stays where it is. */
  protected onEscape(event: Event): void {
    if (event.defaultPrevented || !this.overlay.isTop()) return;
    event.preventDefault();
    const box = this.box()?.nativeElement;
    const toggle = this.toggle()?.nativeElement.querySelector('button');
    const focused = document.activeElement;
    if (focused !== box && focused !== toggle && this.host.nativeElement.contains(focused)) (this.open() ? toggle : box)?.focus();
    this.setOpen(false);
  }
}
