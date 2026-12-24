import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, ElementRef, input, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { groupedCreateTypes, searchCreateTypes, usualCreateTypes } from '@core/nav/create-type-rules';
import type { CreateGroupId, CreateType } from '@core/nav/create-types';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsTabs } from '@ui/tabs/tabs';
import { inputValue } from '@util/dom';
import { mediaSignal, PHONE_QUERY } from '@util/media';

/**
 * «ماذا تريد أن تضيف؟»: the person's usual types as large buttons, a search over every type they may create, and the full list
 * by group - in place on a computer, in a sheet with a tab for each group on a phone. Every type is a real link to the
 * screen that owns it, which opens its create window (`core/nav/create-types.ts`).
 */
@Component({
  selector: 'app-home-create',
  imports: [NgTemplateOutlet, RouterLink, AmsDrawer, AmsIcon, AmsTabs],
  templateUrl: './home-create.html',
  styleUrl: './home-create.scss',
  host: { '(keydown.escape)': 'onEscape($event)' },
})
export class HomeCreate {
  /** The types this person may create, at least one. */
  readonly types = input.required<readonly CreateType[]>();

  protected readonly phone = mediaSignal(PHONE_QUERY);
  protected readonly query = signal('');
  /** The full list: in place on a computer, the sheet on a phone. */
  protected readonly open = signal(false);
  private readonly pickedTab = signal<CreateGroupId | null>(null);

  protected readonly usual = computed(() => usualCreateTypes(this.types()));
  protected readonly groups = computed(() => groupedCreateTypes(this.types()));
  protected readonly searching = computed(() => this.query().trim() !== '');
  protected readonly found = computed(() => searchCreateTypes(this.types(), this.query()));
  protected readonly tab = computed(() => this.groups().find((g) => g.id === this.pickedTab()) ?? this.groups()[0]);

  protected readonly inputValue = inputValue;
  private readonly box = viewChild<ElementRef<HTMLInputElement>>('box');
  private readonly toggle = viewChild<ElementRef<HTMLButtonElement>>('toggle');

  protected setOpen(open: boolean): void {
    this.open.set(open);
    this.query.set('');
  }

  protected pickTab(id: string): void {
    this.pickedTab.set(id as CreateGroupId);
    this.query.set('');
  }

  /** The sheet closes itself. On a computer a focused type goes away with the list, so the focus moves to what opened it. */
  protected onEscape(event: Event): void {
    if (this.phone() || !(this.open() || this.query())) return;
    event.preventDefault();
    const box = this.box()?.nativeElement;
    const toggle = this.toggle()?.nativeElement;
    if (event.target !== box && event.target !== toggle) (this.open() ? toggle : box)?.focus();
    this.setOpen(false);
  }
}
