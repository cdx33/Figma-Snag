import { compareColors } from '../shared/color';
import { buildCommentRequest, commentErrorMessage, commentPrecheck } from '../shared/comment';
import { isApproxElement, primaryColor, specLine } from '../shared/spec';
import type { ElementSnapshot, Measured, NewSnag, Severity, Snag, SnagPlatform } from '../shared/types';
import { isPicking, startPick } from './compare';
import { clear, h, openSheet, segmented, toast } from './dom';
import { call } from './rpc';
import { changed, state } from './state';

export async function getToken(): Promise<string | undefined> {
  const t = (await call('kvGet', 'token')) as string | undefined;
  return t || undefined;
}

/** Posts the snag as a Figma comment. Returns an error message, or null on success. */
export async function postComment(snag: Snag): Promise<string | null> {
  const fileKey = state.init?.fileKey;
  const token = await getToken();
  const pre = commentPrecheck(fileKey, token);
  if (pre) return pre;
  const req = buildCommentRequest(fileKey!, token!, snag);
  let res: Response;
  try {
    res = await fetch(req.url, req.init);
  } catch {
    return commentErrorMessage(0);
  }
  const body = await res.text();
  if (!res.ok) return commentErrorMessage(res.status, body);
  try {
    const id = JSON.parse(body).id as string | undefined;
    if (id) await call('updateSnag', snag.id, { commentId: id });
  } catch {
    // comment posted; id not recorded
  }
  return null;
}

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

type FormTarget = { kind: 'new' } | { kind: 'edit'; snag: Snag };

