import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ApplicationRef, Injector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { safeHttpResource } from './safe-resource';

describe('safeHttpResource (RVF H8)', () => {
  it('reads undefined in the error state instead of throwing, and the value once loaded', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const http = TestBed.inject(HttpTestingController);
    TestBed.inject(HttpClient);
    const injector = TestBed.inject(Injector);
    const failing = runInInjectionContext(injector, () => safeHttpResource<{ n: number }>(() => '/api/fail'));
    const working = runInInjectionContext(injector, () => safeHttpResource<{ n: number }>(() => '/api/ok'));
    TestBed.inject(ApplicationRef).tick();
    http.expectOne('/api/fail').flush('boom', { status: 500, statusText: 'Server Error' });
    http.expectOne('/api/ok').flush({ n: 1 });
    await TestBed.inject(ApplicationRef).whenStable();
    expect(failing.error()).toBeTruthy();
    expect(() => failing.value()).not.toThrow();
    expect(failing.value()).toBeUndefined();
    expect(working.value()).toEqual({ n: 1 });
    expect(working.hasValue()).toBe(true);
  });
});
