// ============================================================
// 每 24 小時全體收回（R-50～R-53，流程 5.4，演算法 6.5）
// ============================================================
import { toLocalIsoString } from '../util/time.js';
const DAY_MS = 24 * 60 * 60 * 1000;
export class DecaySweeper {
  state;
  data;
  tiers;
  frequency;
  scoring;
  clock;
  constructor(state, data, tiers, frequency, scoring, clock) {
    this.state = state;
    this.data = data;
    this.tiers = tiers;
    this.frequency = frequency;
    this.scoring = scoring;
    this.clock = clock;
  }
  /** 回傳是否有變更 state */
  sweepIfDue(now = this.clock.now()) {
    const cycle = this.state.cycle_state;
    if (cycle.last_decay_sweep_at === null) {
      cycle.last_decay_sweep_at = toLocalIsoString(now); // R-50
      return true;
    }
    const last = Date.parse(cycle.last_decay_sweep_at);
    if (Number.isNaN(last)) {
      cycle.last_decay_sweep_at = toLocalIsoString(now);
      return true;
    }
    const days = Math.floor((now.getTime() - last) / DAY_MS); // R-51
    if (days < 1) return false;
    const scoring = this.scoring();
    const updates = [];
    for (const old of this.data.all()) {
      // 先算完全部新資料（避免搬到還沒處理的 Tier 又被扣一次）
      const score = scoring.clamp(old.score - scoring.decayPenalty(old.tier, days)); // R-52、R-53
      const tier = scoring.tierOf(score);
      const next = tier === old.tier ? { ...old, score } : this.tiers.relocate(old, tier, score);
      if (next.score !== old.score || next.tier !== old.tier) updates.push([old, next]);
    }
    for (const [old, next] of updates) this.data.updateWord(old, next); // R-65
    this.frequency.resetEmptyTiers(); // R-35
    cycle.last_decay_sweep_at = toLocalIsoString(now);
    return true;
  }
}
