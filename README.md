# Figma Snag

A private Figma plugin for design QA. Select an element in a design, compare its screen with a screenshot of the real build, and log "snags" that carry the element's spec. Export them as a ZIP that Claude (or a person) can read.

- **Compare**: the selected element's screen is shown with the element outlined, next to, over (with an opacity slider) or as a difference against an iOS or Android build screenshot. Alignment (nudge, scale, "Skip status bar") lives under "Adjust alignment" and is saved per screen and platform.
- **Selected element bar**: pinned under the header (in Snap, at the top of the Snags/Settings column). It shows `screen › … › element`, the node type and size. Click it for the full path, node id and spec, with copy buttons.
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
npm run test:ui    # UI harness (Playwright): builds, then checks every width × placement
npm run typecheck
npm run watch      # rebuild on change; re-run the plugin in Figma to reload it
```

Commit the rebuilt `dist/` along with your source changes.

**UI harness.** `tests/ui/` runs the real `dist/ui.html` in a cross-origin iframe inside a fake Figma page (a canvas with a frame, a properties panel, a plugin window with a 40 px title bar). The real `dist/code.js` runs against a fake `figma` API (`tests/ui/fake-figma.js`). At widths 320, 360, 400, 480, 640 and 900, in Float, Dock and Snap, it checks:
- header controls, the ? popover and the placement switch;
- Settings, tabs, Add snag, the ⋯ menu and Export;
- Compare modes and Adjust alignment;
- drag to align (`align.pw.ts`): dragging moves the build screenshot, a click doesn't (and still picks a colour), Shift locks the axis, edges snap (not with Ctrl), corner handles and Ctrl+scroll scale, double-click / Reset / Ctrl+Z, the alignment persists after a reload, Side by side shows the same shift, in Float, Dock and Snap;
- the live comment preview in Add snag (`commentPreview.pw.ts`);
- resizing in all 8 directions, and Snap alignment.

Screenshots go to `docs/ui-review/`. The first time on a new machine, run `npx playwright install chromium`.

## Using it

The header is the same in every window placement (Float, Dock right, Snap to screen) and always 68 px tall, in two rows:

```
Row 1: [Compare | Snags 3]            (Follow ◯ in Snap)  [▭ ⇥ ⧉]  [⚙]
Row 2: [iOS | Android]  (in Snap: [◫ ◩ Δ] opacity ↻ ◎ ⇆)   [?]  [+ Snag]
```

Below it is the selected-element bar (Float and Dock), then the content. ⚙ opens Settings in the content area and stays pressed. Click it again or press Esc to close. When the window is 640 px or wider, the preview sits on the left and details or snags on the right.

**Compare.** Select any layer inside a top-level frame. Pick iOS or Android beside the screenshot actions, then drop, paste (⌘V / Ctrl+V) or choose a build screenshot. Switch between **Side by side**, **Overlay** (with an opacity slider) and **Difference**. Overlay and Difference need a build screenshot: without one they're disabled ("Add a screenshot first"). Each placement (Float, Dock right, Snap) remembers its own view.

**Drag to align** (Overlay and Difference, in Float, Dock right and Snap):
- **Move:** drag the build screenshot. The cursor shows a move hand over it, and a dashed outline with corner handles appears. A press only becomes a drag after 4 px, so a click still works as before (for example "Pick on build…").
- **Shift** while dragging keeps the move horizontal or vertical.
- **Snapping:** when the screenshot's left, right or top edge comes within 4 px of the design's edge, it snaps to it and a pink guide shows. Hold **⌘ / Ctrl** to turn snapping off.
- **Scale:** drag a corner handle (the aspect ratio is kept and the opposite corner stays put), or use ⌘ / Ctrl + scroll (or pinch) to scale at the pointer. Hold **Alt / Option** while dragging to scale from the centre.
- A small readout shows `x · y · scale` while you drag.
- **Double-click** the screenshot to reset (no offset, frame width). **Reset** in Adjust alignment does the same.
- **⌘Z / Ctrl+Z** undoes the last alignment change (moves, scaling, arrow keys, Fit, Reset, Skip status bar) for this screen and platform, as long as the plugin has focus and you're not typing.
- The arrow keys (Shift = 10 px) and + / − still work.
- Alignment is saved per screen and platform and used in every view and placement. Side by side draws the build with the same shift and scale, so pins line up.

**+ Snag** (N) opens a sheet over the lower half of the window, so the preview stays visible. Type the description first. Severity and platform come preset from your defaults. "Details" holds the expected-spec chip and the colour picker. Save with ⌘↵ / Ctrl+↵ and close with Esc.

| Severity | Colour | Use for | In exports and comments |
| --- | --- | --- | --- |
| Broken | red | It doesn't work, or shows the wrong content | `Broken (P1)` |
| Off-design | amber | It's visibly different from Figma | `Off-design (P2)` |
| Polish | blue | A small detail | `Polish (P3)` |

Stored data still uses `P1/P2/P3`, so snags from v1 work as they are.

**Snags tab.** Snags are grouped by screen and filtered with compact chips (status, platform, severity, screen). Click a card to select its element in Figma. The ⋯ menu has Edit, Resolve/Reopen, Open in Figma, Copy link, Post as Figma comment (if it wasn't posted) and Delete. "Export for Claude" opens a small dialog with an "Include images" switch and a size estimate.

**Settings (⚙) → Defaults**, so you don't pick these every time:
- Post every snag as a Figma comment (on/off)
- Details in comments: Full / Short (severity, element, colour only) / None
- Default platform: iOS / Android / Both / Last used
- Default severity
- Attach expected spec automatically (on/off)
- After saving: *Stay on element* (the sheet stays open, cleared, for the next snag on the same element) or *Close form*
- Window placement on open: Float / Dock right / Snap to screen / Remember last
- Storage: where snags live, and the screenshot storage meter with "Remove oldest"

### Window placement

The header has one placement control next to the tabs: icons with tooltips, or a single button with a small menu below 400 px wide. Your last choice is remembered. Settings → Defaults → **Window placement on open** can be Float, Dock right, Snap to screen or Remember last (the default; the first run opens in Float).

- **Float** ▭ (default): a normal window. The size and position are remembered.
- **Dock right** ⇥ (Shift+D): about 380 px wide and as tall as the canvas, at its right edge. Going back to Float restores the previous size and position.
- **Snap to screen** ⧉ (S): the window lies over the selected screen, with the header above the frame. The design pane covers the frame exactly, at the canvas zoom. The build screenshot pane sits directly to its right at the same scale.
  - **Compare views** sit in the header's second row (O / D as elsewhere):
    - **Side by side** ◫: the design pane over the frame, the build pane to its right.
    - **Overlay** ◩ / **Difference** Δ: the build screenshot is drawn on the design pane at the canvas scale and position, with the saved alignment, scale and "Skip status bar". There's no build pane, so the window shrinks to the frame's width (plus the side column) and re-snaps; the design stays exactly over the frame. Overlay adds an opacity slider to the row. Switching back to Side by side grows the window again.
    - **Align** ⇆ opens Adjust alignment (−, +, Fit width, Skip status bar) in all three views; the arrow keys, + / −, F and B work too. The selected element stays outlined.
    - When the row is too narrow, it tightens step by step: icon views, a shorter slider, then ↻ ◎ ⇆ move into a ⋯ menu, "+ Snag" becomes "+", and iOS / Android becomes one toggle button.
  - **Size:** every snap sizes the window to the frame as it is on screen now: twice the frame's width (design + build), plus the side column when it's open, by the frame's height plus the header (once the frame's width in Overlay / Difference, at least 320 px). This covers the first snap, Re-snap ↻, S, a double-click on the grip, and every Follow re-snap. Zoom in and the next snap is bigger; zoom out and it's smaller. No remembered size limits it; only the visible canvas does.
  - **Snags** and **Settings** open as a 320 px column to the right of the build pane, so the design pane stays where it is. The selected-element bar sits at the top of that column. If there's no room on the canvas, the column is drawn over the build pane instead.
  - Frames bigger than the visible canvas are clamped to it. They keep the same scale, and the hidden part scrolls (mouse wheel scrolls both panes together). Near the right edge, the design pane gets narrower so the build pane keeps at least 160 px.
  - **Follow** (Snap only): the plugin checks the canvas view every 100 ms. Once you stop panning or zooming for about 250 ms, it snaps again, so the window grows as you zoom in and shrinks as you zoom out. Selecting another screen re-snaps too. If you drag the window yourself, Follow turns off ("Follow paused"). Re-snap ↻ or turning Follow on lines it up again.
  - When Snap can't be applied, the window stays in Float and tells you why:
    - "Select a screen first."
    - "Zoom in to snap" (the frame is under 120 px wide on screen).
    - "Scroll the screen into view."
    - "This Figma version can't move plugin windows".
    - "Couldn't align exactly — opened beside the screen" (the window didn't land where asked, checked with `figma.ui.getPosition()`).

### Resizing

Drag any edge or corner of the window: 8 px strips on the four edges, 14 px squares in the corners. Hovering an edge shows a thin blue line, and the grip in the bottom-right corner stays visible. Left and top handles resize and move the window together. The drag keeps working when the pointer leaves the window, and the size shows briefly while you drag (hold Alt to also see the shift and the input mode). The minimum is 320×480; a snapped window can be shorter, down to the header plus a 120 px pane.

- Figma keeps plugin windows on the canvas. A window against the right or bottom edge of the canvas therefore grows left or up instead: the plugin moves it while resizing.

- Float and Dock right each remember their own size (`ui-sizes` in clientStorage). Snap doesn't remember a size: it always sizes itself to the frame (a size saved by older versions is dropped).
- **Snap**: resizing zooms both panes to fit the new window. The design and build panes stay the same width, each shows the whole frame centred, and the aspect ratio is kept.
  - The panes no longer line up with the canvas. A small hint says "Resized — press S or ↻ to re-snap", and Follow turns off.
  - The next snap (S, ↻, a double-click on the grip, or turning Follow on) fits the frame again. If Follow was on before you resized, it comes back on.
- **Double-click the grip**: in Snap, re-snap; in Float and Dock right, reset the size.

**How Snap lines up (offsets).** Every position is computed in canvas units, which is what `figma.ui.reposition()` and `figma.ui.getPosition().canvasSpace` use. Converting with `figma.viewport.bounds` and `zoom` that way means Figma's toolbar and side panels don't matter. Only the plugin window's own chrome sits between the window's position and the iframe, and plugin code can't measure it, so it uses documented defaults (in `src/shared/placement.ts`):

| Offset | Default | Meaning |
| --- | --- | --- |
| Title bar | 40 px | Figma's plugin-window header above the iframe (UI3) |
| Border | 1 px | Window border on each side |
| Header | 68 px | Figma Snag's own header, the same in every placement (`HEADER_H`) |

The window goes at `frame − (border, titleBar + header) / zoom`. If the design pane is a few pixels off on your machine (another Figma version or OS scaling), open **Fine-tune ◎** in Snap and nudge it with the arrow keys (Shift = 5 px) until the edges line up. The correction is saved for this computer, and you can reset it in Settings.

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
| B | Skip status bar (iOS 47 pt, Android 24 dp) |
| Drag | Move screenshot (Overlay / Difference; Shift: straight; ⌘ / Ctrl: no snapping) |
| Drag a corner | Scale screenshot (Alt / Option: from the centre) |
| ⌘ / Ctrl + scroll | Scale screenshot at the pointer |
| Double-click | Reset alignment |
| ⌘Z / Ctrl+Z | Undo the last alignment change |
| S | Snap to screen (again: Float; after resizing a snapped window: re-snap) |
| Shift+D | Dock right (again: Float) |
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

The comment is pinned to the screen at the element's centre. Figma comments are plain text, so it's laid out to scan: your text first, a separator, then short labelled lines, with the `SNAG-n` id last (it's how comments are matched to snags):

```
Price is black in the app — should be Cherry Cocoa.

