/**
 * B+ Tree：結構專屬測試
 * - 每筆紀錄都能經索引定位到所在葉節點（update / delete 依賴此性質）
 * - 刪到葉節點變空時，葉節點正確移除並維護鏈結
 */
import { test } from '../../../../shared/runner.js';
import { setup, checkAll, fail } from '../../framework/harness.js';

export default function bPlusTreeStructureSuite(F) {
  const S = F.strategy;
  const G = 'B+ Tree 結構';

  test(F, G, '每筆紀錄都能經索引定位到所在葉節點（update / delete 依賴此性質）', () => {
    const { tree } = setup(S, F.base);
    const miss = [];
    for (let leaf = tree.firstLeaf; leaf; leaf = leaf.next) {
      leaf.records.forEach((rec, idx) => {
        const f = tree._findRecord(rec);
        if (!f || f.leaf !== leaf || f.idx !== idx) miss.push(rec.word_key);
      });
    }
    if (miss.length) fail(`定位不到：${miss.join(', ')}`);
  });

  test(F, G, '刪到葉節點變空（刪掉最後一個葉節點的全部紀錄）', () => {
    const { sys, model, tree } = setup(S, F.base);
    const lastKeys = tree.lastLeaf.records.map((r) => r.word_key);
    for (const k of lastKeys) {
      sys.delete(k);
      model.delete(k);
      checkAll(S, sys, model);
    }
  });
}
