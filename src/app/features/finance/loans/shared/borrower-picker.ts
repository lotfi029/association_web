import { Component, DestroyRef, ElementRef, inject, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import type { BorrowerItem } from '@data/finance/models/loan-setup.model';
import { AmsField } from '@ui/field/field';
import { AmsOpener } from '@ui/opener/opener';
import { latestSearch } from '@util/latest-search';
import { isNationalId } from '@util/national-id';

/** The API searches from two characters. */
const SHORTEST = 2;

/**
 * The one search for a borrower, of the collection window and the new loan's: `GET /borrowers?search=` (300 ms after the
 * last key) by national ID, name or phone, with the village beside each name. A whole national ID that matches is picked by
 * itself. `missed` names what was searched for when nobody has it: a new loan goes on with a new borrower.
 */
@Component({
  selector: 'app-borrower-picker',
  imports: [AmsField, AmsOpener],
  template: `
    <ams-field label="الرقم القومي أو الاسم أو التليفون" hint="ابدأ الكتابة واختر من القائمة — تظهر القرية بجانب الاسم لتجنب تشابه الأسماء" [value]="query()" (valueChange)="onQuery($event)" />
    @if (search.found().length) {
      <ul class="picker">
        @for (b of search.found(); track b.id) {
          <!-- eslint-disable-next-line @angular-eslint/template/click-events-have-key-events -- the whole row is pressed; the keyboard presses the button in it, whose press is the row's own -->
          <li class="picker__item" tabindex="-1" (click)="press(b)">
            <ams-opener>{{ b.fullName }} — {{ b.villageNameAr }} · <span dir="ltr">{{ b.nationalId }}</span></ams-opener>
          </li>
        }
      </ul>
    } @else if (search.failure(); as why) {
      <p class="inline-error" role="alert">{{ why }}</p>
    }
  `,
  styleUrls: ['../../shared/finance.scss', './loans.scss'],
})
export class BorrowerPicker {
  private readonly borrowers = inject(BorrowersApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly picked = output<BorrowerItem>();
  readonly missed = output<string>();
  /** Something else is being typed: what `missed` said no longer holds. */
  readonly typing = output<string>();

  protected readonly query = signal('');
  protected readonly search = latestSearch((text) => firstValueFrom(this.borrowers.search({ search: text, page: 0, pageSize: 10 })));
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  protected onQuery(value: string | null): void {
    const text = value ?? '';
    this.query.set(text);
    this.typing.emit(text.trim());
    this.stop();
    if (text.trim().length < SHORTEST) return;
    this.timer = setTimeout(() => void this.find(text.trim()), 300);
  }

  private async find(text: string): Promise<void> {
    await this.search.search(text);
    if (this.query().trim() !== text || this.search.searching() || this.search.failure()) return;
    const found = this.search.found();
    const exact = isNationalId(text) ? found.find((b) => b.nationalId === text) : undefined;
    if (exact) this.pick(exact);
    else if (found.length === 0) this.missed.emit(text);
  }

  /** Not while the window that holds the search is saving: its fieldset turns the button off, and the row with it. */
  protected press(b: BorrowerItem): void {
    if (!this.host.closest('fieldset:disabled')) this.pick(b);
  }

  private pick(b: BorrowerItem): void {
    this.stop();
    this.picked.emit(b);
  }

  /** Forgets the wait and the list: an answer still on its way says nothing. */
  private stop(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.search.clear();
  }
}
