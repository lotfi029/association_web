import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { lineProviders, newWorld, writes, type LineWorld } from './line.fixture';
import { ProductionLinePage } from './production-line-page';

@Component({ template: '' })
class Blank {}

/** The window's own body is proven in `line-window.spec.ts`; here only what the page adds. */
describe('ProductionLinePage', () => {
  let harness: RouterTestingHarness;
  let w: LineWorld;

  beforeEach(() => {
    window.matchMedia ??= ((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
  });
  afterEach(() => TestBed.resetTestingModule());

  const settle = async () => {
    for (let i = 0; i < 4; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(url: string, world: Partial<LineWorld> = {}): Promise<void> {
    w = newWorld(world);
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'kitchen/lines/:id', component: ProductionLinePage }, { path: '**', component: Blank }]), ...lineProviders(w)] });
    harness = await RouterTestingHarness.create(url);
    await settle();
  }
  const q = (selector: string) => harness.routeNativeElement!.parentElement!.querySelector<HTMLElement>(selector);
  const click = async (selector: string) => {
    const node = q(selector)!;
    (node.querySelector('button') ?? node).click();
    await settle();
  };
  const url = () => TestBed.inject(Router).url;
  const pane = () => q('[role="tabpanel"]:not([hidden])')!.id;

  it('has the window\'s four tabs under the page\'s top, and no window', async () => {
    await open('/kitchen/lines/l1');
    expect(q('[data-testid="record-name"]')!.textContent).toBe('غداء الجمعة');
    expect(q('[data-testid="record-back"]')!.getAttribute('href')).toBe('/kitchen/production?tab=lines');
    expect([...q('[role="tablist"]')!.querySelectorAll('[data-inner-tab-id]')].map((t) => t.getAttribute('data-inner-tab-id'))).toEqual(['now', 'materials', 'cost', 'log']);
    expect(q('[role="dialog"]')).toBeNull();
  });

  it('keeps the open tab in the address, and opens on it', async () => {
    await open('/kitchen/lines/l1?at=materials');
    expect(pane()).toBe('tabpanel-line-materials');
    await click('[data-inner-tab-id="log"]');
    expect([url(), pane()]).toEqual(['/kitchen/lines/l1?at=log', 'tabpanel-line-log']);
    await click('[data-inner-tab-id="now"]');
    expect(url()).toBe('/kitchen/lines/l1');
  });

  it('opens the run its address names', async () => {
    await open('/kitchen/lines/l1?at=log&run=r1', { status: 'Produced', runCount: 1 });
    expect(q('[data-testid="line-run"]')!.textContent).toContain('KRN_0001');
  });

  it('has the main button where a phone keeps it at the bottom, and it works', async () => {
    await open('/kitchen/lines/l1');
    await click('.ams-top__main [data-testid="line-main"]');
    expect(writes(w).map((c) => c.url)).toEqual(['/api/kitchen/production-lines/l1/start']);
  });

  it('editing from another tab moves to «الآن» and stays open', async () => {
    await open('/kitchen/lines/l1?at=log&run=r1', { status: 'Produced', runCount: 1 });
    await click('[data-action-id="edit"]');
    expect(pane()).toBe('tabpanel-line-now');
    expect(q('[data-testid="line-data-save"]')).not.toBeNull();
  });
});
