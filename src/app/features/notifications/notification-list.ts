import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subscription } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { NotificationNumber } from '@core/notifications/notification-number';
import { allowedActions, type NotificationKinds, type NotificationRow } from '@data/notifications/notification.model';
import { NotificationsApiService } from '@data/notifications/notifications-api.service';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsFilterChips, type FilterChip } from '@ui/filter-chips/filter-chips';
import { AmsIcon, type IconName } from '@ui/icon/icon';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { addDays, cairoDateOf, cairoTimeOf, formatDateOnly, todayCairo } from '@util/date';
import { NOTIFICATION_MODULES } from './notification-modules';
import { NotificationText } from './notification-text';
import { PushOffer } from './push-offer';
import { NotificationSettingsWindow } from './settings/notification-settings';

const PAGE_SIZE = 20;
type Show = 'all' | 'unread' | 'waiting';

interface ShownRow {
  readonly row: NotificationRow;
  readonly icon: IconName;
  readonly time: string;
  readonly says: string;
  /** The button beside it; null when there is nothing to do, or the caller may not do it. */
  readonly action: string | null;
}

/** «الإشعارات» (association_docs#293): the caller's notifications by day, newest first. A row and its button both `picked` it; what
 * opens then is `notifications-window.ts`. */
@Component({
  selector: 'app-notification-list',
  imports: [AmsButton, AmsDrawer, AmsEmpty, AmsFilterChips, AmsIcon, AmsLoadError, AmsLoading, AmsOpener, AmsPill, NotificationSettingsWindow, NotificationText, PushOffer],
  templateUrl: './notification-list.html',
  styleUrl: './notification-list.scss',
  host: { style: 'display: contents' },
})
export class NotificationListWindow {
  private readonly api = inject(NotificationsApiService);
  private readonly number = inject(NotificationNumber);
  private readonly errors = inject(ErrorDisplayService);
  private readonly destroyRef = inject(DestroyRef);

  readonly kinds = input.required<NotificationKinds>();
  readonly picked = output<NotificationRow>();
  readonly closed = output<void>();

  private readonly gear = viewChild<unknown, ElementRef<HTMLElement>>('gear', { read: ElementRef });
  private readonly show = signal<Show>('all');
  private readonly module = signal<string | null>(null);
  private readonly rows = signal<readonly NotificationRow[]>([]);
  private readonly modules = signal<readonly string[]>([]);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly more = signal<'idle' | 'busy' | 'failed'>('idle');
  /** The pages on screen: rows left out as already shown still count towards the page to ask for. */
  private pages = 0;
  private reading = Subscription.EMPTY;
  protected readonly marking = signal(false);
  /** «إعدادات الإشعارات» is open over the list. */
  protected readonly settings = signal(false);

  protected readonly filtered = computed(() => this.show() !== 'all' || this.module() !== null);
  protected readonly empty = computed(() => this.rows().length === 0);
  protected readonly hasMore = signal(false);
  protected readonly noneUnread = computed(() => !this.number.unread() && !this.rows().some((r) => r.isUnread));
  /** The first three are one choice; a module goes with it, and a second press takes the module off. */
  protected readonly filters = computed<readonly FilterChip[]>(() => {
    const unread = this.number.unread();
    const shows: readonly { readonly id: Show; readonly label: string }[] = [
      { id: 'all', label: 'الكل' },
      { id: 'unread', label: unread ? `غير مقروء (${unread})` : 'غير مقروء' },
      { id: 'waiting', label: 'تنتظر إجراء' },
    ];
    const modules = this.modules().filter((id) => id in NOTIFICATION_MODULES);
    return [
      ...shows.map((s) => ({ ...s, on: s.id === this.show() })),
      ...(modules.length > 1 ? modules.map((id) => ({ id, label: NOTIFICATION_MODULES[id].label, on: id === this.module() })) : []),
    ];
  });

  protected readonly days = computed(() => {
    const today = todayCairo();
    const names: Readonly<Record<string, string>> = { [today]: 'اليوم، ', [addDays(today, -1)]: 'أمس، ' };
    const days: { readonly day: string; readonly label: string; readonly rows: ShownRow[] }[] = [];
    for (const row of this.rows()) {
      const day = cairoDateOf(row.sentAtUtc);
      if (days.at(-1)?.day !== day) days.push({ day, label: `${names[day] ?? ''}${formatDateOnly(day)}`, rows: [] });
      days.at(-1)!.rows.push(this.shown(row));
    }
    return days;
  });

  constructor() {
    this.reload();
    this.destroyRef.onDestroy(() => this.reading.unsubscribe());
  }

  /** Reads the list again from its first page; the rows on screen stay until it is in. */
  reload(): void {
    this.reading.unsubscribe();
    this.more.set('idle');
    this.reading = this.read(0).subscribe({
      next: ({ items, modules, total }) => {
        this.rows.set(items);
        this.modules.set(modules);
        this.reached(1, total);
        this.state.set('ready');
      },
      error: () => this.state.set('failed'),
    });
  }

  /** Whether push shows on this device is chosen there too. */
  protected focusSettings(): void {
    this.gear()?.nativeElement.querySelector('button')?.focus();
  }

  protected retry(): void {
    this.state.set('loading');
    this.reload();
  }

  protected showMore(): void {
    this.reading.unsubscribe();
    this.more.set('busy');
    this.reading = this.read(this.pages).subscribe({
      next: ({ items, total }) => {
        // One that came since the page before pushed a row on to this one.
        this.rows.update((rows) => [...rows, ...items.filter((i) => !rows.some((r) => r.id === i.id))]);
        this.reached(items.length ? this.pages + 1 : Infinity, total);
        this.more.set('idle');
      },
      error: () => this.more.set('failed'),
    });
  }

  protected filter(id: string): void {
    if (id === 'all' || id === 'unread' || id === 'waiting') this.show.set(id);
    else this.module.update((now) => (now === id ? null : id));
    this.rows.set([]);
    this.retry();
  }

  protected markAllRead(): void {
    this.marking.set(true);
    this.api
      .markAllRead()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.marking.set(false);
          this.number.ask();
          this.reload();
        },
        error: (error: HttpErrorResponse) => {
          this.marking.set(false);
          this.errors.toastFor(error);
        },
      });
  }

  private read(page: number) {
    const show = this.show();
    return this.api.list({ unread: show === 'unread', waiting: show === 'waiting', module: this.module() ?? undefined, page, pageSize: PAGE_SIZE });
  }

  private reached(pages: number, total: number): void {
    this.pages = pages;
    this.hasMore.set(pages !== Infinity && this.rows().length < total);
  }

  private shown(row: NotificationRow): ShownRow {
    return {
      row,
      icon: NOTIFICATION_MODULES[row.module]?.icon ?? 'bell',
      time: cairoTimeOf(row.sentAtUtc),
      says: `${row.titleAr}${row.isLate ? '، متأخر' : ''}، ${row.isDone ? 'تم' : row.isUnread ? 'غير مقروء' : 'مقروء'}`,
      action: row.isDone ? null : (allowedActions(this.kinds()[row.kind])[0]?.label ?? null),
    };
  }
}
