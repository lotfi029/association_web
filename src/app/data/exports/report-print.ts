import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { printPosted } from '@core/http/download';
import type { PrintReport } from '@util/printed-report';

/** `AMS_PRINT_REPORT`: the server makes the PDF of a report (association_docs#260). */
export function reportPrinter(): PrintReport {
  const http = inject(HttpClient);
  const errors = inject(ErrorDisplayService);
  return async (report, wanted) => {
    try {
      await printPosted(http, '/api/exports/pdf', report, `${report.fileName}.pdf`, wanted);
      return null;
    } catch (error: unknown) {
      const readable = await withParsedBlobError(error);
      if (readable instanceof HttpErrorResponse && readable.status === 413) return 'التقرير أكبر من أن يُطبع. ضيّق التصفية ثم اطبع مرة أخرى.';
      return readable instanceof HttpErrorResponse ? errors.refusalFor(readable) : 'تعذّرت الطباعة.';
    }
  };
}
