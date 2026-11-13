import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { NavBadgeService } from '@core/nav/nav-badge.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { safeValue } from '../shared/finance-errors';
import { entryErrorMessage, entryStatusPill } from './entry-errors';
import { safeHttpResource } from '@util/safe-resource';

type Panel = 'reject' | 'reverse' | null;

/**
 * R2W6: one entry — the sentence (the API's), the places, the party, the fund, the status and its people, the
 * attachment. Actions by status × permission: Draft «تعديل» / «إرسال للاعتماد» / «إلغاء» (Create|Free); Pending
 * «اعتماد» / «رفض» (Approve) and «إلغاء»; Approved «عكس» with a reason (Create|Free; `Entry.HasSettlements` → «اعكس
 * السداد أولًا»); an approved owed-to-us amount still open «إعفاء» (Free, opens E5). Never an id on screen.
 */
@Component({
  selector: 'app-entry-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, RouterLink],
  templateUrl: './entry-drawer.html',
  styleUrls: ['../shared/finance.scss', './entries.scss'],
})
export class EntryDrawer {
  private readonly api = inject(EntriesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly badges = inject(NavBadgeService);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly enumLabel = enumLabel;
  protected readonly entryStatusPill = entryStatusPill;

  readonly entryId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
  readonly edit = output<string>();
  readonly forgive = output<string>();

  protected readonly entry = safeHttpResource<EntryItem>(() => {
    const id = this.entryId();
    return id ? `/api/finance/entries/${id}` : undefined;
  });
  protected readonly value = computed(() => safeValue(this.entry) ?? null);
  protected readonly loadError = computed(() => {
    const e = this.entry.error();
    return e ? entryErrorMessage(e, this.errorDisplay) : null;
  });

  protected readonly canWrite = computed(() => this.permissions.hasAny([FinancePermissions.Entries.Create, FinancePermissions.Entries.Free]));
  protected readonly canApprove = computed(() => this.permissions.has(FinancePermissions.Entries.Approve));
  protected readonly canFree = computed(() => this.permissions.has(FinancePermissions.Entries.Free));
  protected readonly canEdit = computed(() => {
    const e = this.value();
    if (!e || e.status !== 'Draft' || e.isSystemGenerated) return false;
    return ['Forgive', 'Free'].includes(e.template) ? this.canFree() : this.canWrite();
  });

  protected readonly panel = signal<Panel>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      this.entryId();
      untracked(() => {
        this.panel.set(null);
        this.reason.set('');
        this.error.set(null);
      });
    });
  }

  protected title = computed(() => {
    const e = this.value();
    return e ? `${enumLabel('entryTemplate', e.template)} — ${e.number}` : 'تسوية';
  });

  private async run(action: () => Promise<unknown>, done: string): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.toast.show(done, 'success');
      this.panel.set(null);
      this.reason.set('');
      this.entry.reload();
      this.badges.invalidateMany(['lnAppr']);
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(entryErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected submit(e: EntryItem): Promise<void> {
    return this.run(() => firstValueFrom(this.api.submit(e.id)), 'أُرسلت للاعتماد.');
  }
  protected cancel(e: EntryItem): Promise<void> {
    return this.run(() => firstValueFrom(this.api.cancel(e.id)), 'أُلغيت التسوية.');
  }
  protected approve(e: EntryItem): Promise<void> {
    return this.run(() => firstValueFrom(this.api.approve(e.id)), 'اعتُمدت التسوية.');
  }
  protected reject(e: EntryItem): Promise<void> {
    if (!this.reason().trim()) {
      this.error.set('اكتب سبب الرفض.');
      return Promise.resolve();
    }
    return this.run(() => firstValueFrom(this.api.reject(e.id, this.reason().trim())), 'رُفضت التسوية.');
  }
  protected reverse(e: EntryItem): Promise<void> {
    if (!this.reason().trim()) {
      this.error.set('اكتب سبب العكس.');
      return Promise.resolve();
    }
    return this.run(() => firstValueFrom(this.api.reverse(e.id, this.reason().trim())), 'أُنشئ مستند العكس — يعتمده شخص آخر.');
  }
  protected download(e: EntryItem): void {
    void this.api.downloadAttachment(e.id, e.attachmentFileName ?? 'attachment');
  }
  protected openPanel(p: Panel): void {
    this.error.set(null);
    this.reason.set('');
    this.panel.set(this.panel() === p ? null : p);
  }
}
