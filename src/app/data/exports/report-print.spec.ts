import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fileToSave } from '@util/file-to-save';
import type { PrintedReport } from '@util/printed-report';
import { reportPrinter } from './report-print';

/** The PDF of a report (association_docs#260); only the wire is faked. */
describe('reportPrinter', () => {
  const EXPORT = { method: 'POST', url: '/api/exports/pdf' };
  const report: PrintedReport = {
    title: 'كشف الصندوق',
    fileName: 'كشف الصندوق',
    meta: [{ key: 'الحساب', value: 'الخزينة' }],
    metrics: [{ label: 'رصيد أول الفترة', value: '100.00', detail: null }],
    notes: ['ملاحظة'],
    tables: [{ title: null, columns: ['البند'], rows: [['أرز\nRICE-01']], footer: null, empty: 'لا شيء.' }],
    sections: [],
  };
  let http: HttpTestingController;
  const send = (wanted = () => true) => TestBed.runInInjectionContext(() => reportPrinter())(report, wanted);

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => fileToSave.set(null));

  it('posts the report as it is on paper, and the PDF waits for the share sheet', async () => {
    const sent = send();
    const asked = http.expectOne(EXPORT);
    expect(JSON.parse(JSON.stringify(asked.request.body))).toEqual({
      title: 'كشف الصندوق',
      fileName: 'كشف الصندوق',
      meta: [{ key: 'الحساب', value: 'الخزينة' }],
      metrics: [{ label: 'رصيد أول الفترة', value: '100.00', detail: null }],
      notes: ['ملاحظة'],
      tables: [{ title: null, columns: ['البند'], rows: [['أرز\nRICE-01']], footer: null, empty: 'لا شيء.' }],
      sections: [],
    });
    asked.flush(new Blob(['%PDF'], { type: 'application/pdf' }));
    expect(await sent).toBeNull();
    expect([fileToSave()?.use, fileToSave()?.file.name, fileToSave()?.file.type]).toEqual(['print', 'كشف الصندوق.pdf', 'application/pdf']);
  });

  it('a file that is not wanted any more is dropped', async () => {
    let wanted = true;
    const sent = send(() => wanted);
    wanted = false;
    http.expectOne(EXPORT).flush(new Blob(['%PDF'], { type: 'application/pdf' }));
    expect([await sent, fileToSave()]).toEqual([null, null]);
  });

  it('one too large for the server says what to do', async () => {
    const sent = send();
    http.expectOne(EXPORT).flush(new Blob([]), { status: 413, statusText: 'x' });
    expect([await sent, fileToSave()]).toEqual(['التقرير أكبر من أن يُطبع. ضيّق التصفية ثم اطبع مرة أخرى.', null]);
  });

  it('a refused one answers with the server’s own sentence', async () => {
    const sent = send();
    const problem = { title: 'x', status: 400, detail: 'التقرير أكبر من أن يُطبع. ضيّق التصفية.' };
    http.expectOne(EXPORT).flush(new Blob([JSON.stringify(problem)], { type: 'application/problem+json' }), { status: 400, statusText: 'x' });
    expect([await sent, fileToSave()]).toEqual(['التقرير أكبر من أن يُطبع. ضيّق التصفية.', null]);
  });
});
