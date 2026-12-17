import { describe, expect, it } from 'vitest';
import { FileBackend, LocalBackend, SnagStore, fileHasSnags, migrateSnags, resolveStorageMode, type SnagBackend } from '../src/shared/store';
import type { NewSnag } from '../src/shared/types';
import { MemoryKV, MemoryRoot, makeSnag } from './helpers';

function input(text = 'x'): NewSnag {
  const { id, author, createdAt, updatedAt, status, ...rest } = makeSnag({ text });
  return rest;
}

let tick = 0;
const clock = () => `2026-12-0${1 + (tick++ % 9)}T00:00:00.000Z`;

const backends: [string, () => SnagBackend][] = [
  ['This computer (clientStorage)', () => new LocalBackend(new MemoryKV(), 'FILE1')],
  ['Hidden in the file (plugin data)', () => new FileBackend(new MemoryRoot())],
];

describe.each(backends)('SnagStore — %s', (_name, make) => {
  it('creates numbered, open snags with author and timestamps', async () => {
    const store = new SnagStore(make(), clock);
    const a = await store.create(input('first'), 'Sam');
    const b = await store.create(input('second'), 'Kai');
    expect(a).toMatchObject({ id: 'SNAG-1', status: 'open', author: 'Sam', text: 'first' });
    expect(b.id).toBe('SNAG-2');
    expect(a.createdAt).toBe(a.updatedAt);
    expect((await store.list()).map((s) => s.id)).toEqual(['SNAG-1', 'SNAG-2']);
  });

  it('updates, resolves and clears optional fields', async () => {
    const store = new SnagStore(make(), clock);
    const a = await store.create({ ...input(), expected: 'Inter 17/22' }, 'Sam');
    const u = await store.update(a.id, { status: 'resolved', text: 'edited', expected: undefined });
    expect(u).toMatchObject({ id: 'SNAG-1', status: 'resolved', text: 'edited' });
    expect(u).not.toHaveProperty('expected');
    expect(u.updatedAt).not.toBe(a.updatedAt);
    expect((await store.list())[0]).toEqual(u);
    await expect(store.update('SNAG-99', { text: 'x' })).rejects.toThrow('not found');
  });

  it('deletes without reusing the number', async () => {
    const store = new SnagStore(make(), clock);
    await store.create(input(), 'Sam');
    const b = await store.create(input(), 'Sam');
    await store.remove(b.id);
    expect((await store.list()).map((s) => s.id)).toEqual(['SNAG-1']);
    expect((await store.create(input(), 'Sam')).id).toBe('SNAG-3');
  });
});

describe('LocalBackend', () => {
  it('keeps files apart', async () => {
    const kv = new MemoryKV();
    const a = new SnagStore(new LocalBackend(kv, 'A'));
    const b = new SnagStore(new LocalBackend(kv, 'B'));
    await a.create(input(), 'Sam');
    expect(await b.list()).toEqual([]);
    expect((await b.create(input(), 'Sam')).id).toBe('SNAG-1');
    expect([...kv.data.keys()].sort()).toEqual(['snags:A', 'snags:B']);
  });
});

describe('FileBackend', () => {
  it('stores one JSON entry per snag plus a counter', async () => {
    const root = new MemoryRoot();
    const store = new SnagStore(new FileBackend(root));
    await store.create(input(), 'Sam');
    expect(root.getPluginDataKeys().sort()).toEqual(['meta', 'snag:SNAG-1']);
    expect(JSON.parse(root.getPluginData('snag:SNAG-1')).text).toBe('x');
    expect(JSON.parse(root.getPluginData('meta'))).toEqual({ v: 1, counter: 1 });
    expect(fileHasSnags(root)).toBe(true);
    await store.remove('SNAG-1');
    expect(root.getPluginDataKeys()).toEqual(['meta']);
  });

  it('skips a corrupt entry', async () => {
    const root = new MemoryRoot();
    root.setPluginData('snag:SNAG-1', '{oops');
    root.setPluginData('snag:SNAG-2', JSON.stringify(makeSnag({ id: 'SNAG-2' })));
    expect((await new FileBackend(root).list()).map((s) => s.id)).toEqual(['SNAG-2']);
  });
});

describe('storage mode', () => {
  it('prefers a saved choice, else the file when it has snags', () => {
    expect(resolveStorageMode('local', true)).toBe('local');
    expect(resolveStorageMode(undefined, true)).toBe('file');
    expect(resolveStorageMode(undefined, false)).toBe('local');
    expect(fileHasSnags(new MemoryRoot())).toBe(false);
  });
});

describe('migrateSnags', () => {
  it('moves everything from this computer into the file', async () => {
    const local = new LocalBackend(new MemoryKV(), 'F');
    const file = new FileBackend(new MemoryRoot());
    const ls = new SnagStore(local);
    await ls.create(input('a'), 'Sam');
    await ls.create(input('b'), 'Sam');
    const moved = await migrateSnags(local, file);
    expect(moved.map((s) => s.id)).toEqual(['SNAG-1', 'SNAG-2']);
    expect(await local.list()).toEqual([]);
    expect((await file.list()).map((s) => s.text).sort()).toEqual(['a', 'b']);
    expect((await new SnagStore(file).create(input(), 'Sam')).id).toBe('SNAG-3');
  });

  it('renumbers ids that already exist in the target', async () => {
    const local = new LocalBackend(new MemoryKV(), 'F');
    const file = new FileBackend(new MemoryRoot());
    await new SnagStore(file).create(input('colleague 1'), 'Kai');
    await new SnagStore(file).create(input('colleague 2'), 'Kai');
    await new SnagStore(local).create(input('mine'), 'Sam');
    const moved = await migrateSnags(local, file);
    expect(moved.map((s) => [s.id, s.text])).toEqual([['SNAG-3', 'mine']]);
    expect((await new SnagStore(file).list()).map((s) => s.id)).toEqual(['SNAG-1', 'SNAG-2', 'SNAG-3']);
    expect((await new SnagStore(file).create(input(), 'Sam')).id).toBe('SNAG-4');
  });
});
