import { Component, computed, input, output } from '@angular/core';
import { AmsAttentionList, AttentionItem } from '@ui/attention-list/attention-list';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';

/**
 * DS (association_docs#60): the one home of a module - «المطلوب الآن» first, then «الأرقام». No charts. The tasks are
 * `ams-attention-list` rows and the figures are `ams-stat-card` tiles, so every module home looks the same.
 *
 * Slots: `[homeCreate]` the one create button (fixed at the bottom on a phone), `[homeQuick]` quick buttons before the tasks
 * (`ams-action-tiles`), `[homeNotes]` what the page has to say under the tasks (more than it shows, hidden ones), the default
 * slot the figure tiles.
 */
@Component({
  selector: 'ams-module-home',
  imports: [AmsAttentionList, AmsCard, AmsLoadError, AmsLoading],
  template: `
    <header class="ams-home__head">
      <div>
        <h1>{{ heading() }}</h1>
        @if (subheading()) {
          <p>{{ subheading() }}</p>
        }
      </div>
      <div class="ams-home__create"><ng-content select="[homeCreate]" /></div>
    </header>

    <div class="ams-home__quick"><ng-content select="[homeQuick]" /></div>

    <ams-card [heading]="tasksHeading()" [attr.aria-busy]="loading()" data-testid="home-tasks">
      @if (tasksCount() !== null) {
        <span amsCardActions class="ams-home__count" dir="ltr" data-testid="home-tasks-count">{{ tasksCount() }}</span>
      }
      @switch (state()) {
        @case ('loading') {
          <ams-loading />
        }
        @case ('failed') {
          <ams-load-error [message]="failedText()" (retried)="retried.emit()" />
        }
        @case ('empty') {
          <p class="ams-home__none" data-testid="home-tasks-none">{{ emptyText() }}</p>
        }
        @default {
          <ams-attention-list [boxed]="true" [items]="tasks()" [busy]="busy()" (acted)="acted.emit($event)" />
        }
      }
      <div class="ams-home__notes"><ng-content select="[homeNotes]" /></div>
    </ams-card>

    <section class="ams-home__figures" aria-labelledby="ams-home-figures">
      <h2 id="ams-home-figures">{{ figuresHeading() }}</h2>
      <div class="ams-home__tiles"><ng-content /></div>
    </section>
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

  readonly acted = output<{ item: AttentionItem; action: string }>();
  readonly retried = output<void>();

  /** As in the list: a reload keeps the tasks on screen. */
  protected readonly state = computed(() => {
    if (this.loading() && this.tasks().length === 0) return 'loading';
    if (this.failed()) return 'failed';
    return this.tasks().length === 0 ? 'empty' : 'tasks';
  });
}
