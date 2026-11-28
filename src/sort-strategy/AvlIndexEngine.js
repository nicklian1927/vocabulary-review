// ============================================================
// 排序策略 AVL_TREE：三個 AVL 單字索引（word-index/avl/AvlWordIndex.js）＋ 仲介層
// 同分時依 freq_times、word_key 排出唯一順序。
// ============================================================
import { createDefaultIndexRegistry } from '../word-index/index.js';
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
/** @implements {import('../typedefs.js').IndexEngine} */
export class AvlIndexEngine {
  registry;
  mediator;
  /**
   * @param {import('./indexes.js').IndexRegistry} [registry] 決定「已設定的索引」（R-67）
   * @param {import('../typedefs.js').IndexMediator} [mediator]
   */
  constructor(registry = createDefaultIndexRegistry(), mediator = new DefaultIndexMediator(registry)) {
    this.registry = registry;
    this.mediator = mediator;
  }
  has(name) {
    return this.registry.has(name);
  }
  names() {
    return this.registry.all().map((index) => index.name);
  }
  search(name, query) {
    return this.registry.get(name).search(query);
  }
  add(record) {
    this.mediator.onAdd(record);
  }
  update(oldRecord, newRecord) {
    this.mediator.onUpdate(oldRecord, newRecord);
  }
  rebuild(records) {
    this.mediator.rebuildAll(records);
  }
  /** 依保存的順序載入；與 words 不一致（例如手動編輯過、或由其他排序策略產生）時重新排序（8.3） */
  load(records, indexes) {
    const byKey = new Map(records.map((r) => [r.word_key, r]));
    for (const index of this.registry.all()) {
      const sorted = indexes?.[index.name]?.map((k) => byKey.get(k));
      if (!sorted || sorted.length !== records.length || !isStrictlySorted(sorted, index.compare)) {
        this.rebuild(records);
        return;
      }
      index.build(sorted);
    }
  }
  snapshot() {
    const out = {};
    for (const index of this.registry.all()) out[index.name] = index.toArray();
    return out;
  }
}
function isStrictlySorted(records, compare) {
  for (let i = 0; i < records.length; i++) {
    if (!records[i]) return false;
    if (i > 0 && compare(records[i - 1], records[i]) >= 0) return false;
  }
  return true;
}
