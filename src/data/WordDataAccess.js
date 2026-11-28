// ============================================================
// 資料調用層：WordDataAccess（規格書 4.3、4.5，R-64～R-67）
// Domain 讀寫 words 的唯一入口；索引的維護交給排序策略的索引引擎。
// ============================================================
import { AvlIndexEngine, DefaultIndexMediator } from './AvlIndexEngine.js';
import { IndexRegistry } from './indexes.js';
export { DefaultIndexMediator };
export class LocalWordDataAccess {
  engine;
  words = {};
  /**
   * @param {import('../typedefs.js').IndexEngine | IndexRegistry} [engine]
   *   排序策略的索引引擎；傳入 IndexRegistry 時以 AVL 索引引擎包裝，預設為 AVL
   */
  constructor(engine = new AvlIndexEngine()) {
    this.engine = engine instanceof IndexRegistry ? new AvlIndexEngine(engine) : engine;
  }
  get(wordKey) {
    return Object.hasOwn(this.words, wordKey) ? this.words[wordKey] : null;
  }
  all() {
    return Object.values(this.words);
  }
  search(index, query) {
    return this.engine.search(index, query);
  }
  addWord(record) {
    if (this.get(record.word_key)) throw new Error(`單字已存在：${record.word_key}`);
    this.words[record.word_key] = Object.freeze({ ...record });
    this.engine.add(this.words[record.word_key]);
  }
  updateWord(oldRecord, newRecord) {
    if (oldRecord.word_key !== newRecord.word_key) throw new Error('word_key 不一致');
    const current = this.get(oldRecord.word_key);
    if (!current) throw new Error(`單字不存在：${oldRecord.word_key}`);
    if (!isSameRecord(current, oldRecord)) {
      throw new Error(`舊資料已過期：${oldRecord.word_key}（請先以 get() 取得最新資料）`);
    }
    const frozen = Object.freeze({ ...newRecord });
    this.engine.update(current, frozen);
    this.words[frozen.word_key] = frozen;
  }
  rebuildAll() {
    this.engine.rebuild(this.all());
  }
  load(words, indexes) {
    this.words = words;
    for (const key of Object.keys(words)) words[key] = Object.freeze({ ...words[key] });
    this.engine.load(this.all(), indexes ?? {});
  }
  snapshotIndexes() {
    return this.engine.snapshot();
  }
}
/** 兩筆紀錄是否為同一筆且資料一致：word_key、tier、freq_times、score 全部相同 */
export function isSameRecord(a, b) {
  return (
    a.word_key === b.word_key && a.tier === b.tier && a.freq_times === b.freq_times && a.score === b.score
  );
}
