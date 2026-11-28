import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { MemoryStorage, VocabularyReview } from '../src/index.js';
const PUBLIC = fileURLToPath(new URL('../public', import.meta.url));
/** 讀 public/ 下所有 JSON，當作靜態檔 */
function loadPublicFiles() {
  const out = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) walk(p);
      else if (name.endsWith('.json'))
        out[relative(PUBLIC, p).replace(/\\/g, '/')] = JSON.parse(readFileSync(p, 'utf8'));
    }
  };
  walk(PUBLIC);
  return out;
}
export const KEY = 'vocabulary_dict_learning_state.json';
export class FakeClock {
  current;
  constructor(current) {
    this.current = current;
  }
  now() {
    return new Date(this.current);
  }
  set(iso) {
    this.current = new Date(iso);
  }
}
export function fixedRandom(values) {
  let i = 0;
  return { nextInt: () => values[i++ % values.length] };
}
export function createHarness(opts = {}) {
  const files = { ...loadPublicFiles(), ...(opts.files ?? {}) };
  for (const f of opts.removeFiles ?? []) delete files[f];
  const storage = opts.storage ?? new MemoryStorage();
  const clock = new FakeClock(new Date(opts.now ?? '2026-11-28T03:15:00+08:00'));
  const fetched = [];
  const app = new VocabularyReview({
    storage,
    clock,
    fetchJson: async (path) => {
      fetched.push(path);
      return path in files ? structuredClone(files[path]) : null;
    },
    ...opts.options,
  });
  return { app, storage, files, clock, fetched, stored: () => JSON.parse(storage.getItem(KEY)) };
}
export const w = (word_key, tier, freq_times, score) => ({
  word_key,
  tier,
  freq_times,
  score,
});
/** 由樣板組出一份 learning_state；indexes 留空，載入時會自動重新排序 */
export function makeState(words, patch = {}) {
  const template = loadPublicFiles()['learning_state/learning_state.template.json'];
  const state = structuredClone(template);
  state.cycle_state = {
    ...state.cycle_state,
    last_decay_sweep_at: '2026-11-28T03:15:00+08:00',
    ...patch.cycle,
  };
  for (const [t, v] of Object.entries(patch.tiers ?? {})) Object.assign(state.tiers[`tier-${t}`], v);
  state.words = Object.fromEntries(words.map((r) => [r.word_key, r]));
  state.indexes = {};
  return state;
}
export async function harnessWithState(state, opts = {}) {
  const storage = opts.storage ?? new MemoryStorage();
  storage.setItem(KEY, JSON.stringify(state));
  const h = createHarness({ ...opts, storage });
  await h.app.init('vocabulary_dict.json');
  return h;
}
/** 每個 Tier 各放幾個字，分數落在該 Tier 的中間 */
export function wordsInAllTiers(perTier = 3) {
  const mid = { 1: 10, 2: 30, 3: 50, 4: 70, 5: 90 };
  const out = [];
  for (const t of [1, 2, 3, 4, 5]) {
    for (let i = 0; i < perTier; i++) out.push(w(`t${t}_${i}`, t, 0, mid[t]));
  }
  return out;
}
