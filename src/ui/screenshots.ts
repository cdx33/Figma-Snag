import { bytesLabel } from '../shared/format';
import type { FrameInfo } from '../shared/messages';
import { DEFAULT_ALIGN, type Align, type Platform } from '../shared/types';
import { call } from './rpc';
import type { Shot } from './state';

/** figma.clientStorage allows about 5 MB per plugin. */
export const STORAGE_LIMIT = 5 * 1024 * 1024;
export const NEARLY_FULL = 0.85;

export interface ShotRecord {
  bytes: Uint8Array;
  mime: string;
  width: number;
  height: number;
}
export interface ShotIndexEntry {
  key: string;
  bytes: number;
  createdAt: string;
  frameName: string;
  fileName: string;
  platform: Platform;
}

export class StorageFullError extends Error {}

const INDEX_KEY = 'shot-index';

export const shotKey = (storageKey: string, frameId: string, p: Platform) => `shot:${storageKey}:${frameId}:${p}`;
export const alignKey = (storageKey: string, frameId: string, p: Platform) => `align:${storageKey}:${frameId}:${p}`;

export async function readIndex(): Promise<ShotIndexEntry[]> {
  const raw = (await call('kvGet', INDEX_KEY)) as ShotIndexEntry[] | undefined;
  return Array.isArray(raw) ? raw : [];
}
async function writeIndex(list: ShotIndexEntry[]) {
  await call('kvSet', INDEX_KEY, list);
}

export async function usedBytes(): Promise<number> {
  return (await readIndex()).reduce((a, e) => a + e.bytes, 0);
}

function toBlob(c: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, type, q));
}

/** Downscales to 2× the frame width and re-encodes as WebP (JPEG if WebP isn't available). */
export async function prepareScreenshot(data: ArrayBuffer, type: string, frameWidth: number): Promise<ShotRecord> {
  const bitmap = await createImageBitmap(new Blob([data], { type: type || 'image/png' }));
  const targetW = Math.min(bitmap.width, Math.round(frameWidth * 2));
  const targetH = Math.round((bitmap.height * targetW) / bitmap.width);
  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();
  let blob = await toBlob(c, 'image/webp', 0.92);
  if (!blob || blob.type !== 'image/webp') blob = await toBlob(c, 'image/jpeg', 0.92);
  if (!blob) throw new Error('Couldn’t encode the screenshot.');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type, width: targetW, height: targetH };
}

const FULL_MESSAGE = (used: number) =>
  `Screenshot storage is full (${bytesLabel(used)} of ${bytesLabel(STORAGE_LIMIT)}). Remove old screenshots, then try again.`;

export async function saveShot(storageKey: string, frame: FrameInfo, platform: Platform, rec: ShotRecord, fileName: string) {
  const key = shotKey(storageKey, frame.id, platform);
  const index = (await readIndex()).filter((e) => e.key !== key);
  const used = index.reduce((a, e) => a + e.bytes, 0);
  if (used + rec.bytes.length > STORAGE_LIMIT * 0.97) throw new StorageFullError(FULL_MESSAGE(used));
  try {
    await call('kvSet', key, rec);
  } catch (e) {
    throw new StorageFullError(`${FULL_MESSAGE(used)} (${e instanceof Error ? e.message : e})`);
  }
  index.push({ key, bytes: rec.bytes.length, createdAt: new Date().toISOString(), frameName: frame.name, fileName, platform });
  await writeIndex(index);
}

export async function removeShot(key: string) {
  await call('kvDelete', key);
  await writeIndex((await readIndex()).filter((e) => e.key !== key));
}

export async function loadShot(key: string): Promise<Shot | null> {
  const rec = (await call('kvGet', key)) as ShotRecord | undefined;
  if (!rec || !rec.bytes) return null;
  const bitmap = await createImageBitmap(new Blob([rec.bytes as BlobPart], { type: rec.mime }));
  const c = document.createElement('canvas');
  c.width = bitmap.width;
  c.height = bitmap.height;
  const pixels = c.getContext('2d', { willReadFrequently: true })!;
  pixels.drawImage(bitmap, 0, 0);
  return { key, bitmap, pixels, width: bitmap.width, height: bitmap.height };
}

export async function loadAlign(storageKey: string, frameId: string, p: Platform): Promise<Align> {
  const a = (await call('kvGet', alignKey(storageKey, frameId, p))) as Align | undefined;
  return { ...DEFAULT_ALIGN, ...(a ?? {}) };
}

let pending: { key: string; value: Align; timer: ReturnType<typeof setTimeout> } | null = null;
/**
 * Saves the alignment 400 ms after the last change. A pending save for another screen or
 * platform is written right away instead of being dropped.
 */
export function saveAlignSoon(storageKey: string, frameId: string, p: Platform, a: Align) {
  const key = alignKey(storageKey, frameId, p);
  if (pending) {
    clearTimeout(pending.timer);
    if (pending.key !== key) call('kvSet', pending.key, pending.value);
  }
  const value = { ...a };
  pending = { key, value, timer: setTimeout(() => { pending = null; call('kvSet', key, value); }, 400) };
}
