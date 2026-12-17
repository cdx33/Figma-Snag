import type { Offset, Placement, SnapView } from './placement';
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
  window: WindowState;
}

export interface WindowState {
  mode: Placement;
  /** Snap only: re-snap when the canvas view settles. */
  follow: boolean;
  /** figma.ui.reposition is available, so Dock/Snap can move the window. */
  canReposition: boolean;
  /** Snap only: how to draw the panes. */
  view?: SnapView;
  /** Why the requested placement wasn't applied (or a heads-up), for a toast. */
  message?: string;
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
  | { type: 'frame-changed'; frameId: string }
  | ({ type: 'placement' } & WindowState);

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
  /**
   * Resizes (clamped to 320×480) and remembers the size for the current placement.
   * `shift`: px the left/top edge moved since resizeStart (left/top handles move the window).
   * Returns `origin`: how far the window actually moved (px), incl. keeping it on the canvas.
   * In Snap this turns Follow off and returns the recomputed panes.
   */
  resize(width: number, height: number, shift?: { x: number; y: number }): WindowState & { origin?: { x: number; y: number } };
  /** A resize drag starts / ends: the main thread remembers the window's start position. */
  resizeStart(): void;
  resizeEnd(): void;
  /** Forgets the current placement's size and applies its default. */
  resetSize(): WindowState;
  /** Snap: the Snags/Settings column opened or closed; widens the window when there's room. */
  setSnapSide(open: boolean): WindowState;
  /** Snap: one pane (Overlay / Difference) or two (Side by side). Re-snaps when it changes. */
  setSnapPanes(single: boolean): WindowState;
  /** Float · Dock right · Snap to screen. Returns the placement actually applied. */
  setPlacement(mode: Placement): WindowState;
  setFollow(on: boolean): WindowState;
  /** Snap again to the selected screen (e.g. after moving the window). */
  resnap(): WindowState;
  /** Saves nothing: the UI stores the offset in defaults; this applies it and re-snaps. */
  setSnapOffset(offset: Offset): WindowState;
  openExternal(url: string): void;
  notify(message: string, error?: boolean): void;
}

export type RpcName = keyof Rpc;
export type RpcRequest = { type: 'rpc'; id: number; method: RpcName; args: unknown[] };
export type RpcReply = { type: 'rpc-reply'; id: number; ok: true; value: unknown } | { type: 'rpc-reply'; id: number; ok: false; error: string };
