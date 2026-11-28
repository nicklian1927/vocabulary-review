// ============================================================
// 索引策略（規格書 3.4、3.6、4.5、6.4）
// ============================================================
import { AvlTree } from '../../tree/avl/AvlTree.js';
/** word_key 以字元碼比較，不用 localeCompare，確保各瀏覽器順序一致。 */
export const byKey = (a, b) => (a.word_key < b.word_key ? -1 : a.word_key > b.word_key ? 1 : 0);
export const byFreq = (a, b) => a.freq_times - b.freq_times || byKey(a, b);
export const byTierFreq = (a, b) => a.tier - b.tier || byFreq(a, b);
export const byTierScoreFreq = (a, b) => a.tier - b.tier || a.score - b.score || byFreq(a, b);
/** 以 AVL 樹實作的索引基底。節點直接存不可變的 WordRecord。 */
export class BalancedTreeIndex {
  compare;
  tree;
  constructor(compare) {
    this.compare = compare;
    this.tree = new AvlTree(compare);
  }
  insert(record) {
    this.tree.insert(record);
  }
  remove(record) {
    if (!this.tree.remove(record)) {
      throw new Error(`[${this.name}] 找不到要移除的節點：${record.word_key}（舊資料不正確？）`);
    }
  }
  build(sortedRecords) {
    this.tree.buildFromSorted(sortedRecords);
  }
  toArray() {
    return this.tree.toArray().map((r) => r.word_key);
  }
  size() {
    return this.tree.size();
  }
}
/** freq_times → word_key */
export class FreqTimesIndex extends BalancedTreeIndex {
  name = 'freq_times';
  constructor() {
    super(byFreq);
  }
  search({ minFreq = -Infinity, maxFreq = Infinity, limit = Infinity } = {}) {
    const out = [];
    if (limit <= 0) return out;
    for (const r of this.tree.iterateFrom((r) => r.freq_times >= minFreq)) {
      if (r.freq_times > maxFreq) break;
      out.push(r.word_key);
      if (out.length >= limit) break;
    }
    return out;
  }
}
/** tier → freq_times → word_key */
export class TierFreqTimesIndex extends BalancedTreeIndex {
  name = 'tier_freq_times';
  constructor() {
    super(byTierFreq);
  }
  search({ tier, minFreq = -Infinity, maxFreq = Infinity, limit = Infinity }) {
    const out = [];
    if (limit <= 0) return out;
    for (const r of this.tree.iterateFrom(
      (r) => r.tier > tier || (r.tier === tier && r.freq_times >= minFreq),
    )) {
      if (r.tier !== tier || r.freq_times > maxFreq) break;
      out.push(r.word_key);
      if (out.length >= limit) break;
    }
    return out;
  }
}
/** tier → score → freq_times → word_key */
export class TierScoreFreqTimesIndex extends BalancedTreeIndex {
  name = 'tier_score_freq_times';
  constructor() {
    super(byTierScoreFreq);
  }
  search({ tier, minScore = -Infinity, maxScore = Infinity, limit = Infinity }) {
    const out = [];
    if (limit <= 0) return out;
    for (const r of this.tree.iterateFrom((r) => r.tier > tier || (r.tier === tier && r.score >= minScore))) {
      if (r.tier !== tier || r.score > maxScore) break;
      out.push(r.word_key);
      if (out.length >= limit) break;
    }
    return out;
  }
}
/** 已設定的索引（R-67） */
export class IndexRegistry {
  map = new Map();
  register(strategy) {
    this.map.set(strategy.name, strategy);
    return this;
  }
  has(name) {
    return this.map.has(name);
  }
  get(name) {
    const s = this.map.get(name);
    if (!s) throw new Error(`索引未註冊：${name}`);
    return s;
  }
  all() {
    return [...this.map.values()];
  }
}
/** 預設註冊三個索引（規格書 4.5 的初始化） */
export function createDefaultIndexRegistry() {
  return new IndexRegistry()
    .register(new FreqTimesIndex())
    .register(new TierFreqTimesIndex())
    .register(new TierScoreFreqTimesIndex());
}
