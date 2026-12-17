import type { NameResolver, PaintLike, SpecNode } from '../src/shared/spec';
import type { KeyValueStore, PluginDataHost } from '../src/shared/store';
import type { Snag } from '../src/shared/types';

export const MIXED = Symbol('mixed');

export const solid = (r: number, g: number, b: number, extra: Partial<PaintLike> = {}): PaintLike => ({ type: 'SOLID', color: { r, g, b }, ...extra });

export const names: NameResolver = {
  async styleName(id) {
    return ({ 'S:text': 'Body/Strong', 'S:fill': 'Surface/Card', 'S:icon': 'Icon/Primary' } as Record<string, string>)[id];
  },
  async variableName(id) {
    return ({ 'V:primary': 'color/text/primary', 'V:border': 'color/border' } as Record<string, string>)[id];
  },
};

export function node(p: Partial<SpecNode> & { type: string }): SpecNode {
  return { name: p.type.toLowerCase(), width: 100, height: 40, ...p };
}

export class MemoryKV implements KeyValueStore {
  data = new Map<string, unknown>();
  async getAsync(k: string) {
    const v = this.data.get(k);
    return v === undefined ? undefined : structuredClone(v);
  }
  async setAsync(k: string, v: unknown) {
    this.data.set(k, structuredClone(v));
  }
  async deleteAsync(k: string) {
    this.data.delete(k);
  }
}

export class MemoryRoot implements PluginDataHost {
  data = new Map<string, string>();
  getPluginData(k: string) {
    return this.data.get(k) ?? '';
  }
  setPluginData(k: string, v: string) {
    if (v === '') this.data.delete(k);
    else this.data.set(k, v);
  }
  getPluginDataKeys() {
    return [...this.data.keys()];
  }
}

export function makeSnag(over: Partial<Snag> = {}): Snag {
  return {
    id: 'SNAG-1',
    screen: { name: 'Login', nodeId: '1:2' },
    element: {
      path: 'Login › Form › Sign in › Label',
      type: 'TEXT',
      nodeId: '1:20',
      spec: {
        kind: 'text', width: 60, height: 22, fontFamily: 'Inter', fontStyle: 'Semi Bold', fontSize: 17,
        lineHeight: '22', letterSpacing: '0', textCase: 'Original', color: { hex: '#1C1C1E', variable: 'color/text/primary' },
      },
    },
    text: 'Label is too light',
    severity: 'P2',
    platform: 'android',
    box: { x: 100, y: 400, width: 60, height: 22 },
    author: 'Sam',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-01T10:00:00.000Z',
    status: 'open',
    ...over,
  };
}
