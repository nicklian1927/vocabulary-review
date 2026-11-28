// ============================================================
// 頻率偏差 Domain：freq_min / freq_max 只往上調（R-32～R-35）
// ============================================================
import { TIERS, tierKey } from '../constants.js';
export class FrequencyDomain {
  state;
  data;
  constructor(state, data) {
    this.state = state;
    this.data = data;
  }
  /** R-34：移入 Tier 時的 freq_times */
  entryFreq(tier) {
    return this.state.tiers[tierKey(tier)].freq_min - 1;
  }
  /** R-32：取出的字 freq_times > freq_min 時上調 */
  onPicked(tier, word) {
    const t = this.state.tiers[tierKey(tier)];
    if (word.freq_times > t.freq_min) t.freq_min = word.freq_times;
  }
  /** R-33：作答後 freq_times > freq_max 時上調 */
  onAnswered(tier, freqTimes) {
    const t = this.state.tiers[tierKey(tier)];
    if (freqTimes > t.freq_max) t.freq_max = freqTimes;
  }
  /** R-35：Tier 變空時歸零 */
  resetIfEmpty(tier) {
    if (this.data.search('tier_freq_times', { tier, limit: 1 }).length === 0) {
      const t = this.state.tiers[tierKey(tier)];
      t.freq_min = 0;
      t.freq_max = 0;
    }
  }
  resetEmptyTiers() {
    for (const t of TIERS) this.resetIfEmpty(t);
  }
}
