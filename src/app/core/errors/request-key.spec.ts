import { HttpErrorResponse } from '@angular/common/http';
import { Subject, firstValueFrom, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';
import { RequestKey, savedBefore } from './request-key';

const refused = (title: string, status = 409) => new HttpErrorResponse({ status, error: { title, status, detail: 'x' } });
const SAVED = refused('Kitchen.RequestAlreadySaved');

describe('RequestKey: the one-time number of one step', () => {
  /** Sends once and answers with the number that went. */
  async function press(key: RequestKey, answer: unknown = {}): Promise<string> {
    let sent = '';
    const call = (k: string) => {
      sent = k;
      return answer instanceof Error || answer instanceof HttpErrorResponse ? throwError(() => answer) : of(answer);
    };
    await firstValueFrom(key.send(call)).catch(() => undefined);
    return sent;
  }

  it.each([
    ['a lost answer', new HttpErrorResponse({ status: 0 })],
    ['a proxy that gave up', new HttpErrorResponse({ status: 504 })],
    ['a refusal', refused('Kitchen.Refused')],
    ['a fault of the server', new HttpErrorResponse({ status: 500 })],
  ])('is kept after %s', async (_, error) => {
    const key = new RequestKey();
    const first = await press(key, error);
    expect(await press(key)).toBe(first);
  });

  it('is new after a success, so the next press is a step of its own', async () => {
    const key = new RequestKey();
    const first = await press(key);
    expect(await press(key)).not.toBe(first);
  });

  it('is new after an answer with no body', async () => {
    const key = new RequestKey();
    const first = await press(key, null);
    expect(await press(key)).not.toBe(first);
  });

  it('is new after the API said that the number was used', async () => {
    const key = new RequestKey();
    const first = await press(key, SAVED);
    expect(await press(key)).not.toBe(first);
  });

  it('is new when it is renewed', async () => {
    const key = new RequestKey();
    const first = await press(key, new HttpErrorResponse({ status: 0 }));
    key.renew();
    expect(await press(key)).not.toBe(first);
  });

  it('an answer that comes late does not touch the number made after it', async () => {
    const key = new RequestKey();
    const late = new Subject<object>();
    const answered = firstValueFrom(key.send(() => late));
    key.renew();
    const next = await press(key, new HttpErrorResponse({ status: 0 }));
    late.next({});
    await answered;
    expect(await press(key)).toBe(next);
  });

  it('knows the request whose answer was lost, until the number is new', async () => {
    const key = new RequestKey();
    const body = { quantity: 5, notes: null };
    expect(key.repeats(body)).toBe(false);
    await firstValueFrom(key.send(() => throwError(() => new HttpErrorResponse({ status: 0 })), body)).catch(() => undefined);
    expect([key.repeats({ quantity: 5, notes: null }), key.repeats({ quantity: 6, notes: null })]).toEqual([true, false]);
    await firstValueFrom(key.send(() => of({}), body));
    expect(key.repeats(body)).toBe(false);
  });

  it('a refused request is not one to repeat', async () => {
    const key = new RequestKey();
    const answer = (error: HttpErrorResponse) => firstValueFrom(key.send(() => throwError(() => error), { a: 1 })).catch(() => undefined);
    await answer(new HttpErrorResponse({ status: 0 }));
    expect(key.repeats({ a: 1 })).toBe(true);
    await answer(refused('Kitchen.Refused'));
    expect(key.repeats({ a: 1 })).toBe(false);
  });

  it('says whether a number is still the one it holds', async () => {
    const key = new RequestKey();
    const sent = key.number;
    expect(await press(key, new HttpErrorResponse({ status: 0 }))).toBe(sent);
    expect(key.holds(sent)).toBe(true);
    key.renew();
    expect(key.holds(sent)).toBe(false);
  });

  it('the code is read from the problem, never from its words', () => {
    expect([savedBefore(SAVED), savedBefore(refused('Kitchen.Refused')), savedBefore(new Error('x'))]).toEqual([true, false, false]);
  });
});