──────────
Off-design · Android
Price (text)
Product info › Price row
Font: Gotham Medium 14 / 16.8 · letter spacing 1
Colour: #542338 (Cherry Cocoa)
Size: 120 × 17
App shows: #000000 (ΔE 32)
SNAG-12
```

- Line 1 of the details is the severity in words and the platform. Then the element's name and type (text, icon, container or image), then its layer path below the screen. Paths over about 60 characters are shortened in the middle.
- The spec lines depend on the type, and only lines with a value are shown:
  - text: Font, Colour, Size;
  - icon: Size, Colour (fill), Stroke (with width);
  - container: Size, Background, Radius, Padding, Gap;
  - image: Size, Radius.
- When the snag has an attached Expected, these lines are the expected values. Otherwise they're the element's design values, under a "Design:" line, so nobody reads them as a confirmed target.
- "App shows" is the colour measured on the build, if any.
- **Settings → Defaults → Details in comments:**
  - **Full** (above);
  - **Short** (severity, element and colour only);
  - **None** (your text and the `SNAG-n` id).
- Add snag has a collapsible **Comment preview** with the exact text, updated as you type.
- `snags.md` in the Claude export uses the same lines (always Full, with the full path).

After saving, a toast confirms "Posted as a Figma comment ✓" or gives the reason it failed, with **Retry**. You can also post a snag later from its ⋯ menu.

**Storage.** In Settings, "This computer" keeps snags in plugin storage, per file key. "Hidden in the Figma file" stores them as plugin data in the document, so anyone who opens the file with Figma Snag sees them. When you switch, the plugin offers to move existing snags. If an id already exists in the destination, the moved snag is renumbered.

## Project layout

```
manifest.json         plugin manifest (copied to dist/)
build.mjs             esbuild: code.js + a single inlined ui.html
src/shared/           pure logic, unit-tested: spec, colour/ΔE, ids, storage (+ migration), severity, settings defaults,
                      readable comments + Figma REST calls (comments, token test), export, geometry, layout,
                      drag-to-align maths and undo (alignDrag.ts)
src/code/main.ts      plugin main thread: selection, frame export, storage, navigation
src/code/placement.ts window manager: Float / Dock right / Snap to screen, Follow, Float/Dock sizes
src/ui/               plugin UI (plain TypeScript, no framework; JSZip for the export)
tests/                vitest unit tests
```

## Permissions

- `documentAccess: dynamic-page`: pages are loaded on demand, and all lookups are async.
- `enablePrivatePluginApi`: needed for `figma.fileKey`, which is used for comments, node links and per-file storage.
- `permissions: ["currentuser"]`: records the author's name on each snag.
- `networkAccess: https://api.figma.com`: used only to test your token and post comments, and only when you use them.
