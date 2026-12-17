import { snagDetails } from './comment';
import { severityLabel } from './severity';
import { PLATFORM_LABEL, type Snag } from './types';

export const EXPORT_SCHEMA = 'figma-snag-export@1';

export interface ExportContext {
  fileKey?: string;
  fileName: string;
  exportedAt: string; // ISO
  /** Snag ids that have images/SNAG-n.png in the archive. */
  imageIds?: ReadonlySet<string>;
}

export function figmaNodeLink(fileKey: string | undefined, nodeId: string): string | null {
  if (!fileKey) return null;
  return `https://www.figma.com/design/${fileKey}/?node-id=${encodeURIComponent(nodeId.replace(/:/g, '-'))}`;
}

const SEVERITY_ORDER = { P1: 0, P2: 1, P3: 2 } as const;

function groupByScreen(snags: readonly Snag[]) {
  const groups = new Map<string, { name: string; nodeId: string; snags: Snag[] }>();
  for (const s of snags) {
    const g = groups.get(s.screen.nodeId) ?? { name: s.screen.name, nodeId: s.screen.nodeId, snags: [] };
    g.snags.push(s);
    groups.set(s.screen.nodeId, g);
  }
  const list = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name));
  for (const g of list) {
    g.snags.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.id.localeCompare(b.id, 'en', { numeric: true }));
  }
  return list;
}

export function buildDataJson(snags: readonly Snag[], ctx: ExportContext) {
  const link = (id: string) => figmaNodeLink(ctx.fileKey, id);
  return {
    schema: EXPORT_SCHEMA,
    exportedAt: ctx.exportedAt,
    file: { key: ctx.fileKey ?? null, name: ctx.fileName },
    counts: {
      total: snags.length,
      open: snags.filter((s) => s.status === 'open').length,
      resolved: snags.filter((s) => s.status === 'resolved').length,
    },
    screens: groupByScreen(snags).map((g) => ({
      name: g.name,
      nodeId: g.nodeId,
      link: link(g.nodeId),
      snagIds: g.snags.map((s) => s.id),
    })),
    snags: groupByScreen(snags).flatMap((g) => g.snags).map((s) => ({
      id: s.id,
      status: s.status,
      severity: s.severity,
      severityLabel: severityLabel(s.severity),
      platform: s.platform,
      description: s.text,
      screen: { name: s.screen.name, nodeId: s.screen.nodeId, link: link(s.screen.nodeId) },
      element: { ...s.element, link: link(s.element.nodeId) },
      expected: s.expected ?? null,
      measured: s.measured ?? null,
      box: s.box,
      author: s.author,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      image: ctx.imageIds?.has(s.id) ? `images/${s.id}.png` : null,
    })),
  };
}

export function buildSnagsMarkdown(snags: readonly Snag[], ctx: ExportContext): string {
  const out: string[] = [`# Snags — ${ctx.fileName}`, ''];
  const open = snags.filter((s) => s.status === 'open').length;
  out.push(`${snags.length} snags (${open} open, ${snags.length - open} resolved). Exported ${ctx.exportedAt}.`, '');
  for (const g of groupByScreen(snags)) {
    const screenLink = figmaNodeLink(ctx.fileKey, g.nodeId);
    out.push(`## ${g.name}`, '', `Screen node: \`${g.nodeId}\`${screenLink ? ` — ${screenLink}` : ''}`, '');
    for (const s of g.snags) {
      out.push(`### ${s.id} · ${severityLabel(s.severity)} · ${PLATFORM_LABEL[s.platform]} · ${s.status}`, '');
      out.push(s.text, '');
      const d = snagDetails(s, 'full');
      const link = figmaNodeLink(ctx.fileKey, s.element.nodeId);
      out.push(`- ${d.severityLine}`);
      out.push(`- Element: ${d.elementLine} · ${s.element.type} · node \`${s.element.nodeId}\``);
      out.push(`- Path: ${s.element.path}`);
      if (link) out.push(`- Figma: ${link}`);
      if (d.specLines.length) {
        // Design values unless the reviewer attached them as the expected result.
        if (d.specLines.length === 1 && d.specLines[0].startsWith('Expected: ')) out.push(`- ${d.specLines[0]}`);
        else {
          out.push(d.specHeader ? '- Design (from Figma, not confirmed as the target):' : '- Expected:');
          for (const l of d.specLines) out.push(`  - ${l}`);
        }
      }
      if (d.measuredLine) out.push(`- ${d.measuredLine}`);
      out.push(`- Status: ${s.status}`);
      out.push(`- Reported by ${s.author || 'unknown'} on ${s.createdAt}`);
      if (ctx.imageIds?.has(s.id)) out.push(`- Image: images/${s.id}.png`);
      out.push('');
    }
  }
  if (!snags.length) out.push('No snags.', '');
  return out.join('\n');
}

