import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorDisplayService } from './error-display.service';

/** DR-W: the API's shared `Domain.*` codes (every domain returns Result - a broken argument that slipped past a validator
 * is a 400 with an Arabic `detail` and no `errors` member) are shown through the server's text, like any module code. */
describe('ErrorDisplayService - Domain.* codes (DR-W)', () => {
  const domain400 = (title: string, detail: string) =>
    new HttpErrorResponse({ status: 400, error: { title, status: 400, detail } });

  afterEach(() => vi.restoreAllMocks());

  it('shows the server detail for each of the six Domain.* codes, with no console warning', () => {
    const display = TestBed.inject(ErrorDisplayService);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const codes: Record<string, string> = {
      'Domain.NameRequired': 'الاسم مطلوب.',
      'Domain.IdRequired': 'معرّف مطلوب غير موجود.',
      'Domain.NumberRequired': 'الرقم مطلوب.',
      'Domain.ValueRequired': 'قيمة مطلوبة غير موجودة.',
      'Domain.ValueOutOfRange': 'قيمة خارج المدى المسموح.',
      'Domain.ValueInvalid': 'قيمة غير صالحة هنا.',
    };
    for (const [code, text] of Object.entries(codes)) {
      expect(display.messageFor(domain400(code, text))).toBe(text);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('a Domain.* 400 has no field error, so a form falls back to messageFor', () => {
    const display = TestBed.inject(ErrorDisplayService);
    expect(display.fieldError(domain400('Domain.ValueInvalid', 'قيمة غير صالحة هنا.'), 'NameAr')).toBeNull();
  });

  it('a refused card says every sentence the server gave for its fields, else what messageFor says', () => {
    const display = TestBed.inject(ErrorDisplayService);
    const errors = { NameAr: ['اسم الجمعية مطلوب.'], RegistrationYear: ['سنة الإشهار من أربعة أرقام.'] };
    const refused = new HttpErrorResponse({ status: 400, error: { title: 'Validation.General', status: 400, detail: 'x', errors } });
    expect(display.refusalFor(refused)).toBe('اسم الجمعية مطلوب. سنة الإشهار من أربعة أرقام.');
    expect(display.refusalFor(domain400('Other.Code', 'غيّرها شخص آخر.'))).toBe('غيّرها شخص آخر.');
    expect(display.refusalFor(new HttpErrorResponse({ status: 0 }))).toBe(display.messageFor(new HttpErrorResponse({ status: 0 })));
  });

  it('a failure with no ProblemDetails body reads as the generic unexpected-error text', () => {
    const display = TestBed.inject(ErrorDisplayService);
    expect(display.messageFor(new HttpErrorResponse({ status: 500, error: 'boom' }))).toBe('حدث خطأ غير متوقع. حاول مرة أخرى.');
  });
});
