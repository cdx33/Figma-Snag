// A fake Figma app for UI tests. The REAL dist/code.js runs against this `figma` global;
// the REAL dist/ui.html runs in a cross-origin iframe, inside a fake plugin window
// (40 px title bar + 1 px border) floating over a fake canvas — the same layout as Figma.
//
// Config comes from window.__HARNESS (set by harness.ts before this script runs).
(() => {
  const cfg = Object.assign({
    pageW: 1600, pageH: 1100, panelW: 240, // right properties panel; the canvas is the rest
    zoom: 1, frame: { x: 100, y: 120 }, framePx: null, // framePx: where the frame sits on screen
    seed: {}, select: '1:4', canvasEdge: 'clip', // 'clip': window can extend under the panel; 'cap': Figma caps it
    titleBar: 40, border: 1,
    frameSize: null, // { w, h }: the Login frame's size (default 375×812); children scale with it
  }, window.__HARNESS || {});

  const canvasW = cfg.pageW - cfg.panelW, canvasH = cfg.pageH;
  const vp = { x: 0, y: 0, zoom: cfg.zoom };
  if (cfg.framePx) {
    vp.x = cfg.frame.x - cfg.framePx.x / cfg.zoom;
    vp.y = cfg.frame.y - cfg.framePx.y / cfg.zoom;
  }
  const toPx = (c) => ({ x: (c.x - vp.x) * vp.zoom, y: (c.y - vp.y) * vp.zoom });
  const toCanvas = (p) => ({ x: p.x / vp.zoom + vp.x, y: p.y / vp.zoom + vp.y });

  // ---------- document ----------
  const listeners = {};
  const emit = (ev, arg) => (listeners[ev] || []).slice().forEach((f) => f(arg));
  const pluginData = new Map();
  const nodes = new Map();
  const root = {
    id: '0:0', type: 'DOCUMENT', name: 'Shop App', parent: null,
    getPluginData: (k) => pluginData.get(k) || '',
    setPluginData: (k, v) => (v ? pluginData.set(k, v) : pluginData.delete(k)),
    getPluginDataKeys: () => [...pluginData.keys()],
  };
  let selection = [];
  const page = {
    id: '0:1', type: 'PAGE', name: 'Page 1', parent: root,
    get selection() { return selection; },
    set selection(v) { selection = v; setTimeout(() => emit('selectionchange'), 0); },
    on() {}, off() {},
  };
  const FW = cfg.frameSize ? cfg.frameSize.w : 375, FH = cfg.frameSize ? cfg.frameSize.h : 812;
  const K = FW / 375; // child layers keep their place relative to the frame
  function drawScreen(x, w, h, tint) {
    x.fillStyle = '#ffffff'; x.fillRect(0, 0, w, h);
    x.fillStyle = tint; x.fillRect(0, 0, w, h * 0.11);
    x.fillStyle = '#1c1c1e'; x.font = `${w / 14}px sans-serif`; x.fillText('Sign in', w * 0.08, h * 0.22);
    x.fillStyle = '#e9e9ee'; for (let i = 0; i < 3; i++) x.fillRect(w * 0.08, h * (0.3 + i * 0.1), w * 0.84, h * 0.06);
    x.fillStyle = '#0d99ff'; x.fillRect(w * 0.08, h * 0.7, w * 0.84, h * 0.07);
    x.fillStyle = '#ffffff'; x.font = `600 ${w / 22}px sans-serif`; x.fillText('Sign in', w * 0.42, h * 0.745);
  }
  window.__drawScreen = drawScreen;
  async function png(w, h, draw) {
    const c = new OffscreenCanvas(w, h); draw(c.getContext('2d'), w, h);
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  }
  function node(id, type, name, parent, rel0, props = {}) {
    const rel = parent && parent.type !== 'PAGE' ? { x: rel0.x * K, y: rel0.y * K, width: rel0.width * K, height: rel0.height * K } : rel0;
    const n = {
      id, type, name, parent, visible: true, removed: false, width: rel.width, height: rel.height, children: [],
      get absoluteBoundingBox() { const p = parent && parent.absoluteBoundingBox; return { x: (p ? p.x : cfg.frame.x) + rel.x, y: (p ? p.y : cfg.frame.y) + rel.y, width: rel.width, height: rel.height }; },
      get absoluteRenderBounds() { return this.absoluteBoundingBox; },
      async exportAsync(o) { const s = (o && o.constraint && o.constraint.value) || 1; return png(Math.round(FW * s), Math.round(FH * s), (x, w, h) => drawScreen(x, w, h, '#f2f2f7')); },
      ...props,
    };
    if (parent && parent.children) parent.children.push(n);
    nodes.set(id, n);
    return n;
  }
  const solid = (r, g, b) => [{ type: 'SOLID', visible: true, opacity: 1, color: { r, g, b } }];
  const frameNode = node('1:2', 'FRAME', 'Login', page, { x: 0, y: 0, width: FW, height: FH }, { fills: solid(1, 1, 1), strokes: [], layoutMode: 'NONE' });
  page.children = [frameNode];
  const content = node('1:3', 'FRAME', 'Content', frameNode, { x: 0, y: 500, width: FW, height: 160 }, { fills: [], strokes: [], layoutMode: 'VERTICAL', paddingTop: 16, paddingRight: 30, paddingBottom: 16, paddingLeft: 30, itemSpacing: 12 });
  const button = node('1:4', 'FRAME', 'Sign in button', content, { x: 30, y: 68, width: 315, height: 56 }, { fills: solid(0.05, 0.6, 1), strokes: [], cornerRadius: 12, layoutMode: 'HORIZONTAL', paddingTop: 17, paddingBottom: 17, paddingLeft: 24, paddingRight: 24 });
  node('1:5', 'TEXT', 'Label', button, { x: 120, y: 17, width: 75, height: 22 }, {
    fills: solid(1, 1, 1), strokes: [], fontName: { family: 'Inter', style: 'Semi Bold' }, fontSize: 17,
    lineHeight: { unit: 'PIXELS', value: 22 }, letterSpacing: { unit: 'PIXELS', value: 0 }, textCase: 'ORIGINAL', characters: 'Sign in',
  });
  nodes.set(root.id, root); nodes.set(page.id, page);

  // ---------- canvas drawing (so screenshots show what Snap lines up with) ----------
  const canvasEl = document.getElementById('canvas');
  const frameEl = document.createElement('canvas');
  frameEl.id = 'frame';
  canvasEl.append(frameEl);
  function drawCanvas() {
    const p = toPx(cfg.frame);
    const w = FW * vp.zoom, h = FH * vp.zoom;
    Object.assign(frameEl.style, { left: `${p.x}px`, top: `${p.y}px`, width: `${w}px`, height: `${h}px` });
    frameEl.width = Math.round(w * devicePixelRatio); frameEl.height = Math.round(h * devicePixelRatio);
    drawScreen(frameEl.getContext('2d'), frameEl.width, frameEl.height, '#f2f2f7');
  }

  // ---------- plugin window ----------
  const winEl = document.getElementById('win');
  const iframe = document.getElementById('plugin');
  const win = { pos: { x: 0, y: 0 }, w: 380, h: 640 }; // pos: canvas units (outer top-left)
  function layoutWin() {
    const p = toPx(win.pos);
    Object.assign(winEl.style, { left: `${p.x}px`, top: `${p.y}px`, display: 'block' });
    iframe.style.width = `${win.w}px`;
    iframe.style.height = `${win.h}px`;
  }
  const calls = [];
  const storage = new Map(Object.entries(JSON.parse(JSON.stringify(cfg.seed))));

  window.figma = {
    fileKey: 'KEY', root, currentUser: { name: 'Sam' },
    get currentPage() { return page; },
    async setCurrentPageAsync() {},
    on(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    async getNodeByIdAsync(id) { return nodes.get(id) || null; },
    async getStyleByIdAsync() { return null; },
    variables: { async getVariableByIdAsync() { return null; } },
    viewport: {
      get bounds() { return { x: vp.x, y: vp.y, width: canvasW / vp.zoom, height: canvasH / vp.zoom }; },
      get zoom() { return vp.zoom; },
      scrollAndZoomIntoView() {},
    },
    clientStorage: {
      // Wait for the seeded build screenshot (made asynchronously), so the plugin never reads storage before it's there.
      async getAsync(k) { await window.__shotReady; const v = storage.get(k); return v === undefined ? undefined : structuredClone(v); },
      async setAsync(k, v) { storage.set(k, structuredClone(v)); },
      async deleteAsync(k) { storage.delete(k); },
    },
    notify(m) { calls.push(['notify', m]); },
    openExternal(u) { calls.push(['openExternal', u]); },
    showUI(_html, o) {
      win.w = o.width; win.h = o.height;
      // Figma opens plugin windows at the top right of the canvas, next to the properties panel.
      win.pos = o.position || toCanvas({ x: canvasW - (o.width + 2 * cfg.border) - 8, y: 64 });
      layoutWin();
      iframe.src = 'http://plugin.test/ui.html';
    },
    ui: {
      onmessage: null,
      postMessage(msg) { iframe.contentWindow && iframe.contentWindow.postMessage({ pluginMessage: msg }, '*'); },
      resize(w, h) {
        calls.push(['resize', w, h]);
        if (cfg.canvasEdge === 'cap') {
          // Figma keeps the window inside the canvas: growth past the right/bottom edge is capped.
          const p = toPx(win.pos);
          w = Math.min(w, Math.floor(canvasW - p.x - 2 * cfg.border));
          h = Math.min(h, Math.floor(canvasH - p.y - cfg.titleBar - cfg.border));
        }
        win.w = Math.round(w); win.h = Math.round(h);
        layoutWin();
      },
      reposition(x, y) { calls.push(['reposition', x, y]); win.pos = { x, y }; layoutWin(); },
      getPosition() {
        const p = toPx(win.pos);
        return { windowSpace: { x: p.x, y: p.y }, canvasSpace: { x: win.pos.x, y: win.pos.y } };
      },
    },
  };
  window.__html__ = '';
  window.addEventListener('message', (e) => {
    if (e.source !== iframe.contentWindow) return;
    const m = e.data && e.data.pluginMessage;
    if (m !== undefined && typeof figma.ui.onmessage === 'function') figma.ui.onmessage(m);
  });

  // ---------- test API ----------
  window.__fig = {
    calls, storage,
    get: (k) => storage.get(k),
    select(id) { figma.currentPage.selection = id ? [nodes.get(id)] : []; },
    win: () => { const r = iframe.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height, canvas: { ...win.pos } }; },
    framePx: () => { const p = toPx(cfg.frame); return { x: p.x, y: p.y, width: FW * vp.zoom, height: FH * vp.zoom }; },
    canvas: { width: canvasW, height: canvasH },
    zoom: () => vp.zoom,
    /**
     * Zoom the canvas like ⌘+/⌘− around a screen point (default: the frame's top-left, so
     * the frame grows/shrinks in place). Plugin windows keep their screen position, like
     * Figma's: their canvas position changes.
     */
    setZoom(z, anchorPx) {
      const a = anchorPx || toPx(cfg.frame);
      const at = toCanvas(a);
      const winPx = toPx(win.pos);
      vp.zoom = z;
      vp.x = at.x - a.x / z;
      vp.y = at.y - a.y / z;
      win.pos = toCanvas(winPx);
      drawCanvas();
      layoutWin();
    },
  };
  if (cfg.select) selection = [nodes.get(cfg.select)];
  if (cfg.withShot) {
    // A build screenshot for iOS: like the design, with the button a little lighter.
    window.__shotReady = png(Math.round(FW * 2), Math.round(FH * 2), (x, w, h) => { drawScreen(x, w, h, '#dfe3ff'); x.fillStyle = 'rgba(255,255,255,.25)'; x.fillRect(w * 0.08, h * 0.7, w * 0.84, h * 0.07); })
      .then((bytes) => {
        storage.set('shot:KEY:1:2:ios', { bytes, mime: 'image/png', width: Math.round(FW * 2), height: Math.round(FH * 2) });
        storage.set('shot-index', [{ key: 'shot:KEY:1:2:ios', bytes: bytes.length, createdAt: new Date().toISOString(), frameName: 'Login', fileName: 'Shop App', platform: 'ios' }]);
      });
  }
  drawCanvas();
})();
