import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { withParsedBlobError } from './blob-error';

/** BS-W7 (C-2): a blob request's ProblemDetails becomes readable. */
describe('withParsedBlobError (BS-W7)', () => {
  it('parses a JSON Blob body into the ProblemDetails, keeping the status', async () => {
    const problem = { title: 'Beneficiary.AttachmentNotFound', status: 404, detail: 'المرفق غير موجود.' };
    const error = new HttpErrorResponse({ status: 404, error: new Blob([JSON.stringify(problem)], { type: 'application/problem+json' }) });
    const parsed = (await withParsedBlobError(error)) as HttpErrorResponse;
    expect(parsed.status).toBe(404);
    expect(parsed.error).toEqual(problem);
  });

  it('leaves a non-JSON blob, a broken body and a non-HTTP error unchanged', async () => {
    const html = new HttpErrorResponse({ status: 502, error: new Blob(['<html>'], { type: 'text/html' }) });
    expect(await withParsedBlobError(html)).toBe(html);
    const broken = new HttpErrorResponse({ status: 500, error: new Blob(['{nope'], { type: 'application/json' }) });
    expect(await withParsedBlobError(broken)).toBe(broken);
    const other = new Error('x');
    expect(await withParsedBlobError(other)).toBe(other);
  });
});
