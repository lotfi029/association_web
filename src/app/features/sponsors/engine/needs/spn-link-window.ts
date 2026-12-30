import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, noAnswer, wasDone } from '@core/errors/lost-answer';
import type { SpnNeedSummary, SpnSponsorshipDetail } from '@data/sponsors/models/spn.model';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsLoading } from '@ui/load-state/load-state';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { SpnRecipientName } from '../spn-recipient-name';
import { httpError } from '../spn-shared';
import { assignMemberOptions, sponsorsHimself } from '../sponsorships/assign-members';

const LINKED = 'الاحتياج رُبط بالكفالة';
type Link = Parameters<SpnApiService['assign']>[1];

/**
 * «ربط بكفالة» (association_docs#299): from a need that has none, the sponsorship that will pay for it (`POST
 * /sponsorships/{id}/assignments`, Sponsorships.Manage). The sponsorship's own window does the same from its side, with «إسناد احتياج».
 * The need is called by its number and who it is for: its title may tell of an illness.
 */
@Component({
  selector: 'app-spn-link-window',
  imports: [AmsDialog, AmsField, AmsLoading, SpnLookupPicker, SpnRecipientName],
  template: `
    <ams-dialog [open]="true" (openChange)="!$event && closed.emit()" title="ربط بكفالة" size="md" saveLabel="ربط" [busy]="busy() || !need()" (saved)="link()" testId="spn-link-window">
      @if (need(); as n) {
        <p>الاحتياج <bdi dir="ltr">{{ n.number }}</bdi> — <app-spn-recipient-name [of]="n.recipient" /></p>
        <div class="grid2">
          <app-spn-lookup-picker class="full" label="الكفالة" [search]="search" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
          <ams-field class="full" kind="select" label="على" [options]="members()" [disabled]="!members().length" [(value)]="memberId" />
          <ams-field kind="date" label="من تاريخ" [minDate]="today" [(value)]="from" />
        </div>
      } @else if (!error()) {
        <ams-loading [compact]="true" />
      }
      @if (error()) {
        <p class="error" role="alert">{{ error() }}</p>
      }
    </ams-dialog>
  `,
  styleUrl: '../spn.scss',
})
export class SpnLinkWindow {
  private readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly destroyed = inject(DestroyRef);

  readonly needId = input.required<string>();
  readonly closed = output<void>();
  readonly linked = output<void>();

  protected readonly today = todayCairo();
  protected readonly need = signal<SpnNeedSummary | null>(null);
  private readonly sponsorship = signal<SpnSponsorshipDetail | null>(null);
  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly members = computed(() => assignMemberOptions(this.sponsorship()));
  protected readonly memberId = signal<string | null>(null);
  protected readonly from = signal<string | null>(this.today);
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly search: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, page: 0, pageSize: 20 }));
    return page.items.filter((s) => s.status !== 'Closed').map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  constructor() {
    effect(() => {
      const id = this.needId();
      untracked(() => void this.loadNeed(id));
    });
    effect(() => {
      const id = this.sponsorshipId();
      untracked(() => void this.loadSponsorship(id));
    });
  }

  private async loadNeed(id: string): Promise<void> {
    try {
      this.need.set((await firstValueFrom(this.api.need(id))).need);
    } catch (e) {
      this.fail(e, 'تعذّر تحميل الاحتياج.');
    }
  }

  private async loadSponsorship(id: string | null): Promise<void> {
    this.sponsorship.set(null);
    this.memberId.set(null);
    if (!id) return;
    this.error.set('');
    try {
      const detail = await firstValueFrom(this.api.sponsorship(id));
      if (this.sponsorshipId() !== id) return;
      this.sponsorship.set(detail);
      this.memberId.set((this.members()[0]?.value as string | undefined) ?? null);
      this.error.set(this.himself());
    } catch (e) {
      this.fail(e, 'تعذّر تحميل الكفالة.');
    }
  }

  /** Why the chosen sponsorship can't take the need, or nothing. */
  private himself(): string {
    const need = this.need();
    return need && sponsorsHimself(need, this.sponsorship()) ? 'لا يكفل الكفيل احتياجًا يخصه هو.' : '';
  }

  protected async link(): Promise<void> {
    const sponsorship = this.sponsorship();
    const from = this.from();
    const direct = sponsorship?.sponsorship.type === 'Direct';
    this.error.set(!sponsorship ? 'اختر الكفالة.' : !from ? 'اختر التاريخ.' : direct && !this.memberId() ? 'لا كفيل نشط في الكفالة.' : this.himself());
    if (this.error() || !sponsorship || !from) return;
    this.busy.set(true);
    const sent: Link = { needId: this.needId(), memberId: this.memberId() || null, fromDate: from };
    try {
      await firstValueFrom(this.api.assign(sponsorship.sponsorship.id, sent));
      this.done('رُبط الاحتياج بالكفالة.');
    } catch (e) {
      if (!noAnswer(e)) this.fail(e, 'تعذّر ربط الاحتياج.');
      else if (await this.isLinked(sponsorship.sponsorship.id, sent)) this.done(wasDone(LINKED));
      else this.say(mayBeDone(LINKED));
    } finally {
      this.busy.set(false);
    }
  }

  /** After a lost answer: the need carries exactly the link that was sent. A read that failed shows nothing. */
  private async isLinked(sponsorshipId: string, sent: Link): Promise<boolean> {
    try {
      const { assignments } = await firstValueFrom(this.api.need(sent.needId));
      return assignments.some((a) => a.status === 'Active' && a.sponsorshipId === sponsorshipId && a.memberId === sent.memberId && a.fromDate === sent.fromDate);
    } catch {
      return false;
    }
  }

  private done(text: string): void {
    this.toast.show(text, 'success');
    if (!this.destroyed.destroyed) this.linked.emit();
  }

  private fail(e: unknown, otherwise: string): void {
    const http = httpError(e);
    this.say(http ? this.errors.refusalFor(http) : otherwise);
  }

  /** In the window, or in a toast once it was closed. */
  private say(text: string): void {
    if (this.destroyed.destroyed) this.toast.show(text, 'danger');
    else this.error.set(text);
  }
}
