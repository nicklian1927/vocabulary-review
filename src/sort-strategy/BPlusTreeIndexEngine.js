// ============================================================
// 排序策略 B_PLUS_TREE：以 word-index/b-plus-tree（WordIndexBPlusSystem，底層為 tree/b-plus-tree）提供三個索引
// 只依排序欄位比較，同分時依加入（或移入）的先後排列；排序欄位沒變的更新會留在原位。
// tier_score_freq_times 使用 tierScoreFreqTimesTree（tier → score → freq_times），與 AVL 的排序欄位一致。
// ============================================================
import { WordIndexBPlusSystem } from '../word-index/index.js';
/** 邏輯索引名稱 → word-index 的樹 */
const TREES = {
  freq_times: 'freqTimesTree',
  tier_freq_times: 'tierFreqTimesTree',
  tier_score_freq_times: 'tierScoreFreqTimesTree',
};
/** @implements {import('../typedefs.js').IndexEngine} */
export class BPlusTreeIndexEngine {
  system = new WordIndexBPlusSystem({ words: {} });
  has(name) {
    return Object.hasOwn(TREES, name);
  }
  names() {
    return Object.keys(TREES);
  }
  search(name, query = {}) {
    switch (name) {
      case 'freq_times': {
        const { minFreq = -Infinity, maxFreq = Infinity, limit = Infinity } = query;
        return scan(this.tree(name), { freq_times: minFreq }, (r) => r.freq_times <= maxFreq, limit);
      }
      case 'tier_freq_times': {
        const { tier, minFreq = -Infinity, maxFreq = Infinity, limit = Infinity } = query;
        return scan(
          this.tree(name),
          { tier, freq_times: minFreq },
          (r) => r.tier === tier && r.freq_times <= maxFreq,
          limit,
        );
      }
      case 'tier_score_freq_times': {
        const { tier, minScore = -Infinity, maxScore = Infinity, limit = Infinity } = query;
        return scan(
          this.tree(name),
          { tier, score: minScore, freq_times: -Infinity },
          (r) => r.tier === tier && r.score <= maxScore,
          limit,
        );
      }
      default:
        throw new Error(`索引未註冊：${name}`);
    }
  }
  add(record) {
    this.system.insert(record);
  }
  update(oldRecord, newRecord) {
    const { tier, freq_times, score } = newRecord;
    if (!this.system.update(oldRecord.word_key, { tier, freq_times, score })) {
      throw new Error(`[B_PLUS_TREE] 找不到要更新的單字：${oldRecord.word_key}`);
    }
  }
  rebuild(records) {
    this.load(records, {});
  }
  /** 依保存的順序載入（同分的字保留原順序）；鍵集合與 words 不一致時依 words 重新排序 */
  load(records, indexes) {
    this.system = new WordIndexBPlusSystem({
      words: Object.fromEntries(records.map((r) => [r.word_key, r])),
    });
    for (const [name, tree] of Object.entries(TREES)) {
      const keys = indexes?.[name];
      if (sameKeySet(keys, this.system.words)) this.system.fromKeyArray(tree, keys);
    }
  }
  snapshot() {
    const out = {};
    for (const [name, tree] of Object.entries(TREES)) out[name] = this.system.toKeyArray(tree);
    return out;
  }
  tree(name) {
    return this.system[TREES[name]];
  }
}
/** 從第一筆 ≥ probe 的紀錄開始，沿葉節點鏈往右取，直到不符合 inRange 或取滿 limit */
function scan(tree, probe, inRange, limit) {
  const out = [];
  if (limit <= 0) return out;
  const { match, leaf, wrapped } = tree.search(probe);
  if (!match || wrapped) return out; // 全部都小於 probe
  let i = leaf.records.indexOf(match);
  for (let l = leaf; l; l = l.next, i = 0) {
    for (; i < l.records.length; i++) {
      const r = l.records[i];
      if (!inRange(r)) return out;
      out.push(r.word_key);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
function sameKeySet(keys, words) {
  if (!Array.isArray(keys)) return false;
  const total = Object.keys(words).length;
  if (keys.length !== total) return false;
  const seen = new Set(keys);
  return seen.size === total && keys.every((k) => Object.hasOwn(words, k));
}
