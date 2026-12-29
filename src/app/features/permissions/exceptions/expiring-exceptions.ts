import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, signal, untracked } from '@angular/core';
import { ExceptionWrites } from '@data/hr/exception-writes';
import { AmsAttentionList, type AttentionItem } from '@ui/attention-list/attention-list';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { cairoDateOf, countAr, formatDateOnly } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import type { ExpiringOverride, PermissionCatalogEntry } from '../models/permission.model';

/**
 * The notice above «الموظفون» (association_docs#182): how many exceptions end soon, and the window that lists them. The API
 * keeps to the reader's scope and to the notice period of the settings. The page brings this only to who may manage
 * exceptions, and opens the person a row names; their window lies over this one, so closing it comes back to the list.
 */
@Component({
  selector: 'app-expiring-exceptions',
  imports: [AmsAttentionList, AmsButton, AmsDrawer, AmsLoadError, AmsOpener, AmsPill],
  templateUrl: './expiring-exceptions.html',
  // The rows look like those of «الصلاحيات الخاصة».
  styleUrls: ['./employee-exceptions.scss', './expiring-exceptions.scss'],
})
export class ExpiringExceptions {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** The person whose window is open now. */
  readonly openedPerson = input<string | null>(null);
  /** Opens a person at «الصلاحيات الخاصة». An input: `NgComponentOutlet` binds no outputs. */
  readonly openPerson = input.required<(employeeId: string) => void>();
  /** The notice period in days, from the answer of the list; null until it is read. */
  readonly noticeDays = input<number | null>(null);

  protected readonly soon = safeHttpResource<readonly ExpiringOverride[]>(() => '/api/permissions/expiring');
  protected readonly listing = signal(false);
  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => (this.listing() ? '/api/permissions/catalog' : undefined));

  private readonly within = computed(() => {
    const days = this.noticeDays();
    return days === null ? null : `خلال ${countAr(days, 'يوم', 'يومين', 'أيام', 'يومًا')}`;
  });
  protected readonly about = computed(() => {
    const within = this.within();
    return within ? `${within}. بعدها يعود الموظف إلى صلاحيات أدواره.` : 'بعد آخر يوم يعود الموظف إلى صلاحيات أدواره.';
  });
  protected readonly notice = computed<readonly AttentionItem[]>(() => {
    const n = this.soon.value()?.length;
    if (!n) return [];
    const title = `${countAr(n, 'استثناء واحد ينتهي', 'استثناءان ينتهيان', 'استثناءات تنتهي', 'استثناءً ينتهي')} ${this.within() ?? 'قريبًا'}`;
    return [{ id: 'soon', title, meta: '', actions: [{ id: 'show', label: 'عرض', variant: 'secondary' }] }];
  });

  /** In the API's order: the nearest end first. */
  protected readonly rows = computed(() => {
    const labels = new Map(this.catalog.value()?.map((c) => [c.permission, c.labelAr]));
    return (this.soon.value() ?? []).map((x) => ({
      key: `${x.employeeId} ${x.permission}`,
      employeeId: x.employeeId,
      name: x.employeeNameAr,
      given: x.isGranted,
      about: [labels.get(x.permission) ?? '—', x.reason].filter(Boolean).join(' · '),
      end: `ينتهي ${formatDateOnly(cairoDateOf(x.expiresAt))}`,
    }));
  });

  constructor() {
    inject(ExceptionWrites).onEach(() => this.soon.reload());
    // Back from a person whose row went meanwhile (its exception was cancelled): nothing has the focus, so the list takes it.
    effect(() => {
      if (this.openedPerson() || !untracked(this.listing)) return;
      afterNextRender(
        () =>
          setTimeout(() => {
            if (document.activeElement === document.body) this.host.querySelector<HTMLElement>('.ams-drawer__body')?.focus();
          }),
        { injector: this.injector },
      );
    });
  }
}
