import { describe, expect, it } from 'vitest';
import { DocumentPress, type PressCalls, type PressedDocument } from './document-press';

const FILE = new File(['x'], 'a.pdf');
const OTHER = new File(['y'], 'b.pdf');

/** A server of one document: `breaks` fails a call before it acts, `loses` only its answer. */
function world() {
  const log: string[] = [];
  const server = { made: 0, posted: 0, fields: '', file: null as string | null, status: 'Draft' };
  const breaks = new Set<string>();
  const loses = new Set<string>();
  /** Every read fails while the connection is down. */
  const line = { down: false };
  let typed = 'v1';
  const call = async (name: string, act: () => void) => {
    log.push(name);
    await Promise.resolve();
    if (breaks.delete(name)) throw new Error(name);
    act();
    if (loses.delete(name)) throw new Error(`${name} lost`);
  };
  const draftOnly = () => {
    if (server.status !== 'Draft') throw new Error('not a draft');
  };
  const calls: PressCalls = {
    create: async () => {
      await call('create', () => { server.made += 1; server.fields = typed; });
      return 'd1';
    },
    save: () => call('save', () => { draftOnly(); server.fields = typed; }),
    upload: (_, file) => call('upload', () => { draftOnly(); server.file = file.name; }),
    removeFile: () => call('remove', () => { draftOnly(); server.file = null; }),
    submit: () => call('submit', () => { draftOnly(); server.posted += 1; server.status = 'Approved'; }),
    read: async (): Promise<PressedDocument> => {
      if (line.down) breaks.add('read');
      await call('read', () => undefined);
      return { number: 'INC_1', status: server.status, hasAttachment: server.file !== null };
    },
  };
  const press = new DocumentPress(calls);
  const go = (post = true, file: File | null = FILE) => press.press({ post, file, fields: typed });
  const took = () => log.splice(0).join(' ');
  return { press, server, breaks, loses, line, go, took, type: (v: string) => (typed = v) };
}

/** «ترحيل»: one document and one posting, whatever fails on the way. */
describe('DocumentPress', () => {
  it('creates, uploads, then submits; without a file there is no upload', async () => {
    const w = world();
    expect(await w.go()).toEqual({ kind: 'posted', id: 'd1' });
    expect(w.took()).toBe('create upload submit');
    const bare = world();
    await bare.go(true, null);
    expect(bare.took()).toBe('create submit');
  });

  it('«حفظ كمسودة» stops before the submit; a later press goes on from there', async () => {
    const w = world();
    expect(await w.go(false)).toEqual({ kind: 'draft', id: 'd1' });
    expect(w.took()).toBe('create upload');
    expect(w.press.pending('v1', FILE)).toBe(false);
    await w.go();
    expect(w.took()).toBe('submit');
  });

  it('a failed create leaves nothing, and the next press starts again', async () => {
    const w = world();
    w.breaks.add('create');
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'create' });
    expect([w.press.id(), w.took()]).toEqual([null, 'create']);
    await w.go();
    expect([w.took(), w.server.made, w.server.posted]).toEqual(['create upload submit', 1, 1]);
  });

  it('a failed upload posts nothing and names the draft; the next press uploads and submits', async () => {
    const w = world();
    w.breaks.add('upload');
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'file', unsure: false });
    expect([w.took(), w.press.id(), w.press.number(), w.server.posted]).toEqual(['create upload read', 'd1', 'INC_1', 0]);
    expect(w.press.pending('v1', FILE)).toBe(true);
    expect(await w.go()).toEqual({ kind: 'posted', id: 'd1' });
    expect([w.took(), w.server.made, w.server.posted]).toEqual(['upload submit', 1, 1]);
  });

  it('a refused submit keeps the draft; the next press saves only what changed and uploads nothing twice', async () => {
    const w = world();
    w.breaks.add('submit');
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'submit', unsure: false });
    expect(w.took()).toBe('create upload submit read');
    w.type('v2');
    expect(w.press.pending('v2', FILE)).toBe(true);
    w.breaks.add('save');
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'save' });
    expect(w.took()).toBe('read save read');
    await w.go();
    expect(w.took()).toBe('save submit');
    expect(w.server).toMatchObject({ made: 1, posted: 1, fields: 'v2' });
  });

  it('a submit whose answer is lost is read first: posted is posted', async () => {
    const w = world();
    w.loses.add('submit');
    expect(await w.go()).toEqual({ kind: 'posted', id: 'd1' });
    expect([w.took(), w.server.posted]).toEqual(['create upload submit read', 1]);
  });

  it('when the reading fails too it says so, and the next press reads before anything else', async () => {
    const w = world();
    w.loses.add('submit');
    w.line.down = true;
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'submit', unsure: true });
    w.type('v2');
    w.took();
    expect(await w.go()).toMatchObject({ kind: 'failed', step: 'submit', unsure: true });
    expect(w.took()).toBe('read read');
    w.line.down = false;
    expect(await w.go()).toEqual({ kind: 'posted', id: 'd1' });
    expect([w.took(), w.server.made, w.server.posted]).toEqual(['read', 1, 1]);
  });

  it('another file replaces the one that is up; no file takes it off', async () => {
    const w = world();
    w.breaks.add('submit');
    await w.go();
    w.took();
    w.breaks.add('submit');
    await w.go(true, OTHER);
    expect([w.took(), w.server.file]).toEqual(['read upload submit read', 'b.pdf']);
    await w.go(true, null);
    expect([w.took(), w.server.file, w.server.posted]).toEqual(['read read remove submit', null, 1]);
  });

  it('a file whose upload only seemed to fail is taken off when it was dropped', async () => {
    const w = world();
    w.loses.add('upload');
    await w.go();
    expect(w.press.pending('v1', null)).toBe(true);
    await w.go(true, null);
    expect(w.server).toMatchObject({ file: null, posted: 1 });
  });

  it('a second press while one runs does nothing', async () => {
    const w = world();
    const [first, second] = await Promise.all([w.go(), w.go()]);
    expect([first?.kind, second]).toEqual(['posted', null]);
    expect([w.took(), w.press.running()]).toEqual(['create upload submit', false]);
  });
});
