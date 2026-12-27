import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { AmsButton } from '@ui/button/button';
import { fundInText } from '@ui/fund-note/fund-note';

/** What the box reads of a short fund (`data/finance/fund-short.ts` is its wire shape). A figure is null when the caller may not see it. */
export interface FundOfferShort {
  readonly fundName: string;
  readonly has: number | null;
  readonly needed: number | null;
  readonly missing: number | null;
  readonly after: number | null;
  readonly canTakeRest: boolean;
  readonly canGoBelowZero: boolean;
  readonly reason: 'NoAccess' | 'GeneralShort' | 'IsGeneral' | 'NotPayment' | null;
  readonly generalName: string;
  readonly generalHas: number | null;
  readonly generalAfter: number | null;
  readonly generalBelowZero: boolean;
}

/** What was accepted, for the figure that was on the screen. */
export interface FundOfferAnswer {
  readonly missing: number;
  readonly fromGeneral: boolean;
  readonly generalBelowZero: boolean;
}

/**
 * association_docs#157: a posting its fund cannot pay for, answered in the same window. What the fund has and lacks; then the rest from
 * the general fund (`accepted`), or a second press that lets the fund go below zero, or why neither is offered and who can finish it.
 * «ليس الآن» (`declined`) leaves everything as it was. It takes the focus each time it asks something new. Data-free: the window posts,
 * reads the refusal, and passes the money formatter in.
 */
@Component({
  selector: 'ams-fund-offer',
  imports: [AmsButton],
  template: `
    <section #box class="ams-fund-offer" role="alert" tabindex="-1" data-testid="fund-offer" [attr.data-step]="confirming() ? 'below-zero' : 'offer'">
      <div class="ams-fund-offer__head" [class.ams-fund-offer__head--below]="confirming()">
        <strong>{{ title() }}</strong>
        <span>{{ confirming() ? 'يظهر الصندوق في الصفحة الأولى تحت الصفر، ويُسجَّل اسمك على المستند.' : nothingDone() }}</span>
      </div>
      @if (figures(); as rows) {
        <dl class="ams-fund-offer__figures" data-testid="fund-offer-figures">
          @for (r of rows; track r.label) {
            <div>
              <dt>{{ r.label }}</dt>
              <dd dir="ltr" [class.ams-fund-offer__missing]="$last">{{ r.value }}</dd>
            </div>
          }
        </dl>
      }
      @if (!confirming()) {
        @if (short().canTakeRest) {
          <div class="ams-fund-offer__rest" data-testid="fund-offer-rest">
            <strong>{{ restTitle() }}</strong>
            <span>{{ restText() }}</span>
            @if (short().generalBelowZero) {
              <span class="ams-fund-offer__missing" data-testid="fund-offer-general-below">سينزل {{ general() }} نفسه تحت الصفر.</span>
            }
          </div>
        } @else if (why(); as text) {
          <p class="ams-fund-offer__why" data-testid="fund-offer-why">{{ text }}</p>
        }
      }
      <div class="ams-fund-offer__acts">
        @if (confirming()) {
          <ams-button variant="danger" [disabled]="busy()" data-testid="fund-offer-below" (click)="answer(false)">{{ action() }} تحت الصفر</ams-button>
        } @else {
          @if (short().canTakeRest) {
            <ams-button variant="primary" [disabled]="busy()" data-testid="fund-offer-take" (click)="answer(true)">أخذ الباقي و{{ action() }}</ams-button>
          }
          @if (short().canGoBelowZero) {
            <ams-button variant="secondary" [disabled]="busy()" data-testid="fund-offer-ask-below" (click)="asked.set(true)">{{ action() }} تحت الصفر…</ams-button>
          }
        }
        <ams-button variant="secondary" [disabled]="busy()" data-testid="fund-offer-decline" (click)="decline()">{{ asked() ? 'رجوع' : 'ليس الآن' }}</ams-button>
      </div>
    </section>
  `,
  styles: `
    :host {
      display: block;
    }
    .ams-fund-offer {
      display: grid;
      gap: var(--s3);
      padding: var(--s4);
      border: 1px solid var(--warning);
      border-radius: var(--r-card);
      background: var(--surface);
    }
    .ams-fund-offer__head,
    .ams-fund-offer__rest {
      display: grid;
      gap: var(--s1);
      padding: var(--s3) var(--s4);
      border-radius: var(--r-input);
      background: var(--warning-bg);
      line-height: 1.7;
    }
    .ams-fund-offer__head--below {
      background: var(--danger-bg);
    }
    .ams-fund-offer__rest {
      background: var(--band-bg);
      border: 1px solid var(--accent-bd);
    }
    .ams-fund-offer strong {
      color: var(--heading);
      font-size: var(--fs-body);
    }
    .ams-fund-offer__figures {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s3) var(--s5);
      margin: 0;
    }
    .ams-fund-offer__figures dt {
      color: var(--text-2);
      font-size: var(--fs-sm);
    }
    .ams-fund-offer__figures dd {
      margin: 0;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
    }
    .ams-fund-offer__missing {
      color: var(--danger);
    }
    .ams-fund-offer__why {
      margin: 0;
      color: var(--text-2);
    }
    .ams-fund-offer__acts {
      display: flex;
      flex-wrap: wrap;
      gap: var(--s2);
    }
  `,
})
export class AmsFundOffer {
  private readonly injector = inject(Injector);
  readonly short = input.required<FundOfferShort>();
  readonly money = input.required<(value: number) => string>();
  readonly busy = input(false);
  /** The press it answers, as its button names it. */
  readonly action = input('ترحيل');
  /** What did not happen. */
  readonly nothingDone = input('لم يُرحَّل المستند، ولم يتحرك مال.');
  readonly accepted = output<FundOfferAnswer>();
  readonly declined = output<void>();

