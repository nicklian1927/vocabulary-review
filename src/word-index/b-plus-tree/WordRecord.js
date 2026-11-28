/**
 * 獨立詞彙物件：
 * 提供 updateMetrics 方法，以 new 建立副本並更新 freq_times, score, tier 後回傳新物件
 */
export class WordRecord {
  constructor({ word_key, freq_times, score, tier }) {
    this.word_key = word_key;
    this.freq_times = freq_times;
    this.score = score;
    this.tier = tier;
  }

  updateMetrics({ freq_times, score, tier }) {
    return new WordRecord({
      word_key: this.word_key,
      freq_times: freq_times !== undefined ? freq_times : this.freq_times,
      score: score !== undefined ? score : this.score,
      tier: tier !== undefined ? tier : this.tier,
    });
  }
}
