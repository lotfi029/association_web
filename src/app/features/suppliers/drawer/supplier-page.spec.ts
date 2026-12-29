import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MANAGER, screen, suppliersWorld, type SuppliersWorld, words } from '../supplier.fixture';
import { SupplierPage } from './supplier-page';

/** `/suppliers/<id>`: the window's content on a page of its own; only the wire is faked. */
describe("a supplier's page", () => {
  let world: SuppliersWorld;
  let harness: RouterTestingHarness;
  const root = (): HTMLElement => harness.routeNativeElement!;
  const buttons = (): string[] => [...root().querySelectorAll('button')].map(words);

  beforeEach(() => {
    screen();
    world = suppliersWorld();
  });
  afterEach(() => {
    screen();
    TestBed.resetTestingModule();
  });
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 6; i++) {
      harness.detectChanges();
      await new Promise((r) => setTimeout(r));
    }
    harness.detectChanges();
  };
  async function open(path: string, held: readonly string[] = MANAGER): Promise<void> {
    TestBed.configureTestingModule({ providers: [provideRouter([{ path: 'suppliers/:id', component: SupplierPage }]), ...world.providers(held)] });
    harness = await RouterTestingHarness.create(path);
    await settle();
  }
  const press = async (text: string): Promise<void> => {
    [...root().querySelectorAll('button')].find((b) => words(b) === text)!.click();
    await settle();
  };

  it('has the same tabs, kept in the address, and the button that stops undoes there too', async () => {
    await open('/suppliers/valley?section=items');
    expect(words(root().querySelector('h1'))).toBe('شركة الوادي للأغذية');
    expect(root().querySelector('[data-testid="supplier-items"]')).not.toBeNull();
    await press('أوامر الشراء');
    expect(TestBed.inject(Router).url).toBe('/suppliers/valley?section=orders');
    await press('إيقاف');
    expect(buttons()).toContain('إعادة التشغيل');
    await press('إعادة التشغيل');
    expect(world.sent()).toEqual(['PUT /api/suppliers/valley/active {"isActive":false}', 'PUT /api/suppliers/valley/active {"isActive":true}']);
  });

  it('a donor keeps «الكفالات» on this page, and an unknown id says so', async () => {
    await open('/suppliers/donor', [...MANAGER, 'Beneficiaries.Sponsorships.View']);
    expect([...root().querySelectorAll('[role="tab"]')].map(words)).toContain('الكفالات');
    TestBed.resetTestingModule();
    await open('/suppliers/nobody');
    expect(words(root().querySelector('[data-testid="supplier-missing"]'))).toBe('المورد غير موجود.');
  });
});
