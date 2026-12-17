import JSZip from 'jszip';
import { buildExport, exportFileName } from '../shared/export';
import { cropAround, designToShot, sideBySide } from '../shared/geometry';
import { PLATFORM_LABEL, type Platform, type Snag } from '../shared/types';
import { call } from './rpc';
import { loadAlign, loadShot, shotKey } from './screenshots';
import { state } from './state';

const CAPTION = 22;

function canvasBlob(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed'))), 'image/png'));
}

/** Design crop beside the build crop (if a screenshot exists), element outlined, ≤ 1200 px wide. */
export async function composeSnagImage(snag: Snag, storageKey: string): Promise<Blob | null> {
  const img = await call('frameImage', snag.screen.nodeId).catch(() => null);
  if (!img) return null;
  const { frame, scale } = img;
  const design = await createImageBitmap(new Blob([img.bytes as BlobPart], { type: 'image/png' }));
  const box = snag.box;
  const margin = Math.max(24, (160 - Math.min(box.width, box.height)) / 2);
  const crop = cropAround(box, frame.width, frame.height, margin);

  const platforms: Platform[] = snag.platform === 'both' ? ['ios', 'android'] : [snag.platform];
  let build: { bitmap: ImageBitmap; src: { x: number; y: number; width: number; height: number }; platform: Platform } | null = null;
  for (const p of platforms) {
    const shot = await loadShot(shotKey(storageKey, snag.screen.nodeId, p)).catch(() => null);
    if (!shot) continue;
    const align = await loadAlign(storageKey, snag.screen.nodeId, p);
    build = { bitmap: shot.bitmap, src: designToShot(crop, shot.width, frame.width, align), platform: p };
    break;
  }

  const panel = { width: crop.width * 2, height: crop.height * 2 };
  const layout = sideBySide(build ? [panel, panel] : [panel], 16, 1200);
  const c = document.createElement('canvas');
  c.width = layout.width;
  c.height = layout.height + CAPTION;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.fillStyle = '#333333';
  ctx.font = '12px Inter, system-ui, sans-serif';
  ctx.textBaseline = 'middle';

  const drawPin = (r: { x: number; y: number; width: number; height: number }) => {
    const k = r.width / crop.width;
    const x = r.x + (box.x - crop.x) * k, y = CAPTION + (box.y - crop.y) * k;
    ctx.save();
    ctx.strokeStyle = '#ff3d7f';
    ctx.lineWidth = 2;
    ctx.strokeRect(x - 1, y - 1, box.width * k + 2, box.height * k + 2);
    ctx.fillStyle = '#ff3d7f';
    ctx.beginPath();
    ctx.arc(x + (box.width * k) / 2, y + (box.height * k) / 2, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const d = layout.rects[0];
  ctx.fillText(`${snag.id} · Design`, d.x + 4, CAPTION / 2);
  ctx.drawImage(design, (crop.x - frame.imageBounds.x) * scale, (crop.y - frame.imageBounds.y) * scale, crop.width * scale, crop.height * scale, d.x, CAPTION, d.width, d.height);
  drawPin(d);
  if (build) {
    const b = layout.rects[1];
    ctx.fillText(`Build (${PLATFORM_LABEL[build.platform]})`, b.x + 4, CAPTION / 2);
    ctx.fillStyle = '#eeeeee';
    ctx.fillRect(b.x, CAPTION, b.width, b.height);
    ctx.drawImage(build.bitmap, build.src.x, build.src.y, build.src.width, build.src.height, b.x, CAPTION, b.width, b.height);
    drawPin(b);
  }
  return canvasBlob(c);
}

export async function exportForClaude(snags: Snag[], includeImages: boolean, onProgress: (msg: string) => void): Promise<string> {
  const init = state.init!;
  const zip = new JSZip();
  const imageIds = new Set<string>();
  if (includeImages) {
    let i = 0;
    for (const s of snags) {
      onProgress(`Rendering image ${++i} of ${snags.length}…`);
      const blob = await composeSnagImage(s, init.storageKey).catch(() => null);
      if (blob) {
        zip.file(`images/${s.id}.png`, blob);
        imageIds.add(s.id);
      }
    }
  }
  const files = buildExport(snags, { fileKey: init.fileKey, fileName: init.fileName, exportedAt: new Date().toISOString(), imageIds });
  for (const [name, content] of Object.entries(files)) zip.file(name, content);
  onProgress('Zipping…');
  const blob = await zip.generateAsync({ type: 'blob' });
  const name = exportFileName(init.fileName, new Date());
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
