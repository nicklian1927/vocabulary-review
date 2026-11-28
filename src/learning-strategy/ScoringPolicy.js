// ============================================================
// 策略介面 2：計分（R-01、R-02、R-40、R-52）
// ============================================================
import { TIERS } from '../constants.js';
export class ConfigScoringPolicy {
  config;
  strategyId;
  constructor(config) {
    this.config = config;
    this.strategyId = config.strategy_id;
  }
  bounds() {
    return { ...this.config.score_bounds };
  }
  newItemDefaults() {
    const d = this.config.new_item_defaults;
    return { tier: d.tier, score: this.clamp(d.score) };
  }
  clamp(score) {
    const { min, max } = this.config.score_bounds;
    return Math.min(max, Math.max(min, score));
  }
  tierOf(score) {
    const s = this.clamp(score);
    for (const t of TIERS) {
      const [lo, hi] = this.config.tiers[String(t)].score_range;
      if (s >= lo && s <= hi) return t;
    }
    // 區間有縫隙時（例如小數分數落在 19～20 之間），取下限不超過分數的最高 Tier
    let best = 1;
    for (const t of TIERS) if (this.config.tiers[String(t)].score_range[0] <= s) best = t;
    return best;
  }
  weight(tier, result) {
    return this.config.tiers[String(tier)].weights[result];
  }
  decayPenalty(tier, days) {
    const d = this.config.tiers[String(tier)].time_decay;
    return Math.min(d.max_penalty, d.penalty_per_step * days);
  }
  scoreRanges() {
    const out = {};
    for (const t of TIERS) out[t] = [...this.config.tiers[String(t)].score_range];
    return out;
  }
}
export function sameScoreRanges(a, b) {
  const ra = a.scoreRanges();
  const rb = b.scoreRanges();
  return TIERS.every((t) => ra[t][0] === rb[t][0] && ra[t][1] === rb[t][1]);
}
