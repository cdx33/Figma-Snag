# Figma Snag

A private Figma plugin for design QA. Select an element in a design, compare its screen with a screenshot of the real build, and log "snags" that carry the element's spec. Export them as a ZIP that Claude (or a person) can read.

- **Compare**: the selected element's screen is shown with the element outlined, next to, over (with an opacity slider) or as a difference against an iOS or Android build screenshot. Nudge, scale and "Skip status bar" settings are saved per screen and platform. An inspector shows the element's path, type, node id and spec, with copy buttons.
- **Snags**: description, severity P1/P2/P3, platform, an optional "Expected" value built from the spec, an optional measured colour picked from the build (with ΔE2000 against the design colour). Optionally posted as a Figma comment.
- **Export for Claude**: `README.md`, `snags.md`, `data.json` (`figma-snag-export@1`) and, optionally, `images/SNAG-n.png`.

The plugin never adds layers to your document. Snags are stored on this computer by default. If you pick "Hidden in the Figma file" in Settings, they are stored as invisible plugin data in the file instead.

## Install (Figma desktop app)

The built plugin is committed in `dist/`, so you don't need Node to install it.

1. Clone or download this repository.
2. Open the **Figma desktop app** and open any design file.
3. From the main menu, choose **Plugins → Development → Import plugin from manifest…**
4. Select `dist/manifest.json` in this repository.
5. Run it from **Plugins → Development → Figma Snag**.

Development plugins only run in the desktop app, for the person who imported them. Each teammate imports the manifest once. The manifest's `id` is a placeholder; it's enough for a development plugin. If you ever publish the plugin privately to your organisation, Figma will give you a real id to replace it with.

## Build from source

```bash
npm install
npm run build      # → dist/manifest.json, dist/code.js, dist/ui.html
npm test           # unit tests (vitest)
npm run typecheck
npm run watch      # rebuild on change; re-run the plugin in Figma to reload it
```

Commit the rebuilt `dist/` along with your source changes.

## Using it

**Compare.** Select any layer inside a top-level frame. Choose iOS or Android, then drop, paste (⌘V / Ctrl+V) or choose a build screenshot. Shortcuts:

| Key | Action |
| --- | --- |
| ← ↑ → ↓ | Move screenshot 1 px (Shift: 10 px) |
| + / − | Scale screenshot |
| F | Fit width |
| S | Skip status bar (iOS 47 pt, Android 24 dp) |
| 1 / 2 / 3 | Side by side / Overlay / Difference |
| N | Add snag |
| Esc | Cancel colour pick, close a sheet |

Screenshots are scaled down to 2× the frame width and stored as WebP (or JPEG if WebP isn't available) in plugin storage on this computer. They are never stored in the file. Figma gives each plugin about 5 MB, which is enough for roughly 20 screens. The used space is shown under the viewer and in Settings. When storage is nearly full, "Remove oldest screenshots" lists the stored screenshots, oldest first.

**Measured colour.** In the snag form, choose "Pick on build…" and click the build screenshot. The plugin takes the median of a 3×3 sample and compares it with the element's colour: the text colour, the icon's fill or stroke, or the container's background. A ΔE of 2.3 or less counts as a match. For very small elements (under 8 px, or text under 12 px) the result is marked "approx.".

**Figma comments (optional).** In Figma, go to **Settings → Security → Personal access tokens** and create a token with the **`file_comments:write`** scope. Paste it in the plugin's Settings tab. The token is stored only in plugin storage on this computer. Then tick "Also post as Figma comment" when you add a snag. The comment is pinned to the screen at the element's centre:

```
[SNAG-3 · P2 · Android] Button label is too light
Element: Login › Form › Sign in › Label (TEXT)
Expected: Inter Semi Bold 17/22, #1C1C1E (color/text/primary)
Measured: #55555A (ΔE 18.4)
```

**Storage.** In Settings, "This computer" keeps snags in plugin storage, per file key. "Hidden in the Figma file" stores them as plugin data in the document, so anyone who opens the file with Figma Snag sees them. When you switch, the plugin offers to move existing snags. If an id already exists in the destination, the moved snag is renumbered.

## Project layout

```
manifest.json         plugin manifest (copied to dist/)
build.mjs             esbuild: code.js + a single inlined ui.html
src/shared/           pure logic, unit-tested: spec extraction, colour/ΔE, ids, storage, comments, export, geometry
src/code/main.ts      plugin main thread: selection, frame export, storage, navigation
src/ui/               plugin UI (plain TypeScript, no framework; JSZip for the export)
tests/                vitest unit tests
```

## Permissions

- `documentAccess: dynamic-page`: pages are loaded on demand, and all lookups are async.
- `enablePrivatePluginApi`: needed for `figma.fileKey`, which is used for comments, node links and per-file storage.
- `permissions: ["currentuser"]`: records the author's name on each snag.
- `networkAccess: https://api.figma.com`: used only to post comments, and only when you enable it.
