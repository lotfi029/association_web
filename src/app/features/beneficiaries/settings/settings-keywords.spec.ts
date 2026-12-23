import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { settingsKeywords } from './settings-keywords';

describe('settingsKeywords', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('reads only the sections it is given; a list that fails is left out of the search, the others stay', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    let words: Readonly<Record<string, readonly string[]>> | null = null;
    TestBed.runInInjectionContext(() => settingsKeywords(['edu', 'tree', 'periods', 'unknown'])).subscribe((k) => (words = k));

    const calls = http.match(() => true);
    expect(calls.length).toBe(3);
    const by = (part: string) => calls.find((c) => c.request.url.includes(part))!;
    by('need-categories/tree').flush([{ nameAr: 'علاج', children: [{ nameAr: 'أدوية', children: [] }] }]);
    by('duration-types').flush([{ nameAr: 'شهر' }, { nameAr: 'سنة' }]);
    calls.find((c) => !c.request.url.includes('tree') && !c.request.url.includes('duration-types'))!.flush('no', { status: 500, statusText: 'Server Error' });

    expect(words).toEqual({ edu: [], tree: ['علاج', 'أدوية'], periods: ['شهر', 'سنة'] });
    http.verify();
  });

  it('asks for nothing when the caller may open no section', () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    let words: unknown = null;
    TestBed.runInInjectionContext(() => settingsKeywords([])).subscribe((k) => (words = k));
    expect(words).toEqual({});
    TestBed.inject(HttpTestingController).verify();
  });
});
