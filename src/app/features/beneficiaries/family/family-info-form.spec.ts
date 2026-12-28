import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { FamilyInfoForm } from './family-info-form';
import { emptyFamilyInfo } from './family-info-model';

describe('FamilyInfoForm: a picker that could not be read', () => {
  it('is said to have failed, and «إعادة المحاولة» reads that one again', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const fixture = TestBed.createComponent(FamilyInfoForm);
    fixture.componentRef.setInput('draft', emptyFamilyInfo());
    fixture.componentRef.setInput('part', 'more');
    const http = TestBed.inject(HttpTestingController);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async (): Promise<void> => {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    };
    await settle();
    expect(el.textContent).toContain('جارٍ التحميل');

    for (const r of http.match(() => true)) {
      if (r.request.url.endsWith('/priorities')) r.flush({ detail: 'تعطّل الخادم' }, { status: 500, statusText: 'Server Error' });
      else r.flush([]);
    }
    await settle();
    expect(el.textContent).not.toContain('جارٍ التحميل');
    const retry = el.querySelector<HTMLButtonElement>('[role="alert"] [data-testid="load-retry"] button');
    expect(retry).not.toBeNull();

    retry!.click();
    await settle();
    const again = http.match(() => true);
    expect(again.map((r) => r.request.url)).toEqual(['/api/families/lookups/priorities']);
    again[0].flush([]);
    await settle();
    expect(el.querySelector('[data-testid="family-info-form"]')).not.toBeNull();
  });
});
