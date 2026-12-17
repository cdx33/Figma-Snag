import { compareColors } from '../shared/color';
import { formatCommentMessage } from '../shared/comment';
import { elementName, shortPath } from '../shared/layout';
import { formPreset } from '../shared/settings';
import { SEVERITY, SEVERITIES } from '../shared/severity';
import { isApproxElement, primaryColor, specLine } from '../shared/spec';
import type { ElementSnapshot, Measured, NewSnag, Severity, Snag, SnagPlatform } from '../shared/types';
import { postWithToasts } from './comments';
import { isPicking, startPick } from './compare';
import { clear, disclosure, h, MOD, openSheet, segmented, toast, toggle } from './dom';
import { saveDefaults } from './prefs';
import { call } from './rpc';
import { changed, state } from './state';
import { tokenCard } from './tokenCard';

export function measure(hex: string, element: ElementSnapshot): Measured {
  const c = primaryColor(element.spec);
  const m: Measured = { hex };
  if (c) {
    const cmp = compareColors(hex, c.hex);
    m.deltaE = cmp.deltaE;
    m.against = c.hex;
  }
  if (isApproxElement(element.spec)) m.approx = true;
  return m;
}

function measuredView(m: Measured) {
  const cmp = m.against ? compareColors(m.hex, m.against) : null;
  return h('span', { class: 'row' },
    h('span', { class: 'swatch', style: `background:${m.hex}` }), m.hex,
    m.deltaE !== undefined ? h('span', { class: cmp?.match ? 'ok' : 'warn', title: `ΔE2000 vs design ${m.against}. ≤ 2.3 counts as a match.` },
      `ΔE ${m.deltaE} · ${cmp?.match ? 'match' : 'differs'}`) : h('span', { class: 'muted' }, '(element has no colour to compare)'),
    m.approx ? h('span', { class: 'muted', title: 'The element is very small, so the sample may include neighbouring pixels.' }, 'approx.') : null);
}

export function severityOptions() {
  return SEVERITIES.map((s) => ({ value: s, label: SEVERITY[s].word, title: `${SEVERITY[s].hint} (${s})`, class: `sev-${SEVERITY[s].tone}` }));
}

const PLATFORM_CYCLE: SnagPlatform[] = ['ios', 'android', 'both'];

type FormTarget = { kind: 'new' } | { kind: 'edit'; snag: Snag };

