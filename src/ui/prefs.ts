import { DEFAULTS_KEY, LEGACY_POST_COMMENT_KEY, normalizeDefaults, type Defaults } from '../shared/settings';
import { call } from './rpc';
import { changed, state } from './state';

export async function loadDefaults(): Promise<Defaults> {
  const [raw, legacy] = await Promise.all([call('kvGet', DEFAULTS_KEY), call('kvGet', LEGACY_POST_COMMENT_KEY)]);
  const d = normalizeDefaults(raw, { postComment: legacy });
  if (raw === undefined || raw === null) {
    // First run of v2: persist the migrated values and drop the old key.
    await call('kvSet', DEFAULTS_KEY, d);
    if (legacy !== undefined) await call('kvDelete', LEGACY_POST_COMMENT_KEY);
  }
  return d;
}

export async function saveDefaults(patch: Partial<Defaults>) {
  state.defaults = normalizeDefaults({ ...state.defaults, ...patch });
  changed();
  await call('kvSet', DEFAULTS_KEY, state.defaults);
}
