// ============================================================
// 資料調用層：WordDataAccess（規格書 4.3、4.5，R-64～R-67）
// Domain 讀寫 words 的唯一入口；索引的維護交給排序策略的索引引擎。
// ============================================================
import { isSameRecord } from '../record.js';
export class LocalWordDataAccess {
  engine;
  words = {};
  /** @param {import('../typedefs.js').IndexEngine} engine 排序策略的索引引擎（由排序策略的 createEngine() 建立） */
  constructor(engine) {
    if (!engine) throw new Error('LocalWordDataAccess 需要排序策略的索引引擎');
    this.engine = engine;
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
