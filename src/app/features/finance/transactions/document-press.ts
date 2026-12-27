import { signal } from '@angular/core';
import type { FundConsent } from '@data/finance/fund-short';

/** What the press reads of a document that exists. */
export interface PressedDocument {
  readonly number: string;
  readonly status: string;
  readonly hasAttachment: boolean;
}

/** The API calls of one new document. */
export interface PressCalls {
  create(): Promise<string>;
  save(id: string): Promise<void>;
  upload(id: string, file: File): Promise<void>;
  removeFile(id: string): Promise<void>;
  submit(id: string, consent: FundConsent | null): Promise<void>;
  read(id: string): Promise<PressedDocument>;
}

export type PressStep = 'create' | 'save' | 'file' | 'submit';

export type PressResult =
  | { readonly kind: 'posted'; readonly id: string }
  | { readonly kind: 'draft'; readonly id: string }
  /** `unsure`: the submit has no answer and the document could not be read, so it may be posted. */
  | { readonly kind: 'failed'; readonly step: PressStep; readonly error: unknown; readonly unsure: boolean };

/** What one press sends: the fields as one comparable text, the chosen file, and the answer to a short fund. */
export interface Pressed {
  readonly post: boolean;
  readonly fields: string;
  readonly file: File | null;
  readonly consent?: FundConsent | null;
}

/**
 * One new document, from its first press to its posting: create the Draft, save its file, submit. The id is kept the moment
 * the create answers, so a later press never creates again: it saves changed fields, uploads the file only if it is not up
 * yet, and submits. After any failure the document is read: an answer lost on the way back is a posted document, not an
 * error. The one gap is a create whose own answer is lost: the next press then leaves a spare Draft, never a second posting.
 */
export class DocumentPress {
  readonly running = signal(false);
  readonly id = signal<string | null>(null);
  readonly number = signal<string | null>(null);
  private readonly saved = signal<string | null>(null);
  /** The file that is certainly up. */
  private readonly uploaded = signal<File | null>(null);
  /** An upload was tried: the server may hold a file. */
  private readonly mayHaveFile = signal(false);
  private submitted = false;

  constructor(private readonly calls: PressCalls) {}

  /** The draft does not hold this yet. */
  pending(fields: string, file: File | null): boolean {
    return fields !== this.saved() || (file ? file !== this.uploaded() : this.mayHaveFile());
  }

  /** Null: another press is running. */
  async press(want: Pressed): Promise<PressResult | null> {
    if (this.running()) return null;
    this.running.set(true);
    try {
      return await this.go(want);
    } finally {
      this.running.set(false);
    }
  }

  private async go({ post, fields, file, consent = null }: Pressed): Promise<PressResult> {
    let step: PressStep = 'create';
    try {
      let id = this.id();
      if (id === null) {
        id = await this.calls.create();
        this.id.set(id);
        this.saved.set(fields);
      }
      if (this.submitted) {
        step = 'submit';
        if (await this.isPosted(id)) return { kind: 'posted', id };
        this.submitted = false;
      }
      step = 'save';
      if (fields !== this.saved()) {
        await this.calls.save(id);
        this.saved.set(fields);
      }
      step = 'file';
      await this.sendFile(id, file);
      if (!post) return { kind: 'draft', id };
      step = 'submit';
      this.submitted = true;
      await this.calls.submit(id, consent);
      return { kind: 'posted', id };
    } catch (error: unknown) {
      return this.failed(step, error);
    }
  }

  private async sendFile(id: string, file: File | null): Promise<void> {
    if (file) {
      if (file === this.uploaded()) return;
      this.mayHaveFile.set(true);
      await this.calls.upload(id, file);
      this.uploaded.set(file);
    } else if (this.mayHaveFile()) {
      if ((await this.calls.read(id)).hasAttachment) await this.calls.removeFile(id);
      this.uploaded.set(null);
      this.mayHaveFile.set(false);
    }
  }

  private async isPosted(id: string): Promise<boolean> {
    const doc = await this.calls.read(id);
    this.number.set(doc.number);
    return doc.status === 'Approved';
  }

  private async failed(step: PressStep, error: unknown): Promise<PressResult> {
    const id = this.id();
    if (id === null) return { kind: 'failed', step, error, unsure: false };
    try {
      if (await this.isPosted(id)) return { kind: 'posted', id };
      return { kind: 'failed', step, error, unsure: false };
    } catch {
      return { kind: 'failed', step, error, unsure: step === 'submit' };
    }
  }
}
