import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openOnNewParam } from './new-param';

const allowed = signal(false);
const ready = signal(false);
const done: string[] = [];

@Component({ template: '' })
class ListPage {
  constructor() {
    openOnNewParam(allowed, ready, () => done.push('open'), ['kind'], () => done.push('refused'));
  }
}
@Component({ selector: 'app-other', template: '' })
class OtherPage {}

describe('openOnNewParam', () => {
  const url = (): string => TestBed.inject(Router).url;
  /** Lets `ms` pass, with the effects and the navigation it starts. */
  const pass = async (ms = 0): Promise<void> => {
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(ms);
    TestBed.tick();
    await vi.advanceTimersByTimeAsync(0);
  };

  beforeEach(() => {
    vi.useFakeTimers();
    allowed.set(false);
    ready.set(false);
    done.length = 0;
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'list', component: ListPage }, { path: 'other', component: OtherPage }])] });
  });
  afterEach(() => vi.useRealTimers());

  it('opens once the form is ready, and drops the parameter with its presets', async () => {
    allowed.set(true);
    await RouterTestingHarness.create('/list?new=1&kind=x&page=2');
    await pass();
    expect(done).toEqual([]);
    ready.set(true);
    await pass();
    expect(done).toEqual(['open']);
    expect(url()).toBe('/list?page=2');
    await pass(10_000);
    expect(done).toEqual(['open']);
  });

  it('opens at the time limit when it is already allowed', async () => {
    allowed.set(true);
    await RouterTestingHarness.create('/list?new=1');
    await pass(2900);
    expect(done).toEqual([]);
    await pass(200);
    expect(done).toEqual(['open']);
    expect(url()).toBe('/list');
  });

  it('keeps waiting past the time limit while it is not allowed yet', async () => {
    await RouterTestingHarness.create('/list?new=1');
    await pass(8000);
    expect(done).toEqual([]);
    expect(url()).toBe('/list?new=1');
    allowed.set(true);
    ready.set(true);
    await pass();
    expect(done).toEqual(['open']);
    expect(url()).toBe('/list');
  });

  it('says so when all is in and it is still not allowed', async () => {
    await RouterTestingHarness.create('/list?new=1');
    ready.set(true);
    await pass();
    expect(done).toEqual(['refused']);
    expect(url()).toBe('/list');
  });

  it('does nothing after the page is left', async () => {
    const harness = await RouterTestingHarness.create('/list?new=1');
    await pass(4000);
    await harness.navigateByUrl('/other');
    allowed.set(true);
    ready.set(true);
    await pass(4000);
    expect(done).toEqual([]);
    expect(url()).toBe('/other');
  });
});
