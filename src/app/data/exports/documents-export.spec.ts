import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { createEnvironmentInjector, EnvironmentInjector, runInInjectionContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { fileToSave } from '@util/file-to-save';
import { injectDocumentsExport } from './documents-export';

describe('injectDocumentsExport: print', () => {
  afterEach(() => fileToSave.set(null));

  it.each([[false, 'print'], [true, undefined]])('its window gone while the PDF is made (%s): the file waits as %s', async (gone, use) => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const window = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const printed = runInInjectionContext(window, () => injectDocumentsExport('loans', true)).print('l1');
    if (gone) window.destroy();
    TestBed.inject(HttpTestingController).expectOne('/api/finance/loans/export').flush(new Blob(['%PDF'], { type: 'application/pdf' }));
    await printed;
    expect(fileToSave()?.use).toBe(use);
  });
});
