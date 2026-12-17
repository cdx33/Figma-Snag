import { normalizeSeverity } from './severity';
import { compareSnagIds, nextSnagId, snagNumber } from './snagIds';
import type { NewSnag, Snag, SnagPatch, StorageMode } from './types';

/** The subset of figma.clientStorage used here. */
export interface KeyValueStore {
  getAsync(key: string): Promise<unknown>;
  setAsync(key: string, value: unknown): Promise<void>;
  deleteAsync(key: string): Promise<void>;
}

/** The subset of a node's plugin data API (used on figma.root). */
export interface PluginDataHost {
  getPluginData(key: string): string;
  setPluginData(key: string, value: string): void;
  getPluginDataKeys(): string[];
}

export interface SnagBackend {
  readonly mode: StorageMode;
  list(): Promise<Snag[]>;
  put(snag: Snag): Promise<void>;
  remove(id: string): Promise<void>;
  getCounter(): Promise<number>;
  setCounter(n: number): Promise<void>;
}

/**
 * Read-time migration for snags written by older versions or edited by hand:
 * severity words/aliases become P1–P3, a missing platform becomes 'both', a missing status 'open'.
 * Stored values are left as they are until the snag is next saved.
 */
export function normalizeSnag(raw: Snag): Snag {
  const s = { ...raw };
  s.severity = normalizeSeverity(raw.severity);
  if (s.platform !== 'ios' && s.platform !== 'android' && s.platform !== 'both') s.platform = 'both';
  if (s.status !== 'open' && s.status !== 'resolved') s.status = 'open';
  if (typeof s.text !== 'string') s.text = String(s.text ?? '');
  return s;
}

interface LocalBlob {
  v: 1;
  counter: number;
  snags: Snag[];
}

/** "This computer": one clientStorage entry per file key. */
export class LocalBackend implements SnagBackend {
  readonly mode = 'local' as const;
  constructor(private kv: KeyValueStore, private fileKey: string) {}
  private get key() {
    return `snags:${this.fileKey}`;
  }
  private async read(): Promise<LocalBlob> {
    const raw = (await this.kv.getAsync(this.key)) as LocalBlob | undefined;
    return raw && Array.isArray(raw.snags) ? raw : { v: 1, counter: 0, snags: [] };
  }
  private write(b: LocalBlob) {
    return this.kv.setAsync(this.key, b);
  }
  async list() {
    return (await this.read()).snags.map(normalizeSnag);
  }
  async put(snag: Snag) {
    const b = await this.read();
    const i = b.snags.findIndex((s) => s.id === snag.id);
    if (i >= 0) b.snags[i] = snag;
    else b.snags.push(snag);
    await this.write(b);
  }
  async remove(id: string) {
    const b = await this.read();
    b.snags = b.snags.filter((s) => s.id !== id);
    await this.write(b);
  }
  async getCounter() {
    return (await this.read()).counter;
  }
  async setCounter(n: number) {
    const b = await this.read();
    b.counter = n;
    await this.write(b);
  }
}

const SNAG_PREFIX = 'snag:';
const META_KEY = 'meta';

/**
 * "Hidden in the Figma file": plugin data on the document root, one JSON entry per
 * snag (keeps each entry small and lets two people add snags without clobbering a list).
 */
export class FileBackend implements SnagBackend {
  readonly mode = 'file' as const;
  constructor(private root: PluginDataHost) {}
  async list() {
    const out: Snag[] = [];
    for (const k of this.root.getPluginDataKeys()) {
      if (!k.startsWith(SNAG_PREFIX)) continue;
      const raw = this.root.getPluginData(k);
      if (!raw) continue;
      try {
        out.push(normalizeSnag(JSON.parse(raw) as Snag));
      } catch {
        // ignore a corrupt entry rather than losing the whole list
      }
    }
    return out;
  }
  async put(snag: Snag) {
    this.root.setPluginData(SNAG_PREFIX + snag.id, JSON.stringify(snag));
  }
  async remove(id: string) {
    this.root.setPluginData(SNAG_PREFIX + id, ''); // empty string deletes the entry
  }
  async getCounter() {
    try {
      return (JSON.parse(this.root.getPluginData(META_KEY) || '{}').counter as number) ?? 0;
    } catch {
      return 0;
    }
  }
  async setCounter(n: number) {
    this.root.setPluginData(META_KEY, JSON.stringify({ v: 1, counter: n }));
  }
}

/** True when the file already carries shared snags (used to pick a default mode). */
export function fileHasSnags(root: PluginDataHost): boolean {
  return root.getPluginDataKeys().some((k) => k === META_KEY || k.startsWith(SNAG_PREFIX));
}

/** A saved preference wins; otherwise use the file when it already holds snags. */
export function resolveStorageMode(saved: StorageMode | undefined, rootHasSnags: boolean): StorageMode {
  return saved ?? (rootHasSnags ? 'file' : 'local');
}

export class SnagStore {
  constructor(public backend: SnagBackend, private now: () => string = () => new Date().toISOString()) {}

  async list(): Promise<Snag[]> {
    return (await this.backend.list()).sort((a, b) => compareSnagIds(a.id, b.id));
  }

  async create(input: NewSnag, author: string): Promise<Snag> {
    const existing = await this.backend.list();
    const { id, counter } = nextSnagId(existing.map((s) => s.id), await this.backend.getCounter());
    const t = this.now();
    const snag: Snag = { ...input, id, author, createdAt: t, updatedAt: t, status: 'open' };
    await this.backend.setCounter(counter);
    await this.backend.put(snag);
    return snag;
  }

  async update(id: string, patch: SnagPatch): Promise<Snag> {
    const cur = (await this.backend.list()).find((s) => s.id === id);
    if (!cur) throw new Error(`${id} not found`);
    const next: Snag = { ...cur, ...patch, id, updatedAt: this.now() };
    // allow clearing optional fields by passing undefined
    for (const k of Object.keys(patch) as (keyof SnagPatch)[]) {
      if (patch[k] === undefined) delete (next as unknown as Record<string, unknown>)[k];
    }
    await this.backend.put(next);
    return next;
  }

  async remove(id: string): Promise<void> {
    await this.backend.remove(id);
  }
}

/**
 * Moves every snag from one backend to another. Ids that already exist in the target
 * (e.g. a colleague's SNAG-1 in the file) are renumbered after the target's highest id.
 * Returns the moved snags with their final ids.
 */
export async function migrateSnags(from: SnagBackend, to: SnagBackend): Promise<Snag[]> {
  const moving = (await from.list()).sort((a, b) => compareSnagIds(a.id, b.id));
  const targetIds = (await to.list()).map((s) => s.id);
  let counter = Math.max(await to.getCounter(), ...targetIds.map(snagNumber), 0);
  const taken = new Set(targetIds);
  const moved: Snag[] = [];
  for (const s of moving) {
    let id = s.id;
    if (taken.has(id)) {
      counter += 1;
      id = `SNAG-${counter}`;
    }
    counter = Math.max(counter, snagNumber(id));
    taken.add(id);
    const copy = { ...s, id };
    await to.put(copy);
    moved.push(copy);
  }
  await to.setCounter(Math.max(counter, await from.getCounter()));
  for (const s of moving) await from.remove(s.id);
  return moved;
}
