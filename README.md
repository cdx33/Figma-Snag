# Figma Snag

A private Figma plugin for design QA. Select an element in a design, compare its screen with a screenshot of the real build, and log "snags" that carry the element's spec. Export them as a ZIP that Claude (or a person) can read.

- **Compare**: the selected element's screen is shown with the element outlined, next to, over (with an opacity slider) or as a difference against an iOS or Android build screenshot. Alignment (nudge, scale, "Skip status bar") lives under "Adjust alignment" and is saved per screen and platform.
- **Selected element bar**: always pinned under the header. It shows `screen › … › element`, the node type and size. Click it for the full path, node id and spec, with copy buttons.
- **Snags**: a description, a severity (**Broken**, **Off-design** or **Polish**), a platform, an optional "Expected" value built from the spec, and an optional colour measured on the build (with ΔE2000 against the design colour). Snags can be posted as Figma comments.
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

The window has three bands. At the top: the header (**Compare | Snags**, ⚙ Settings, Dock) and the selected-element bar. In the middle: the content. At the bottom: the **Add snag** button, always in the same place. When the window is 640 px or wider, the preview sits on the left and details or snags on the right.

**Compare.** Select any layer inside a top-level frame. Pick iOS or Android beside the screenshot actions, then drop, paste (⌘V / Ctrl+V) or choose a build screenshot. Switch between **Side by side**, **Overlay** (with an opacity slider) and **Difference**.

**Add snag** (N) opens a sheet over the lower half of the window, so the preview stays visible. Type the description first. Severity and platform come preset from your defaults. "Details" holds the expected-spec chip and the colour picker. Save with ⌘↵ / Ctrl+↵ and close with Esc.

| Severity | Colour | Use for | In exports and comments |
| --- | --- | --- | --- |
| Broken | red | It doesn't work, or shows the wrong content | `Broken (P1)` |
| Off-design | amber | It's visibly different from Figma | `Off-design (P2)` |
| Polish | blue | A small detail | `Polish (P3)` |

Stored data still uses `P1/P2/P3`, so snags from v1 work as they are.

**Snags tab.** Snags are grouped by screen and filtered with compact chips (status, platform, severity, screen). Click a card to select its element in Figma. The ⋯ menu has Edit, Resolve/Reopen, Open in Figma, Copy link, Post as Figma comment (if it wasn't posted) and Delete. "Export for Claude" opens a small dialog with an "Include images" switch and a size estimate.

**Settings (⚙) → Defaults**, so you don't pick these every time:
- Post every snag as a Figma comment (on/off)
- Default platform: iOS / Android / Both / Last used
- Default severity
- Attach expected spec automatically (on/off)
- After saving: *Stay on element* (the sheet stays open, cleared, for the next snag on the same element) or *Close form*
- Storage: where snags live, and the screenshot storage meter with "Remove oldest"

**Window.** Drag the grip in the bottom-right corner to resize (minimum 320×480). The size and position are remembered. **Dock** (⇥) makes the window about 380 px wide and as tall as the canvas, at its right edge. **Float** (⇤) restores the previous size and position. If your Figma version can't move plugin windows, Dock only resizes and tells you to drag the window into place.

### Keyboard

| Key | Action |
| --- | --- |
| N | Add snag |
| ⌘↵ / Ctrl+↵ | Save snag |
| Esc | Close the sheet, menu or Settings; cancel a colour pick |
| 1 / 2 / 3 | Broken / Off-design / Polish (in Add snag, outside the text box) |
| P | Cycle platform (in Add snag) |
| D / O | Difference / Overlay (press again for Side by side) |
| ← ↑ → ↓ | Move screenshot 1 px (Shift: 10 px) |
| + / − | Scale screenshot |
| F | Fit width |
| S | Skip status bar (iOS 47 pt, Android 24 dp) |
| ? | Show the shortcut list |

**Screenshots** are scaled down to 2× the frame width and stored as WebP (or JPEG if WebP isn't available) in plugin storage on this computer. They are never stored in the file. Figma gives each plugin about 5 MB, which is enough for roughly 20 screens.

**Measured colour.** In the Add snag sheet, open "Details" → "Pick on build…" and click the build screenshot. The plugin takes the median of a 3×3 sample and compares it with the element's colour: the text colour, the icon's fill or stroke, or the container's background. A ΔE of 2.3 or less counts as a match. For very small elements (under 8 px, or text under 12 px) the result is marked "approx.".

## Connect Figma comments (token setup)

Posting snags as comments uses the Figma REST API with a personal access token. Settings → **Figma comments** walks you through it, and the same card appears inside Add snag when "Post as Figma comment" is on and no token is saved yet.

1. In Figma, open **Settings** (avatar menu → Settings, or <https://www.figma.com/settings>).
2. Go to **Security → Personal access tokens → Generate new token**.
3. Name it "Figma Snag". Under scopes, set **Comments: write** (`file_comments:write`). Optional: **Current user: read** (`current_user:read`), so the plugin can show who the token belongs to.
4. Copy the token, paste it into the plugin and press **Test**.

**Test** runs two checks:
- `GET /v1/me` → "Connected as <name> ✓". Without `current_user:read` it says "Token works" instead.
- An empty `POST /v1/files/:key/comments`, which posts nothing. Figma answers "message required" only after it has accepted the token, the scope and your access to this file.

Clear errors cover an invalid or expired token, a missing "Comments: write" scope, no access to this file, a file without a file key, and network/CORS failures. The token is saved only if Figma accepts it. It is stored only in plugin storage on this computer (`figma.clientStorage`), never in the file. **Remove token** deletes it.

The comment is pinned to the screen at the element's centre:

```
[SNAG-3 · Off-design (P2) · Android] Button label is too light
Element: Login › Form › Sign in › Label (TEXT)
Expected: Inter Semi Bold 17/22, #1C1C1E (color/text/primary)
Measured: #55555A (ΔE 18.4)
```

After saving, a toast confirms "Posted as a Figma comment ✓" or gives the reason it failed, with **Retry**. You can also post a snag later from its ⋯ menu.

**Storage.** In Settings, "This computer" keeps snags in plugin storage, per file key. "Hidden in the Figma file" stores them as plugin data in the document, so anyone who opens the file with Figma Snag sees them. When you switch, the plugin offers to move existing snags. If an id already exists in the destination, the moved snag is renumbered.

## Project layout

```
manifest.json         plugin manifest (copied to dist/)
build.mjs             esbuild: code.js + a single inlined ui.html
src/shared/           pure logic, unit-tested: spec, colour/ΔE, ids, storage (+ migration), severity, settings defaults,
                      Figma REST calls (comments, token test), export, geometry, layout
src/code/main.ts      plugin main thread: selection, frame export, storage, navigation, window size/dock
src/ui/               plugin UI (plain TypeScript, no framework; JSZip for the export)
tests/                vitest unit tests
```

## Permissions

- `documentAccess: dynamic-page`: pages are loaded on demand, and all lookups are async.
- `enablePrivatePluginApi`: needed for `figma.fileKey`, which is used for comments, node links and per-file storage.
- `permissions: ["currentuser"]`: records the author's name on each snag.
- `networkAccess: https://api.figma.com`: used only to test your token and post comments, and only when you use them.
