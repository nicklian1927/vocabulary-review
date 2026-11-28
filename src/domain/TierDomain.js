// ============================================================
// Tier Domain：新字載入、計分、跨 Tier 搬移（R-03、R-40～R-42、R-16）
// 所有寫入都透過 WordDataAccess（R-65、R-66）
// ============================================================
import { isSameRecord } from '../data/WordDataAccess.js';
export class TierDomain {
  data;
  frequency;
  scoring;
  constructor(data, frequency, scoring) {
    this.data = data;
    this.frequency = frequency;
    this.scoring = scoring;
  }
  /** 5.7：已存在的字略過；回傳實際新增的 word_key */
  addWords(wordKeys) {
    const added = [];
    const { tier, score } = this.scoring().newItemDefaults();
    for (const word_key of wordKeys) {
      if (this.data.get(word_key)) continue;
      this.data.addWord({ word_key, tier, score, freq_times: this.frequency.entryFreq(tier) });
      added.push(word_key);
    }
    return added;
  }
  /** 5.6：只計算搬移後的新資料，不寫入 */
  relocate(old, newTier, score = old.score) {
    return { ...old, tier: newTier, score, freq_times: this.frequency.entryFreq(newTier) };
  }
  /**
   * 5.3：結算作答
   * @param {import('../typedefs.js').WordRecord} record 出題時拿到的紀錄（舊資料），用來比對目前的紀錄
   */
  applyAnswer(record, result) {
    const scoring = this.scoring();
    const old = this.data.get(record.word_key);
    if (!old) throw new Error(`單字不存在：${record.word_key}`);
    if (!isSameRecord(old, record)) {
      throw new Error(`舊資料已過期：${record.word_key}（這筆紀錄在出題後已經改變，請重新出題）`);
    }
    const score = scoring.clamp(old.score + scoring.weight(old.tier, result)); // R-40、R-01
    const freq = old.freq_times + 1; // R-33
    this.frequency.onAnswered(old.tier, freq);
    const newTier = scoring.tierOf(score);
    const next =
      newTier === old.tier ? { ...old, score, freq_times: freq } : this.relocate(old, newTier, score); // R-42
    this.data.updateWord(old, next);
    if (newTier !== old.tier) this.frequency.resetIfEmpty(old.tier); // R-35
    return next;
  }
  /** R-16：計分策略的分數區間改變時，全部字重新判定 Tier */
  rebucket() {
    const scoring = this.scoring();
    const updates = [];
    for (const old of this.data.all()) {
      const t = scoring.tierOf(old.score);
      if (t !== old.tier) updates.push([old, this.relocate(old, t)]);
    }
    for (const [old, next] of updates) this.data.updateWord(old, next);
    this.frequency.resetEmptyTiers();
  }
}
