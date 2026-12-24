import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LETTERHEAD_LOGO } from '@util/letterhead';
import { type OrganizationLetterhead, OrganizationLetterheadStore } from './organization-letterhead.store';

const URL = '/api/organization/letterhead';
const SAVED: OrganizationLetterhead = {
  nameAr: 'جمعية رواد',
  nameLatin: 'Rowad',
  ministryAr: 'وزارة التضامن',
  ministryLatin: null,
  registrationNo: '2157',
  registrationYear: '2014',
  address: 'المنيا',
  phone: '0861234567',
  hasCustomLogo: true,
  logoId: 'l1',
  isSaved: true,
  updatedAtUtc: null,
  signInLine1: null,
  signInLine2: null,
};

describe('OrganizationLetterheadStore', () => {
  let store: OrganizationLetterheadStore;
  let http: HttpTestingController;
  const tick = (): Promise<void> => new Promise((r) => setTimeout(r));

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(OrganizationLetterheadStore);
    http = TestBed.inject(HttpTestingController);
    store.value();
    http.expectOne(URL).flush(SAVED);
    await tick();
  });

  it('prints the built-in logo even when the server holds an uploaded one, and does not ask for that one', () => {
    expect(store.print().logoUrl).toBe(DEFAULT_LETTERHEAD_LOGO);
    expect(store.print().arabicLines).toContain('جمعية رواد');
    http.verify();
  });

  it('a card sends its own fields with the last saved values of the others', async () => {
    const saving = store.savePart({ phone: '0100' });
    const put = http.expectOne({ method: 'PUT', url: URL });
    expect(put.request.body).toEqual({
      nameAr: 'جمعية رواد',
      nameLatin: 'Rowad',
      ministryAr: 'وزارة التضامن',
      ministryLatin: null,
      registrationNo: '2157',
      registrationYear: '2014',
      address: 'المنيا',
      phone: '0100',
    });
    put.flush(null);
    await tick();
    // The read after the save fails: what was saved is still what the page shows.
    http.expectOne({ method: 'GET', url: URL }).flush(null, { status: 500, statusText: 'Error' });
    await saving;
    expect(store.value()!.phone).toBe('0100');
  });
});
