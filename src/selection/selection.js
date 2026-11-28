// ============================================================
// 策略介面 3：遞補（R-20～R-22，6.2）
// 策略介面 4：選字（R-30～R-32，6.3）
// ============================================================
import { tierKey } from '../constants.js';
/** 從目標往下找到 1，找不到就從 min(3+n, 5) 重新往下；從 5 開始也沒有 → null */
export class DescendingRestartFallback {
  resolve(tierPlan, hasWords) {
    let start = tierPlan;
    let n = 0;
    for (;;) {
      for (let t = start; t >= 1; t--) if (hasWords(t)) return t;
      if (start === 5) return null; // R-21
      start = Math.min(3 + n, 5); // 防呆：不超過 5
      n++;
    }
  }
}
/** 取 tier_freq_times 中該 Tier 排序第一的字 */
export class LowestFrequencyPicker {
  state;
  data;
  frequency;
  constructor(state, data, frequency) {
    this.state = state;
    this.data = data;
    this.frequency = frequency;
  }
  pick(tier, antiSkew) {
    const t = this.state.tiers[tierKey(tier)];
    let [key] = this.data.search('tier_freq_times', { tier, limit: 1 }); // R-30
    if (antiSkew && t.freq_max - t.freq_min >= antiSkew.diff_threshold) {
      const [filtered] = this.data.search('tier_freq_times', {
        tier,
        maxFreq: t.freq_min + antiSkew.min_plus_offset,
        limit: 1,
      }); // R-31
      key = filtered ?? key;
    }
    if (key === undefined) throw new Error(`Tier ${tier} 沒有可選的字`);
    const word = this.data.get(key);
    this.frequency.onPicked(tier, word); // R-32
    return word;
  }
}
export function hasWordsIn(data) {
  return (t) => data.search('tier_freq_times', { tier: t, limit: 1 }).length > 0;
}
