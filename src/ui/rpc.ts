import type { MainEvent, Rpc, RpcName, RpcReply } from '../shared/messages';

let seq = 0;
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
const listeners: ((e: MainEvent) => void)[] = [];

export function call<K extends RpcName>(method: K, ...args: Parameters<Rpc[K]>): Promise<ReturnType<Rpc[K]>> {
  const id = ++seq;
  parent.postMessage({ pluginMessage: { type: 'rpc', id, method, args } }, '*');
  return new Promise((resolve, reject) => pending.set(id, { resolve: resolve as (v: unknown) => void, reject }));
}

export function onMainEvent(fn: (e: MainEvent) => void) {
  listeners.push(fn);
}

window.addEventListener('message', (e: MessageEvent) => {
  const msg = e.data?.pluginMessage as MainEvent | RpcReply | undefined;
  if (!msg) return;
  if (msg.type === 'rpc-reply') {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.ok) p.resolve(msg.value);
    else p.reject(new Error(msg.error));
    return;
  }
  for (const l of listeners) l(msg);
});