export function buildReadme(ctx: ExportContext, hasImages: boolean): string {
  return `# Figma Snag export

Design QA findings ("snags") recorded against the Figma file "${ctx.fileName}"${ctx.fileKey ? ` (file key \`${ctx.fileKey}\`)` : ''}, exported ${ctx.exportedAt}. Each snag describes a difference between the design and a build of the app, tied to one element of one screen.

## Files

- \`snags.md\` — the snags in readable form, grouped by screen. Each snag has the reviewer's text, then short labelled lines: severity and platform, the element (name and spec kind), its layer path, the spec lines for its type (Font / Colour / Size for text; Size / Colour / Stroke for icons; Size / Background / Radius / Padding / Gap for containers; Size / Radius for images) under "Expected" when the reviewer attached them, otherwise under "Design" (the Figma values, not a confirmed target), and "App shows" for a colour measured on the build. Figma comments use the same lines and end with the \`SNAG-n\` id.
- \`data.json\` — the same data, machine-readable. Schema id: \`${EXPORT_SCHEMA}\`.${hasImages ? `
- \`images/SNAG-n.png\` — the design around the element (left) beside the same region of the build screenshot (right) when one exists. The element is outlined.` : ''}

## Fields

- \`id\` — \`SNAG-n\`, numbered per Figma file. Numbers are never reused.
- \`severity\` — \`P1\` Broken: doesn't work or shows the wrong content; \`P2\` Off-design: visibly different from Figma; \`P3\` Polish: a small detail. \`severityLabel\` is the readable form, e.g. "Broken (P1)".
- \`platform\` — \`ios\`, \`android\` or \`both\`: where the problem was seen.
- \`status\` — \`open\` (still to fix) or \`resolved\`.
- \`description\` — the reviewer's description of the problem.
- \`screen\` — the top-level Figma frame the element is on (\`name\`, \`nodeId\`, \`link\`).
- \`element\` — the design element: \`path\` (layer names from the screen down, joined with " › "), \`type\` (Figma node type), \`nodeId\`, \`link\`, and \`spec\` (the design values at the time the snag was recorded).
- \`element.spec.kind\` — \`text\` (font family/style/size, line height, letter spacing, case, colour, text style), \`icon\` (size, fill, stroke, stroke width), \`container\` (size, background, corner radius, border, auto-layout padding/gap) or \`image\` (size, corner radius). Sizes are in design px; colours are \`#RRGGBB\` with optional opacity and style/variable names.
- \`expected\` — optional; the design value the reviewer attached as the expected result.
- \`measured\` — optional; a colour sampled from the build screenshot: \`hex\`, \`deltaE\` (CIEDE2000 difference from the element's design colour; ≤ 2.3 is hard to see), \`approx\` (true when the element is very small, so the sample may include neighbouring pixels).
- \`box\` — the element's bounds relative to the screen's top-left, in design px.
- \`author\`, \`createdAt\`, \`updatedAt\` — who recorded the snag and when (ISO 8601).
- \`image\` — path of the comparison image, or null.
`;
}

export interface ExportFiles {
  'README.md': string;
  'snags.md': string;
  'data.json': string;
}

export function buildExport(snags: readonly Snag[], ctx: ExportContext): ExportFiles {
  return {
    'README.md': buildReadme(ctx, !!ctx.imageIds?.size),
    'snags.md': buildSnagsMarkdown(snags, ctx),
    'data.json': JSON.stringify(buildDataJson(snags, ctx), null, 2),
  };
}

/** Rough archive size before export: text files plus ~150 KB per comparison image. */
export function estimateExportBytes(snags: readonly Snag[], imageCount: number): number {
  const text = JSON.stringify(snags).length * 2.2 + 4000; // json + markdown + readme
  return Math.round(text + imageCount * 150_000);
}

export function exportFileName(fileName: string, date: Date): string {
  const slug = fileName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'file';
  return `figma-snag-${slug}-${date.toISOString().slice(0, 10)}.zip`;
}