export function openSnagForm(target: FormTarget, onSaved: () => void) {
  let element: ElementSnapshot, screen: { name: string; nodeId: string }, box: NewSnag['box'];
  if (target.kind === 'new') {
    const f = state.frame, e = state.element;
    if (!f || !e) {
      toast('Select a layer in Figma first.', true);
      return;
    }
    element = { path: e.path, type: e.type, nodeId: e.nodeId, spec: e.spec };
    screen = { name: f.name, nodeId: f.id };
    box = e.box;
  } else {
    ({ element, screen, box } = target.snag);
  }
  const isNew = target.kind === 'new';
  const prev = target.kind === 'edit' ? target.snag : undefined;
  const line = specLine(element.spec);
  const preset = formPreset(state.defaults, state.platform, line);
  const v = {
    text: prev?.text ?? '',
    severity: prev?.severity ?? preset.severity,
    platform: prev?.platform ?? preset.platform,
    expected: prev ? prev.expected : preset.expected,
    measured: prev?.measured,
    comment: isNew && !!state.init?.fileKey && preset.comment,
  };

  const body = h('div', { class: 'field' });
  const desc = h('textarea', { placeholder: 'What’s wrong in the build?', rows: 3, 'aria-label': 'Description' }) as HTMLTextAreaElement;
  desc.value = v.text;
  desc.addEventListener('input', () => {
    v.text = desc.value;
    err.textContent = '';
    updatePreview();
  });
  const err = h('div', { class: 'err small', role: 'alert' });
  const choices = h('div', { class: 'field' });
  const details = h('div', {});
  const commentBox = h('div', { class: 'field' });
  // Comment preview: built once, its text updated on every change.
  const previewText = h('pre', { class: 'comment-preview', 'aria-label': 'Comment preview' });
  const previewNote = h('div', { class: 'muted small' });
  const previewBox = state.init?.fileKey
    ? h('div', { class: 'field' }, disclosure('comment-preview', 'Comment preview', previewText, previewNote))
    : h('div', {});
  function updatePreview() {
    const draft = {
      id: prev?.id ?? 'SNAG-?', screen, element, box, text: v.text.trim() || 'Your description',
      severity: v.severity, platform: v.platform, expected: v.expected, measured: v.measured,
    } as Snag;
    const detail = state.defaults.commentDetail;
    previewText.textContent = formatCommentMessage(draft, detail);
    previewNote.textContent = `Details: ${{ full: 'Full', short: 'Short', none: 'None' }[detail]} (change in Settings)${isNew ? ' · the number is assigned on save' : ''}`;
  }
  const save = h('button', { class: 'primary', title: `Save (${MOD}Enter)` }, isNew ? 'Save' : 'Save changes', h('kbd', { class: 'on-primary' }, `${MOD}↵`));
  let card: HTMLElement | null = null;

  const canPick = () => !!state.shot && state.frame?.id === screen.nodeId;

  function renderChoices() {
    updatePreview();
    const hadFocus = choices.contains(document.activeElement);
    queueMicrotask(() => { if (hadFocus && !choices.contains(document.activeElement)) sheet.sheet.focus({ preventScroll: true }); });
    clear(choices,
      h('div', { class: 'form-row' }, h('span', { class: 'muted' }, 'Severity'),
        segmented<Severity>(severityOptions(), v.severity, (s) => { v.severity = s; renderChoices(); }, 'Severity')),
      h('div', { class: 'form-row' }, h('span', { class: 'muted' }, 'Platform'),
        segmented<SnagPlatform>([
          { value: 'ios', label: 'iOS' },
          { value: 'android', label: 'Android' },
          { value: 'both', label: 'Both' },
        ], v.platform, (p) => { v.platform = p; renderChoices(); }, 'Platform')));
  }

  function renderDetails() {
    updatePreview();
    const summary = [
      'Details',
      h('span', { class: 'muted' }, ` · Expected ${v.expected ? '✓' : '—'} · Colour ${v.measured ? '✓' : '—'}`),
    ];
    clear(details, disclosure('snag-details', summary,
      h('div', { class: 'field' },
        h('span', { class: 'muted' }, 'Expected'),
        h('div', { class: 'row' }, h('button', {
          class: v.expected ? 'chip on' : 'chip',
          title: v.expected ? 'Attached — click to remove' : 'Attach the design spec as the expected result',
          onclick: () => { v.expected = v.expected ? undefined : line; renderDetails(); },
        }, v.expected ? `✓ ${v.expected}` : `+ ${line}`))),
      h('div', { class: 'field' },
        h('span', { class: 'muted' }, 'Measured colour'),
        h('div', { class: 'row' },
          v.measured ? measuredView(v.measured) : null,
          canPick()
            ? h('button', {
              title: 'Click a pixel on the build screenshot (3×3 median)',
              onclick: () => {
                sheet.el.style.display = 'none';
                startPick((hex) => {
                  sheet.el.style.display = '';
                  if (hex) v.measured = measure(hex, element);
                  renderDetails();
                });
              },
            }, v.measured ? 'Pick again' : 'Pick on build…')
            : v.measured ? null : h('span', { class: 'muted small' }, 'Add a build screenshot for this screen to pick a colour.'),
          v.measured ? h('button', { class: 'ghost', onclick: () => { v.measured = undefined; renderDetails(); } }, 'Clear') : null))));
  }

  function renderComment() {
    if (!isNew) {
      clear(commentBox);
      return;
    }
    if (!state.init?.fileKey) {
      clear(commentBox, h('div', { class: 'muted small' }, 'Figma comments aren’t available here: this file has no file key (unsaved or a local draft).'));
      return;
    }
    const needsSetup = v.comment && !state.hasToken;
    if (needsSetup && !card) card = tokenCard({ compact: true, onConnected: () => { card = null; renderComment(); } });
    clear(commentBox,
      toggle('Post as Figma comment', v.comment, (on) => { v.comment = on; renderComment(); }, 'Pinned to the screen at the element'),
      needsSetup ? card : null);
  }

  function renderAll() {
    renderChoices();
    renderDetails();
    renderComment();
  }

  async function doSave() {
    if (!v.text.trim()) {
      err.textContent = 'Add a description.';
      desc.focus();
      return;
    }
    save.disabled = true;
    try {
      let snag: Snag;
      const fields = { text: v.text.trim(), severity: v.severity, platform: v.platform, expected: v.expected, measured: v.measured };
      if (state.defaults.platform === 'last' && state.defaults.lastPlatform !== v.platform) saveDefaults({ lastPlatform: v.platform });
      if (target.kind === 'new') {
        snag = await call('createSnag', { screen, element, box, ...fields });
        if (state.defaults.afterSave === 'stay') {
          v.text = '';
          desc.value = '';
          v.measured = undefined;
          v.expected = preset.expected;
          save.disabled = false;
          renderAll();
          desc.focus();
        } else sheet.close();
        if (v.comment && !state.hasToken) {
          toast(`${snag.id} saved · not posted as a comment: connect Figma first.`, { error: true, action: { label: 'Connect', run: () => { state.view = 'settings'; changed(); } } });
        } else if (v.comment) {
          postWithToasts(snag, `${snag.id} saved · `, onSaved);
        } else toast(`${snag.id} saved`);
      } else {
        snag = await call('updateSnag', target.snag.id, fields);
        sheet.close();
        toast(`${snag.id} updated`);
      }
      onSaved();
    } catch (e) {
      save.disabled = false;
      err.textContent = `Couldn’t save: ${e instanceof Error ? e.message : e}`;
    }
  }
  save.addEventListener('click', doSave);

  body.append(
    h('div', { class: 'row nowrap sheet-target', title: element.path },
      h('b', {}, elementName(element.path)), h('span', { class: 'chip static' }, element.type),
      h('span', { class: 'muted ellipsis' }, shortPath(element.path, 44))),
    desc, err, choices, details, commentBox, previewBox,
    h('div', { class: 'row sheet-actions' }, h('span', { class: 'grow' }), h('button', { class: 'ghost', onclick: () => sheet.close(), title: 'Cancel (Esc)' }, 'Cancel'), save),
  );
  const sheet = openSheet(isNew ? 'Add snag' : `Edit ${target.snag.id}`, body, () => {
    document.removeEventListener('keydown', onKey);
    if (isPicking()) changed();
  });
  sheet.sheet.tabIndex = -1;
  renderAll();
  setTimeout(() => desc.focus(), 0);

  // On the document, not the sheet: re-rendering a control can drop focus to <body>.
  function onKey(e: KeyboardEvent) {
    if (sheet.el.style.display === 'none' || document.querySelector('.modal-wrap')) return;
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      doSave();
      return;
    }
    const t = e.target as HTMLElement;
    const inText = t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && /^(text|password|search|)$/.test((t as HTMLInputElement).type));
    if (inText || t.isContentEditable || e.metaKey || e.ctrlKey || e.altKey) return;
    const sev = ({ '1': 'P1', '2': 'P2', '3': 'P3' } as Record<string, Severity>)[e.key];
    if (sev) {
      e.preventDefault();
      v.severity = sev;
      renderChoices();
    } else if (e.key.toLowerCase() === 'p') {
      e.preventDefault();
      v.platform = PLATFORM_CYCLE[(PLATFORM_CYCLE.indexOf(v.platform) + 1) % PLATFORM_CYCLE.length];
      renderChoices();
    }
  }
  document.addEventListener('keydown', onKey);
}