export function openSnagForm(target: FormTarget, onSaved: () => void) {
  let element: ElementSnapshot, screen: { name: string; nodeId: string }, box: NewSnag['box'];
  if (target.kind === 'new') {
    const f = state.frame, e = state.element;
    if (!f || !e) {
      toast('Select an element in Figma first.', true);
      return;
    }
    element = { path: e.path, type: e.type, nodeId: e.nodeId, spec: e.spec };
    screen = { name: f.name, nodeId: f.id };
    box = e.box;
  } else {
    ({ element, screen, box } = target.snag);
  }
  const prev = target.kind === 'edit' ? target.snag : undefined;
  const v = {
    text: prev?.text ?? '',
    severity: prev?.severity ?? ('P2' as Severity),
    platform: prev?.platform ?? (state.platform as SnagPlatform),
    expected: prev?.expected,
    measured: prev?.measured,
    comment: false,
  };
  const line = specLine(element.spec);

  const body = h('div', { class: 'field' });
  const desc = h('textarea', { placeholder: 'What’s wrong in the build? (required)', rows: 3 }) as HTMLTextAreaElement;
  desc.value = v.text;
  desc.addEventListener('input', () => {
    v.text = desc.value;
    err.textContent = '';
  });
  const err = h('div', { class: 'err small' });
  const dynamic = h('div', { class: 'field' });
  const save = h('button', { class: 'primary' }, target.kind === 'new' ? 'Save snag' : 'Save changes');
  let commentNote = '';

  const canPick = () => !!state.shot && state.frame?.id === screen.nodeId;

  function renderDynamic() {
    clear(dynamic,
      h('div', { class: 'row between' },
        h('span', { class: 'muted' }, 'Severity'),
        segmented<Severity>([
          { value: 'P1', label: 'P1', title: 'P1 — blocks release or breaks a flow' },
          { value: 'P2', label: 'P2', title: 'P2 — clearly visible deviation' },
          { value: 'P3', label: 'P3', title: 'P3 — minor polish' },
        ], v.severity, (s) => { v.severity = s; renderDynamic(); })),
      h('div', { class: 'row between' },
        h('span', { class: 'muted' }, 'Platform'),
        segmented<SnagPlatform>([
          { value: 'ios', label: 'iOS' },
          { value: 'android', label: 'Android' },
          { value: 'both', label: 'Both' },
        ], v.platform, (p) => { v.platform = p; renderDynamic(); })),
      h('div', { class: 'field' },
        h('span', { class: 'muted' }, 'Expected'),
        h('div', { class: 'row' }, h('span', {
          class: v.expected ? 'chip on' : 'chip',
          role: 'button',
          tabindex: '0',
          title: v.expected ? 'Attached — click to remove' : 'Attach the design spec as the expected result',
          onclick: () => { v.expected = v.expected ? undefined : line; renderDynamic(); },
        }, v.expected ? `✓ ${v.expected}` : `+ Expected: ${line}`))),
      h('div', { class: 'field' },
        h('span', { class: 'muted' }, 'Measured colour'),
        h('div', { class: 'row' },
          v.measured ? measuredView(v.measured) : null,
          h('button', {
            disabled: !canPick(),
            title: canPick() ? 'Click a pixel on the build screenshot (3×3 median)' : 'Add a build screenshot for this screen in Compare first',
            onclick: () => {
              sheet.el.style.display = 'none';
              startPick((hex) => {
                sheet.el.style.display = '';
                if (hex) v.measured = measure(hex, element);
                renderDynamic();
              });
            },
          }, v.measured ? 'Pick again' : 'Pick on build…'),
          v.measured ? h('button', { class: 'ghost', onclick: () => { v.measured = undefined; renderDynamic(); } }, 'Clear') : null)),
      target.kind === 'new' ? h('label', { title: commentNote || 'Posts to this file’s comments, pinned to the screen' },
        h('input', {
          type: 'checkbox', checked: v.comment, disabled: !!commentNote,
          onchange: (e: Event) => { v.comment = (e.target as HTMLInputElement).checked; call('kvSet', 'post-comment', v.comment); },
        }), 'Also post as Figma comment') : null,
      target.kind === 'new' && commentNote ? h('div', { class: 'muted small' }, commentNote) : null,
    );
  }

  save.addEventListener('click', async () => {
    if (!v.text.trim()) {
      err.textContent = 'Add a description.';
      desc.focus();
      return;
    }
    save.disabled = true;
    try {
      let snag: Snag;
      if (target.kind === 'new') {
        snag = await call('createSnag', { screen, element, box, text: v.text.trim(), severity: v.severity, platform: v.platform, expected: v.expected, measured: v.measured });
        sheet.close();
        if (v.comment) {
          toast(`${snag.id} saved. Posting comment…`);
          const failure = await postComment(snag);
          if (failure) toast(`${snag.id} saved, but the comment failed: ${failure}`, true);
          else toast(`${snag.id} saved and posted as a Figma comment`);
        } else toast(`${snag.id} saved`);
      } else {
        snag = await call('updateSnag', target.snag.id, { text: v.text.trim(), severity: v.severity, platform: v.platform, expected: v.expected, measured: v.measured });
        sheet.close();
        toast(`${snag.id} updated`);
      }
      onSaved();
    } catch (e) {
      save.disabled = false;
      err.textContent = `Couldn’t save: ${e instanceof Error ? e.message : e}`;
    }
  });

  body.append(
    h('div', { class: 'muted small' }, `${screen.name} · ${element.type} · ${element.nodeId}`),
    h('div', { class: 'path' }, element.path),
    desc, err, dynamic,
    h('div', { class: 'row' }, h('span', { class: 'grow' }), h('button', { onclick: () => sheet.close() }, 'Cancel'), save),
  );
  const sheet = openSheet(target.kind === 'new' ? 'Add snag' : `Edit ${target.snag.id}`, body, () => {
    if (isPicking()) changed();
  });
  renderDynamic();
  setTimeout(() => desc.focus(), 0);
  desc.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) save.click();
  });

  if (target.kind === 'new') {
    Promise.all([getToken(), call('kvGet', 'post-comment')]).then(([token, last]) => {
      commentNote = commentPrecheck(state.init?.fileKey, token) ?? '';
      v.comment = !commentNote && last === true;
      renderDynamic();
    });
  }
}
