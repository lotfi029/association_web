import { Component, computed, inject, input, output } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TERMS } from '@core/terms/terms';
import type { BeneficiarySummary } from '@data/beneficiaries/models/beneficiary.model';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { countAr, daysAgo } from '@util/date';
import { safeHttpResource } from '@util/safe-resource';
import { familyStatusLabel } from '../family/family-status';
import { familyPlace, familyWaits } from '../family/family-now';

/** BRD: a family beside its list (`?open=`) - what it waits for, then who to call. The full-page icon opens its file. */
@Component({
  selector: 'app-family-quick-view',
  imports: [RouterLink, AmsContactLinks, AmsDrawer, AmsEmpty],
  template: `
    <ams-drawer sizeKey="family" [open]="!!familyId()" [title]="family()?.nameAr ?? T.household" [meta]="meta()" [pageLink]="pageLink()" (closed)="closed.emit()">
      <div class="quick" data-testid="family-quick-view">
        @if (family(); as f) {
          <section>
            <h3>ما تنتظره الآن</h3>
            @for (w of waits(); track $index) {
              <p class="wait" [class.is-mine]="w.mine" data-testid="family-wait">
                @if (w.needId) {
                  <a [routerLink]="['/beneficiaries/needs', w.needId]">{{ w.text }}</a>
                } @else {
                  <b>{{ w.text }}</b>
                }
                @if (w.detail) {
                  <span>{{ w.detail }}</span>
                }
              </p>
            } @empty {
              <p class="wait"><b>لا شيء</b></p>
            }
          </section>
          <dl class="deflist">
            <dt>{{ T.head }}</dt>
            <dd>{{ f.head?.fullNameAr ?? '—' }}</dd>
            <dt>الهاتف</dt>
            <dd><ams-contact-links [phone]="f.phone" [name]="f.nameAr" /></dd>
            <dt>الحالة</dt>
            <dd>{{ statusLabel(f.status) }}</dd>
            <dt>آخر مساعدة</dt>
            <dd>{{ f.lastAidOn ? ago(f.lastAidOn) : 'لا توجد بعد' }}</dd>
          </dl>
        } @else if (detail.error()) {
          <ams-empty message="تعذّر تحميل بيانات الأسرة." />
        } @else {
          <p class="loading">جارٍ التحميل…</p>
        }
      </div>
    </ams-drawer>
  `,
  styles: `
    .quick {
      display: grid;
      gap: var(--s5);
    }
    h3 {
      margin: 0 0 var(--s3);
      font-size: var(--fs-card);
      color: var(--heading);
    }
    .wait {
      display: flex;
      flex-direction: column;
      gap: var(--s1);
      margin: 0 0 var(--s2);
      padding: var(--s4);
      border-radius: var(--r-input);
      background: var(--muted);
      font-size: var(--fs-desc);

      a,
      b {
        font-size: var(--fs-card);
        font-weight: 700;
        color: var(--text);
      }
      &.is-mine {
        background: var(--warning-bg);
        span {
          color: var(--warning);
          font-weight: 700;
        }
      }
    }
    .deflist {
      display: grid;
      grid-template-columns: max-content minmax(0, 1fr);
      align-items: center;
      margin: 0;
      font-size: var(--fs-desc);

      dt,
      dd {
        min-height: 52px;
        display: flex;
        align-items: center;
        margin: 0;
        border-bottom: 1px solid var(--border);
      }
      dt {
        padding-inline-end: var(--s6);
        color: var(--text-3);
      }
      dd {
        font-weight: 700;
        overflow-wrap: anywhere;
      }
    }
    .loading {
      color: var(--text-3);
    }
  `,
})
export class FamilyQuickView {
  protected readonly T = TERMS;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly ago = daysAgo;
  private readonly router = inject(Router);

  readonly familyId = input.required<string | null>();
  /** The list's own row, shown at once while the family is read. */
  readonly row = input<BeneficiarySummary | null>(null);
  readonly closed = output<void>();

  protected readonly detail = safeHttpResource<BeneficiarySummary>(() => {
    const id = this.familyId();
    return id && !this.row() ? `/api/families/${id}` : undefined;
  });
  protected readonly family = computed(() => this.row() ?? (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly waits = computed(() => (this.family() ? familyWaits(this.family()!) : []));
  protected readonly meta = computed(() => {
    const f = this.family();
    return f ? `${countAr(f.membersCount, 'فرد واحد', 'فردان', 'أفراد', 'فردًا')}، ${familyPlace(f)}` : null;
  });
  /** The family's file, with this list (its filters and page, the window closed) to come back to. */
  protected readonly pageLink = computed(() => {
    const id = this.familyId();
    if (!id) return null;
    const back = this.router.parseUrl(this.router.url);
    delete back.queryParams['open'];
    return this.router.serializeUrl(this.router.createUrlTree(['/beneficiaries', id], { queryParams: { returnUrl: back.toString() } }));
  });
}
