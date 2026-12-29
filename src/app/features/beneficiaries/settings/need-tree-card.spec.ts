import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { PermissionService } from '@core/permissions/permission.service';
import { NeedTreeCard } from './need-tree-card';

const TREE = '/api/need-categories/tree';

describe('NeedTreeCard', () => {
  async function show() {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: PermissionService, useValue: { has: () => true } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NeedTreeCard);
    const el: HTMLElement = fixture.nativeElement;
    const settle = async () => {
      await new Promise((r) => setTimeout(r, 0));
      fixture.detectChanges();
    };
    fixture.detectChanges();
    await settle();
    return { el, http, settle, count: () => el.querySelector('[data-testid="need-tree-count"]')?.textContent };
  }

  it('a failed read is not an empty tree: it says so, with no count, and «إعادة المحاولة» reads it again', async () => {
    const { el, http, settle, count } = await show();
    expect(el.querySelector('ams-loading')).not.toBeNull();
    expect(count()).toBe('—');

    http.expectOne(TREE).flush('no', { status: 500, statusText: 'Server Error' });
    await settle();
    expect(el.textContent).not.toContain('لا توجد بنود بعد.');
    expect(count()).toBe('—');

    el.querySelector<HTMLButtonElement>('[data-testid="load-retry"] button')!.click();
    await settle();
    http.expectOne(TREE).flush([]);
    await settle();
    expect(el.textContent).toContain('لا توجد بنود بعد.');
    expect(count()).toBe('0');
  });

  it('the one main button is «جذر جديد»', async () => {
    const { el } = await show();
    expect(el.querySelector('[data-testid="need-add-root"]')?.textContent?.trim()).toBe('جذر جديد');
  });
});
