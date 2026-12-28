import { Component, computed, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPageFrame } from '@ui/page-frame/page-frame';

/**
 * DS (association_docs#60): the one home of a module - «المطلوب الآن» first, then «الأرقام». No charts. The tasks are
 * `ams-attention-list` rows and the figures are `ams-stat-card` tiles, so every module home looks the same.
 *
 * It is a page frame of its own: the page is as tall as the window, with the title and the create button always in sight. The tasks and
 * the figures stand beside each other on a wide window.
 *
 * Slots: `[homeCreate]` the one create button (fixed at the bottom up to 900px wide), `[homeQuick]` quick buttons before the tasks
 * (`ams-action-tiles`), `[homeNotes]` what the page has to say under the tasks (more than it shows, hidden ones), the default
 * slot the figure tiles.
 */
@Component({
  selector: 'ams-module-home',
  imports: [AmsAttentionList, AmsButton, AmsCard, AmsLoadError, AmsLoading, AmsPageFrame],
  template: `
    <ams-page-frame [sectionRows]="whole() ? null : taskRows()">
      <header frameTitle class="ams-home__head">
        <h1>{{ heading() }}</h1>
        @if (subheading()) {
          <p>{{ subheading() }}</p>
        }
      </header>
      <ng-container ngProjectAs="[frameMain]"><ng-content select="[homeCreate]" /></ng-container>

      <div class="ams-home__quick"><ng-content select="[homeQuick]" /></div>

      <!-- Beside each other on a wide window. -->
      <div class="ams-home__sections">
        <ams-card class="ams-home__tasks" [heading]="tasksHeading()" [attr.aria-busy]="loading()" data-testid="home-tasks">
          @if (tasksCount() !== null) {
            <span amsCardActions class="ams-home__count" dir="ltr" data-testid="home-tasks-count">{{ tasksCount() }}</span>
          }
          @if (state() === 'tasks' && !allShown()) {
            <ams-button amsCardActions variant="ghost" (click)="showAll()" data-testid="home-tasks-all">عرض الكل</ams-button>
          }
          @switch (state()) {
            @case ('loading') {
              <ams-loading frameRows [rows]="taskRows()" [rowHeight]="84" />
            }
            @case ('failed') {
              <ams-load-error [message]="failedText()" (retried)="retried.emit()" />
            }
            @case ('empty') {
              <p class="ams-home__none" data-testid="home-tasks-none">{{ emptyText() }}</p>
            }
            @default {
              <ams-attention-list #list frameRows tabindex="-1" [boxed]="true" [items]="tasks()" [busy]="busy()" (acted)="acted.emit($event)" />
            }
          }
          <div class="ams-home__notes"><ng-content select="[homeNotes]" /></div>
        </ams-card>

        <section class="ams-home__figures" aria-labelledby="ams-home-figures">
          <h2 id="ams-home-figures">{{ figuresHeading() }}</h2>
          <div class="ams-home__tiles ams-figures"><ng-content /></div>
        </section>
      </div>
    </ams-page-frame>
  `,
  styleUrl: './module-home.scss',
})
export class AmsModuleHome {
  readonly heading = input.required<string>();
  /** One quiet line under the title, such as today's date. */
  readonly subheading = input('');
  readonly tasksHeading = input('المطلوب الآن');
  /** How many wait, beside the heading; none = not said (or not known yet). */
  readonly tasksCount = input<number | null>(null);
  readonly tasks = input.required<readonly AttentionItem[]>();
  /** The id of a task whose action is in flight. */
  readonly busy = input<string | null>(null);
  readonly loading = input(false);
  readonly failed = input(false);
  readonly emptyText = input('لا شيء مطلوب الآن.');
  readonly failedText = input('تعذّر تحميل المطلوب الآن.');
  readonly figuresHeading = input('الأرقام');
  /** The most tasks shown at first. A window without the room for them shows fewer, down to one, and «عرض الكل» shows them all. */
  readonly taskRows = input(5);

  private readonly frame = viewChild(AmsPageFrame);
  private readonly list = viewChild('list', { read: ElementRef<HTMLElement> });
  /** «عرض الكل» was pressed: every task, and the content scrolls. */
  protected readonly whole = signal(false);
  protected readonly shownRows = computed(() => this.frame()?.shownRows() ?? null);
  /** Every task is on screen, so what a page says of how many it shows is true. */
  readonly allShown = computed(() => this.tasks().length <= (this.shownRows() ?? Infinity));
  protected showAll(): void {
    this.whole.set(true);
    this.list()?.nativeElement.focus(); // the pressed button goes away
  }

  readonly acted = output<{ item: AttentionItem; action: string }>();
  readonly retried = output<void>();

  /** As in the list: a reload keeps the tasks on screen. */
  protected readonly state = computed(() => {
    if (this.loading() && this.tasks().length === 0) return 'loading';
    if (this.failed()) return 'failed';
    return this.tasks().length === 0 ? 'empty' : 'tasks';
  });
}
