import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import type { NeedDto, NeedUndoNeed, NeedUndoResult } from '@data/beneficiaries/models/need.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsLoading } from '@ui/load-state/load-state';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { ToastBus } from '@util/toast-bus';
import { docTypeAr } from './need-actions';

/**
 * «عكس» from a need (association_docs #16): asks for the reason after naming every document and every need reversed with it.
 * The server reverses all of them or none. A Draft reversal left from before is finished, not made again; for a caller who
 * can't post, the new one stays a Draft and the dialog says so.
 */
@Component({
  selector: 'app-need-undo',
  imports: [AmsLoading, AmsDialog, AmsField, AmsFundOffer],
  template: `
    <ams-dialog
      [open]="need() !== null"
      (closed)="close()"
      [title]="waiting() ? 'إكمال العكس' : 'عكس الاحتياج'"
      [saveLabel]="waiting() ? 'إكمال العكس' : 'عكس'"
      [danger]="true"
      [showSave]="canSave()"
      [busy]="busy()"
      size="md"
      testId="need-undo"
      (saved)="save()"
    >
      @if (plan(); as p) {
        <div class="undo">
          <p data-testid="undo-documents">
            {{ p.documents.length > 1 ? 'تُعكس المستندات معًا:' : 'يُعكس:' }}
            @for (d of p.documents; track d.id) {
              {{ docName(d.docType) }} <bdi dir="ltr">{{ d.number }}</bdi>{{ $last ? '' : '، ' }}
            }
          </p>
          <p>{{ isMoney() ? 'يعود المبلغ إلى الحساب' : 'تعود الأصناف إلى المخزن' }}، ويصبح {{ p.needs.length > 1 ? 'كل احتياج مما يلي معكوسًا' : 'الاحتياج معكوسًا' }}:</p>
          <ul class="undo-needs" data-testid="undo-needs">
            @for (n of p.needs; track $index) {
              <li>
                @if (n.hidden) {
                  احتياج محجوب
                } @else {
                  <bdi dir="ltr">{{ n.number }}</bdi> · {{ asks(n) }}
                }
              </li>
            }
          </ul>
          @if (waiting(); as number) {
            <p class="note note--warning" data-testid="undo-waiting">
              مستند العكس <bdi dir="ltr">{{ number }}</bdi> موجود وينتظر الترحيل. {{ p.finishes ? 'سيُرحَّل الآن.' : 'يُرحِّله من يملك صلاحية ترحيل الحركات المالية.' }}
            </p>
          } @else {
            <ams-field label="سبب العكس" kind="textarea" [disabled]="busy()" [value]="reason()" (valueChange)="setReason($event)" data-testid="undo-reason" />
            @if (!p.finishes) {
              <p class="note note--warning" data-testid="undo-draft">سيبقى مستند العكس مسودة حتى يُرحِّله من يملك صلاحية ترحيل الحركات المالية.</p>
            }
          }
        </div>
      } @else if (!error()) {
        <ams-loading [compact]="true" />
      }
      @if (ask.short(); as short) {
        <ams-fund-offer [short]="short" [money]="money" [busy]="busy()" action="عكس" nothingDone="لم يُعكس شيء، ولم يتحرك مال." (accepted)="ask.accept($event)" (declined)="ask.clear()" />
      }
      @if (error(); as e) {
        <p class="inline-error" role="alert" data-testid="undo-error">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .undo {
      display: grid;
      gap: var(--s3);
    }
    .undo p,
    .undo-needs {
      margin: 0;
    }
    .undo-needs {
      padding-inline-start: var(--s5);
    }
  `,
  host: { style: 'display: contents' },
})
export class NeedUndo {
  private readonly api = inject(NeedsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  /** The needs were (or will be) reversed: the host reads its need again. */
  readonly done = output<void>();

  protected readonly need = signal<NeedDto | null>(null);
  protected readonly plan = signal<NeedUndoResult | null>(null);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** association_docs#157: the money went on and the fund lacks it now. */
  protected readonly ask = new FundAsk();
  protected readonly money = money;
  protected readonly isMoney = computed(() => this.need()?.kind === 'Finance');
  protected readonly waiting = computed(() => this.plan()?.waitingNumber ?? null);
  protected readonly canSave = computed(() => {
    const p = this.plan();
    return p !== null && this.ask.short() === null && (p.finishes || !p.waitingNumber);
  });

  async open(need: NeedDto): Promise<void> {
    this.need.set(need);
    this.plan.set(null);
    this.reason.set('');
    this.error.set(null);
    this.ask.clear();
    try {
      const plan = await firstValueFrom(this.api.undoPreview(need.kind, need.id));
      if (this.need()?.id === need.id) this.plan.set(plan);
    } catch (e: unknown) {
      this.error.set(this.message(e));
    }
  }

  protected close(): void {
    if (!this.busy()) this.need.set(null);
  }

  protected setReason(v: string | number | null): void {
    this.reason.set(String(v ?? ''));
  }

  protected async save(consent: FundConsent | null = null): Promise<void> {
    const n = this.need();
    if (!n || !this.plan() || this.busy()) return;
    const reason = this.waiting() ? `إكمال ${this.waiting()}` : this.reason().trim();
    if (!reason) {
      this.error.set('اكتب سبب العكس.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    this.ask.clear();
    try {
      const r = await firstValueFrom(this.api.undo(n.kind, n.id, reason, consent));
      const numbers = r.needs.map((x) => x.number ?? 'احتياج محجوب').join('، ');
      if (r.finishes) this.toast.show(`تم العكس: ${numbers}.`, 'success');
      else this.toast.show(`أُنشئ مستند العكس ${r.waitingNumber} مسودة، وينتظر الترحيل.`, 'info');
      this.need.set(null);
      this.done.emit();
    } catch (e: unknown) {
      if (!this.ask.met(e, (answer) => this.save(answer))) this.error.set(this.message(e));
    } finally {
      this.busy.set(false);
    }
  }

  protected docName(t: string): string {
    return docTypeAr(t);
  }
  protected asks(n: NeedUndoNeed): string {
    if (this.isMoney()) return money(n.amount);
    const item = n.itemId ? this.reference.items().get(n.itemId) : undefined;
    return `${item?.nameAr ?? 'صنف'} · ${qty(n.quantity, item?.unitNameAr)}`;
  }
  private message(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errorDisplay.messageFor(e) : 'حدث خطأ.';
  }
}
