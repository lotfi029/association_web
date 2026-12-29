import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import type { RetirementDetail } from '@data/inventory/models/lending.model';
import { Retire, request, requestDetail, requestLine, REQUESTS } from './device.fixture';
import { id, openScreen, Refusal, View, type Answer } from './lending.fixture';
import { RetirementPage } from './retirement-page';

const PAGE = 'inventory/lending/retirement/:id';
const HERE = `${REQUESTS}/${id(1)}`;
const HELD = [View, Retire];
const answering = (d: RetirementDetail): Answer => (req) => (req.url === HERE ? d : undefined);
const open = (d: RetirementDetail, held: readonly string[] = HELD) => openScreen(RetirementPage, { path: PAGE, held, answer: answering(d) });

/** One retirement request on its own page; only the wire is faked. */
describe('a retirement request', () => {
  it('says why, from which warehouse, and each device as it is now', async () => {
    const { el, words } = await open(requestDetail(request(1), { lines: [requestLine(5), requestLine(6, { unitId: null, unitNumber: null, productNameAr: 'بطانية', quantity: 4, unitStatus: null, unitStatusAr: null, condition: null, conditionAr: null, previousUnitStatus: null })] }));
    expect(words(el.querySelector('h1'))).toBe('كرسي متحرك');
    expect(words(el)).toContain('طلب RTR_000001');
    const facts = words(el.querySelector('[data-testid="rtr-facts"]'));
    for (const text of ['تالف', 'انكسر الإطار', 'المخزن الرئيسي']) expect(facts).toContain(text);
    const lines = [...el.querySelectorAll('[data-testid="rtr-lines"] tbody tr')].map(words);
    expect(lines).toEqual([expect.stringMatching(/كرسي متحرك.*AST_000005.*ضعيف.*بانتظار التكهين/), expect.stringMatching(/بطانية.*4/)]);
  });

  it('raised by a return names the loan it came from; a lost device in it is said, and it cannot be cancelled', async () => {
    const lost = request(1, { sourceReturnId: 'r1', hasLostLines: true });
    const { el, words } = await open(requestDetail(lost, { lines: [requestLine(5, { isLost: true })], sourceLendingId: id(70), sourceLendingNumber: 'LND_000070' }));
    expect(words(el.querySelector('[data-testid="rtr-facts"]'))).toContain('LND_000070');
    expect(el.querySelector('[data-testid="rtr-lost-note"]')).not.toBeNull();
    expect(words(el.querySelector('[data-testid="rtr-lines"]'))).toContain('مفقود');
    expect(el.textContent).not.toContain('إلغاء الطلب');
  });

  it('that is done says when, how the device went and what was written', async () => {
    const done = request(1, { status: 'Approved', statusAr: 'تم التكهين', decidedAtUtc: '2026-05-04T08:00:00Z', disposalMethod: 'Scrap', disposalMethodAr: 'إتلاف', canDecide: false });
    const { el, words } = await open(requestDetail(done, { decisionNote: 'سُلِّم للخردة' }));
    const facts = words(el.querySelector('[data-testid="rtr-facts"]'));
    for (const text of ['إتلاف', 'سُلِّم للخردة', '04/05/2026']) expect(facts).toContain(text);
    expect(words(el)).toContain('تم التكهين');
  });

  const offers = async (d: RetirementDetail, held: readonly string[] = HELD): Promise<string[]> => {
    TestBed.resetTestingModule();
    const { el, words } = await open(d, held);
    return [...el.querySelectorAll('button')].map(words).filter((name) => ['تكهين', 'إلغاء الطلب'].includes(name));
  };

  it('offers to be carried out, and to be cancelled by who asked for it', async () => {
    expect(await offers(requestDetail(request(1)))).toEqual(['تكهين', 'إلغاء الطلب']);
    expect(await offers(requestDetail(request(1, { isMine: false })))).toEqual(['تكهين']);
    expect(await offers(requestDetail(request(1, { sourceReturnId: 'r1' })))).toEqual(['تكهين']);
    expect(await offers(requestDetail(request(1, { status: 'Approved', canDecide: false })))).toEqual([]);
    expect(await offers(requestDetail(request(1, { canDecide: false })), [View])).toEqual([]);
  });

  /** A request whose form is answered with `said`; the read after it answers `after`. */
  const withForm = async (after: RetirementDetail, said: unknown = null) => {
    let done = false;
    const screen = await openScreen(RetirementPage, {
      path: PAGE, held: HELD,
      answer: (req) => {
        if (req.method === 'GET') return answering(done ? after : requestDetail(request(1)))(req);
        done = true;
        return said;
      },
    });
    return { ...screen, writes: () => screen.calls.filter((c) => c.method !== 'GET').map((c) => [`${c.method} ${c.url}`, c.body]) };
  };

  it('is carried out in one step, with how the device goes, and is read again', async () => {
    const { el, press, writes, dialog, settle } = await withForm(requestDetail(request(1, { status: 'Approved', statusAr: 'تم التكهين', canDecide: false })));
    await press('تكهين');
    expect(dialog()!.textContent).toContain('كرسي متحرك');
    const how = dialog()!.querySelector('select')!;
    how.value = 'Scrap';
    how.dispatchEvent(new Event('change'));
    await settle();
    await press('تكهين', dialog());
    expect(writes()).toEqual([[`PUT ${HERE}/approve`, { note: null, disposalMethod: 'Scrap' }]]);
    expect(dialog()).toBeNull();
    expect(el.textContent).toContain('تم التكهين');
  });

  it('is cancelled after a question; a refusal stays there, with the words of the server', async () => {
    const { press, writes, dialog } = await withForm(requestDetail(request(1)), new Refusal(409, 'طلب التكهين نُفّذ أو أُلغي من قبل.'));
    await press('إلغاء الطلب');
    expect(dialog()!.textContent).toContain('تعود الأجهزة كما كانت');
    await press('إلغاء الطلب', dialog());
    expect(writes().map(([call]) => call)).toEqual([`PUT ${HERE}/cancel`]);
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('طلب التكهين نُفّذ أو أُلغي من قبل.');
  });

  it('its photos and minutes open from it', async () => {
    const file = { id: 'a1', kind: 'Photo', originalName: 'frame.png', contentType: 'image/png', sizeBytes: 9, uploadedAtUtc: '2026-05-01T08:00:00Z' };
    const { press, calls } = await open(requestDetail(request(1), { attachments: [file] }));
    await press('فتح frame.png');
    expect(calls.at(-1)!.url).toBe('/api/inventory/lending-attachments/a1');
  });

  it('that is not there says so; one that could not be read offers another try', async () => {
    const gone = await openScreen(RetirementPage, { path: PAGE, held: HELD, answer: () => new Refusal(404, 'x') });
    expect(gone.el.textContent).toContain('هذا الطلب غير موجود أو خارج مخازنك.');
    TestBed.resetTestingModule();
    const failed = await openScreen(RetirementPage, { path: PAGE, held: HELD, answer: () => new Refusal(500, 'x') });
    expect(failed.el.textContent).toContain('إعادة المحاولة');
  });
});
