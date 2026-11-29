import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createInitialState, VocabularyReview } from '../../src/index.js';
const PUBLIC = fileURLToPath(new URL('../../public', import.meta.url));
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
export const STRATEGIES = [
  'strategy_forgetting_curve.json',
  'strategy_new_word_sprint.json',
  'strategy_random_tier.json',
];
/** 流程端的工作：讀策略檔後傳給 VocabularyReview */
export function loadStrategyConfigs() {
  const files = loadPublicFiles();
  return STRATEGIES.map((f) => files[f]);
}
/** 目前情境使用的排序策略（describe.each 內設定；未設定時用函式庫預設） */
export const ctx = { sortStrategyId: undefined };
export const SORT_STRATEGY_IDS = ['AVL_TREE', 'B_PLUS_TREE'];
export function createHarness(opts = {}) {
  const clock = new FakeClock(new Date(opts.now ?? '2026-11-28T03:15:00+08:00'));
  const app = new VocabularyReview({
    strategies: loadStrategyConfigs(),
    clock,
    ...(ctx.sortStrategyId ? { sortStrategyId: ctx.sortStrategyId } : {}),
    ...opts.options,
  });
  return {
    app,
    clock,
    stored: () => app.getLearningState(),
    indexes: () => app.rt.data.snapshotIndexes(), // 記憶體中的索引排序（學習紀錄不含索引）
  };
}
export const w = (word_key, tier, freq_times, score) => ({
  word_key,
  tier,
  freq_times,
  score,
});
/** 由空白紀錄組出一份 learning_state（不含索引，載入時依 words 排序） */
export function makeState(words, patch = {}) {
  const state = createInitialState(loadPublicFiles()['strategy_forgetting_curve.json']);
  state.cycle_state = {
    ...state.cycle_state,
    last_decay_sweep_at: '2026-11-28T03:15:00+08:00',
    ...patch.cycle,
  };
  for (const [t, v] of Object.entries(patch.tiers ?? {})) Object.assign(state.tiers[`tier-${t}`], v);
  state.words = Object.fromEntries(words.map((r) => [r.word_key, r]));
  return state;
}
export function harnessWithState(state, opts = {}) {
  const h = createHarness(opts);
  h.app.loadLearningState(state);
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
