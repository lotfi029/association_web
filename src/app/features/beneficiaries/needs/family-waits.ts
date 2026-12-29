import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import type { NeedDto } from '@data/beneficiaries/models/need.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsOpener } from '@ui/opener/opener';
import { daysAgo } from '@util/date';
import { familyWaits, lastReceived, needTitle, waitActionLabel, waitingNeeds } from '../family/family-now';
import { type NeedRowAction, rowAction } from './need-actions';
import { needState } from './need-rules';

/**
 * BRD (the family file, «الآن»): «ما تنتظره الأسرة» - each open need with where it stands and its one button («تسليم»,
 * «صرف», «شراء», gated like its route), after what the family waits for besides a need - and «آخر ما وصلها», the needs
 * that reached it. It only shows; `family-needs-tab` reads the needs, runs the press and owns the windows.
 */
@Component({
  selector: 'app-family-waits',
  imports: [RouterLink, AmsButton, AmsCard, AmsDate, AmsOpener],
  template: `
    <ams-card heading="ما تنتظره الأسرة" data-testid="family-waits">
      <ul class="waits">
        @for (w of others(); track w.text) {
          <li class="wait" data-testid="family-wait">
            <div class="wait__text">
              <strong>{{ w.text }}</strong>
              @if (w.detail) {
                <span>{{ w.detail }}</span>
              }
            </div>
          </li>
        }
        @for (r of rows(); track r.need.id) {
          <li class="wait" [class.is-ready]="r.need.turn === 'Now'" [attr.data-testid]="'family-wait-' + r.need.number">
            <div class="wait__text">
              <ams-opener look="name" [hover]="r.title" (click)="opened.emit(r.need)">{{ r.title }}</ams-opener>
              <span>{{ r.detail }}</span>
              @if (refusals()[r.need.id]; as why) {
                <span class="wait__refused" role="alert">{{ why }}</span>
              }
            </div>
            @if (r.label) {
              <ams-button [variant]="r.action === 'execute' ? 'primary' : 'secondary'" size="sm" [disabled]="busy()" (click)="act(r.need, r.action)" [attr.data-testid]="'family-wait-act-' + r.need.number">{{ r.label }}</ams-button>
            }
          </li>
        }
        @if (!others().length && !rows().length) {
          <li class="wait wait--none" data-testid="family-wait-none">لا تنتظر الأسرة شيئًا الآن.</li>
        }
      </ul>
    </ams-card>

    <ams-card heading="آخر ما وصلها" data-testid="family-received">
      <a amsCardActions class="more" [routerLink]="['/beneficiaries', family().id, 'aid']" data-testid="family-all-aid">كل المساعدات</a>
      @if (received().length) {
          <table class="received">
            <thead>
              <tr>
                <th scope="col">المساعدة</th>
                <th scope="col">التاريخ</th>
                <th scope="col">القيمة</th>
              </tr>
            </thead>
            <tbody>
              @for (n of received(); track n.id) {
                <tr>
                  <th scope="row">
                    <ams-opener look="name" [hover]="title(n)" (click)="opened.emit(n)">{{ title(n) }}</ams-opener>
                  </th>
                  <td><ams-date [value]="n.statusDate" /></td>
                  <td [title]="value(n)">{{ value(n) }}</td>
                </tr>
              }
            </tbody>
          </table>
      } @else {
        <p class="none">
          لم يكتمل لها احتياج بعد.
          @if (family().lastAidOn; as on) {
            آخر مساعدة وصلتها {{ ago(on) }}.
          }
        </p>
      }
    </ams-card>
  `,
  styleUrl: './family-waits.scss',
})
export class FamilyWaits {
  private readonly permissions = inject(PermissionService);

  readonly family = input.required<BeneficiarySummary>();
  readonly needs = input.required<readonly NeedDto[]>();
  readonly busy = input(false);
  readonly canUpdate = input(false);
  /** A press may run at all (a merged family is read only). */
  readonly canPress = input(false);
  /** Why the last press left a need as it was, by need id. */
  readonly refusals = input<Readonly<Record<string, string>>>({});

  readonly opened = output<NeedDto>();
  readonly completeRequested = output<NeedDto>();
  readonly pressRequested = output<{ need: NeedDto; mode: 'execute' | 'buy' }>();

  protected readonly title = needTitle;
  protected readonly ago = daysAgo;

  /** What the family waits for besides a need: its status, an unfinished research, its place on the waiting list. */
  protected readonly others = computed(() => familyWaits(this.family()).filter((w) => !w.needId));
  protected readonly rows = computed(() =>
    waitingNeeds(this.needs()).map((need) => {
      const found = rowAction(need, (p) => this.permissions.has(p), this.canUpdate());
      const action: NeedRowAction = !this.canPress() && (found === 'execute' || found === 'buy') ? 'view' : found;
      return { need, action, label: waitActionLabel(action, need.kind), title: needTitle(need), detail: `${this.value(need)}، ${needState(need).label}` };
    }),
  );
  protected readonly received = computed(() => lastReceived(this.needs()));

  protected value(n: NeedDto): string {
    return n.kind === 'Finance' ? money(n.amount) : qty(n.quantity, n.unitNameAr);
  }

  protected act(need: NeedDto, action: NeedRowAction): void {
    if (action === 'execute' || action === 'buy') this.pressRequested.emit({ need, mode: action });
    else if (action === 'complete') this.completeRequested.emit(need);
  }
}