  private readonly box = viewChild.required<ElementRef<HTMLElement>>('box');
  /** «تحت الصفر…» was pressed; it is asked once more. */
  protected readonly asked = signal(false);
  /** Going below zero is the only thing to ask about: a reversal, or the general fund's own payment. */
  private readonly onlyBelow = computed(() => {
    const s = this.short();
    return s.canGoBelowZero && !s.canTakeRest && (s.reason === 'NotPayment' || s.reason === 'IsGeneral');
  });
  protected readonly confirming = computed(() => this.asked() || this.onlyBelow());
  private readonly fund = computed(() => fundInText(this.short().fundName));
  protected readonly general = computed(() => fundInText(this.short().generalName));

  protected readonly title = computed(() => {
    const after = this.short().after;
    if (!this.confirming()) return `لا يكفي رصيد ${this.fund()}`;
    return after === null ? `سينزل ${this.fund()} تحت الصفر` : `سينزل ${this.fund()} إلى ${this.figure(after)}`;
  });
  protected readonly figures = computed(() => {
    const { has, needed, missing } = this.short();
    if (has === null || needed === null || missing === null) return null;
    const figure = this.money();
    return [
      { label: 'المتاح في الصندوق', value: figure(has) },
      { label: 'المطلوب', value: figure(needed) },
      { label: 'الناقص', value: figure(missing) },
    ];
  });
  protected readonly restTitle = computed(() => `أخذ ${this.figure(this.short().missing)} من ${this.general()}؟`);
  protected readonly restText = computed(() => {
    const { generalHas, generalAfter } = this.short();
    return `فيه ${this.figure(generalHas)}، ويبقى فيه ${this.figure(generalAfter)} بعدها. يُسجَّل تحويل بين الصندوقين مع المستند نفسه.`;
  });
  protected readonly why = computed<string | null>(() => {
    const s = this.short();
    switch (s.reason) {
      case 'NoAccess':
        return `يمكن أخذ الباقي من ${this.general()}، لكن صلاحيتك لا تشمله. يكمله من يستخدم الصندوقين ويرى رصيديهما.`;
      case 'GeneralShort':
        return `في ${this.general()} ${this.figure(s.generalHas)} فقط، فلا يكفي للباقي.`;
      case 'IsGeneral':
        return `لا يؤخذ الباقي لـ${this.general()} من صندوق آخر.`;
      case 'NotPayment':
        return s.has === null ? 'لا يخرج منه أكثر من رصيده. يكمله من يرى رصيد الصندوق.' : `فيه ${this.figure(s.has)} فقط، ولا يخرج منه أكثر من رصيده.`;
      default:
        return null;
    }
  });

  constructor() {
    effect(() => {
      this.short();
      untracked(() => this.asked.set(false));
    });
    effect(() => {
      this.short();
      this.asked();
      afterNextRender(() => this.box().nativeElement.focus(), { injector: this.injector });
    });
  }

  /** An amount inside a sentence, without the full stop that ends «ج.م.». */
  private figure(value: number | null): string {
    return value === null ? '—' : `\u2068${this.money()(value).replace(/\.$/, '')}\u2069`;
  }

  protected answer(fromGeneral: boolean): void {
    const { missing, generalBelowZero } = this.short();
    if (this.busy() || missing === null) return;
    this.accepted.emit({ missing, fromGeneral, generalBelowZero: fromGeneral && generalBelowZero });
  }

  protected decline(): void {
    if (this.asked()) this.asked.set(false);
    else this.declined.emit();
  }
}
