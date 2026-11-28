// ============================================================
// 策略設定檔驗證（規格書 3.5：cycle.size 必須等於配額加總）
// ============================================================
import { ANSWER_RESULTS, TIERS } from '../constants.js';
import { DEFAULT_SCORING_STRATEGY_ID } from './StrategyManager.js';
/** 驗證學習策略清單：不可為空、每份都要通過 validateStrategyConfig、id 不可重複、必須包含預設策略 */
export function validateStrategyConfigs(strategies) {
  if (!Array.isArray(strategies) || strategies.length === 0) {
    throw new Error('請傳入策略設定 options.strategies');
  }
  const configs = strategies.map((c) => validateStrategyConfig(structuredClone(c)));
  const ids = new Set();
  for (const c of configs) {
    if (ids.has(c.strategy_id)) throw new Error(`策略 id 重複：${c.strategy_id}`);
    ids.add(c.strategy_id);
  }
  if (!ids.has(DEFAULT_SCORING_STRATEGY_ID)) {
    throw new Error(`策略設定必須包含預設策略 ${DEFAULT_SCORING_STRATEGY_ID}`);
  }
  return configs;
}
export function validateStrategyConfig(raw) {
  const c = raw;
  const fail = (msg) => {
    throw new Error(`策略設定檔錯誤（${c?.strategy_id ?? '未知'}）：${msg}`);
  };
  if (!c || typeof c !== 'object') fail('不是物件');
  if (typeof c.strategy_id !== 'string' || !c.strategy_id) fail('缺少 strategy_id');
  if (c.scheduler === 'RANDOM_TIER') return c;
  if (c.scheduler !== 'QUOTA_ROUND_ROBIN') fail(`不支援的 scheduler：${String(c.scheduler)}`);
  const { score_bounds: b, cycle, tiers, new_item_defaults: d, anti_skew: a } = c;
  if (!b || typeof b.min !== 'number' || typeof b.max !== 'number' || b.min > b.max)
    fail('score_bounds 不正確');
  if (!cycle || typeof cycle.size !== 'number' || !cycle.tier_quotas) fail('cycle 不正確');
  const sum = TIERS.reduce((s, t) => s + (cycle.tier_quotas[String(t)] ?? 0), 0);
  if (sum !== cycle.size) fail(`cycle.size（${cycle.size}）與配額加總（${sum}）不一致`);
  if (!d || !TIERS.includes(d.tier) || typeof d.score !== 'number') fail('new_item_defaults 不正確');
  if (!a || typeof a.diff_threshold !== 'number' || typeof a.min_plus_offset !== 'number')
    fail('anti_skew 不正確');
  if (!tiers) fail('缺少 tiers');
  for (const t of TIERS) {
    const tc = tiers[String(t)];
    if (!tc) fail(`缺少 tier ${t}`);
    const [lo, hi] = tc.score_range ?? [];
    if (typeof lo !== 'number' || typeof hi !== 'number' || lo > hi) fail(`tier ${t} 的 score_range 不正確`);
    for (const r of ANSWER_RESULTS) if (typeof tc.weights?.[r] !== 'number') fail(`tier ${t} 缺少權重 ${r}`);
    if (
      typeof tc.time_decay?.penalty_per_step !== 'number' ||
      typeof tc.time_decay?.max_penalty !== 'number'
    ) {
      fail(`tier ${t} 的 time_decay 不正確`);
    }
  }
  return c;
}
