// ============================================================
// 學習紀錄：只存在記憶體。要不要保存、存到哪裡由介面或流程端決定。
// ============================================================
import { TIERS, tierKey } from '../constants.js';
export const SCHEMA_VERSION = 1;
export const noopProcessor = { process: (s) => s };
/**
 * 沒有傳入學習紀錄時使用的空白紀錄。
 * @param {import('../typedefs.js').StrategyConfig} [defaultConfig] 用它的配額作為第一輪
 */
export function createInitialState(defaultConfig) {
  const quotas = defaultConfig?.cycle?.tier_quotas ?? {};
  const state = {
    schema_version: SCHEMA_VERSION,
    cycle_state: {
      active_strategy_id: defaultConfig?.strategy_id ?? 'FORGETTING_CURVE',
      pending_strategy_id: null,
      scoring_strategy_id: defaultConfig?.strategy_id ?? 'FORGETTING_CURVE',
      cycle_size: defaultConfig?.cycle?.size ?? 0,
      remaining_quotas: Object.fromEntries(TIERS.map((t) => [String(t), quotas[String(t)] ?? 0])),
      last_decay_sweep_at: null,
    },
    tiers: {},
    words: {},
    indexes: {},
  };
  return normalizeState(state);
}
/** 外部傳入的學習紀錄至少要有 cycle_state 與 tiers */
export function looksLikeLearningState(v) {
  return !!v && typeof v === 'object' && !!v.cycle_state && typeof v.cycle_state === 'object' && !!v.tiers;
}
/** 補齊缺少的欄位，讓舊資料或手動編輯過的紀錄也能使用；回傳新物件，不改動傳入的資料 */
export function normalizeState(input) {
  const s = structuredClone(input);
  const state = {
    schema_version: s.schema_version ?? SCHEMA_VERSION,
    cycle_state: {
      active_strategy_id: s.cycle_state.active_strategy_id ?? 'FORGETTING_CURVE',
      pending_strategy_id: s.cycle_state.pending_strategy_id ?? null,
      scoring_strategy_id: s.cycle_state.scoring_strategy_id ?? 'FORGETTING_CURVE',
      cycle_size: s.cycle_state.cycle_size ?? 20,
      remaining_quotas: { ...(s.cycle_state.remaining_quotas ?? {}) },
      last_decay_sweep_at: s.cycle_state.last_decay_sweep_at ?? null,
    },
    tiers: {},
    words: { ...(s.words ?? {}) },
    indexes: { ...(s.indexes ?? {}) },
  };
  for (const t of TIERS) {
    const old = s.tiers?.[tierKey(t)];
    state.tiers[tierKey(t)] = {
      tier: t,
      freq_min: old?.freq_min ?? 0,
      freq_max: old?.freq_max ?? 0,
      words: {},
    }; // R-62
  }
  return state;
}
