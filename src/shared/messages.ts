import type { Box, ElementSnapshot, NewSnag, Snag, SnagPatch, StorageMode } from './types';

export interface FrameInfo {
  id: string;
  name: string;
  width: number;
  height: number;
  /** Bounds of the exported PNG relative to the frame (shadows can make it larger). */
  imageBounds: Box;
}

export interface ElementInfo extends ElementSnapshot {
  /** Element bounds relative to the frame, in design px. */
  box: Box;
}

export interface InitData {
  /** figma.fileKey; undefined when unavailable (comments and links are disabled). */
  fileKey?: string;
  /** Key used to namespace local storage: the file key, or a fallback. */
  storageKey: string;
  fileName: string;
  userName: string;
  storageMode: StorageMode;
}

export interface FrameImage {
  frame: FrameInfo;
  bytes: Uint8Array; // PNG
  /** Image px per design px. */
  scale: number;
}

/** Pushed from the main thread. */
export type MainEvent =
  | { type: 'selection'; frame: FrameInfo | null; element: ElementInfo | null; hint?: string }
  | { type: 'frame-changed'; frameId: string };

/** Request/response calls from the UI. */
export interface Rpc {
  /** First call from the UI; the main thread then pushes the current selection. */
  hello(): InitData;
  kvGet(key: string): unknown;
  kvSet(key: string, value: unknown): void;
  kvDelete(key: string): void;
  frameImage(frameId: string): FrameImage | null;
  listSnags(): Snag[];
  createSnag(input: NewSnag): Snag;
  updateSnag(id: string, patch: SnagPatch): Snag;
  deleteSnag(id: string): void;
  selectNode(nodeId: string): void;
  countSnags(mode: StorageMode): number;
  setStorageMode(mode: StorageMode, move: boolean): { moved: number };
  resize(width: number, height: number): void;
  notify(message: string, error?: boolean): void;
}

export type RpcName = keyof Rpc;
export type RpcRequest = { type: 'rpc'; id: number; method: RpcName; args: unknown[] };
export type RpcReply = { type: 'rpc-reply'; id: number; ok: true; value: unknown } | { type: 'rpc-reply'; id: number; ok: false; error: string };
