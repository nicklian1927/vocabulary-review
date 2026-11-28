// ============================================================
// 資料調用層：WordDataAccess + 仲介層 IndexMediator（規格書 4.3、4.5，R-64～R-67）
// Domain 讀寫 words 的唯一入口。
// ============================================================
/** 仲介層：新增與更新都經過這裡，對所有已設定的索引重新排序（R-65） */
export class DefaultIndexMediator {
  registry;
  constructor(registry) {
    this.registry = registry;
  }
  onAdd(record) {
    for (const index of this.registry.all()) index.insert(record);
  }
  onUpdate(oldRecord, newRecord) {
    for (const index of this.registry.all()) {
      index.remove(oldRecord);
      index.insert(newRecord);
    }
  }
  rebuildAll(records) {
    for (const index of this.registry.all()) {
      index.build([...records].sort((a, b) => index.compare(a, b)));
    }
  }
}
export class LocalWordDataAccess {
  registry;
  mediator;
  words = {};
  constructor(registry, mediator = new DefaultIndexMediator(registry)) {
    this.registry = registry;
    this.mediator = mediator;
  }
  get(wordKey) {
    return Object.prototype.hasOwnProperty.call(this.words, wordKey) ? this.words[wordKey] : null;
  }
  all() {
    return Object.values(this.words);
  }
  search(index, query) {
    return this.registry.get(index).search(query);
  }
  addWord(record) {
    if (this.get(record.word_key)) throw new Error(`單字已存在：${record.word_key}`);
    this.words[record.word_key] = Object.freeze({ ...record });
    this.mediator.onAdd(this.words[record.word_key]);
  }
  updateWord(oldRecord, newRecord) {
    if (oldRecord.word_key !== newRecord.word_key) throw new Error('word_key 不一致');
    const current = this.get(oldRecord.word_key);
    if (!current) throw new Error(`單字不存在：${oldRecord.word_key}`);
    if (!sameRecord(current, oldRecord)) {
      throw new Error(`舊資料已過期：${oldRecord.word_key}（請先以 get() 取得最新資料）`);
    }
    const frozen = Object.freeze({ ...newRecord });
    this.mediator.onUpdate(current, frozen);
    this.words[frozen.word_key] = frozen;
  }
  rebuildAll() {
    this.mediator.rebuildAll(this.all());
  }
  load(words, indexes) {
    this.words = words;
    for (const key of Object.keys(words)) words[key] = Object.freeze({ ...words[key] });
    const records = this.all();
    let consistent = true;
    for (const index of this.registry.all()) {
      const keys = indexes[index.name];
      const sorted = keys?.map((k) => words[k]);
      if (!sorted || sorted.length !== records.length || !isStrictlySorted(sorted, index.compare)) {
        consistent = false;
        break;
      }
      index.build(sorted);
    }
    // 8.3：indexes 與 words 不一致（例如檔案被手動編輯過）→ 重新排序
    if (!consistent) this.rebuildAll();
  }
  snapshotIndexes() {
    const out = {};
    for (const index of this.registry.all()) out[index.name] = index.toArray();
    return out;
  }
}
function sameRecord(a, b) {
  return (
    a.word_key === b.word_key && a.tier === b.tier && a.freq_times === b.freq_times && a.score === b.score
  );
}
function isStrictlySorted(records, compare) {
  for (let i = 0; i < records.length; i++) {
    if (!records[i]) return false;
    if (i > 0 && compare(records[i - 1], records[i]) >= 0) return false;
  }
  return true;
}
