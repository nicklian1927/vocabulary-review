/**
 * B+ Tree 索引結構轉接器：提供框架所需的結構專屬能力
 * - watchAdjust：監看 updateByRecord（需調整位置時才會呼叫）
 * - invariants ：葉節點雙向鏈結、無空葉節點、物件指標為最新、葉節點數不超過索引上限、清空狀態
 * - snap       ：依葉節點鏈取出所有紀錄（樹層級測試用）
 */
import { fail } from '../../framework/harness.js';

/** 依葉節點鏈取出所有紀錄物件 */
export const snap = (tree) => {
  const a = [];
  for (let l = tree.firstLeaf; l; l = l.next) a.push(...l.records);
  return a;
};

export default {
  name: 'b-plus-tree',

  watchAdjust(tree, onAdjust) {
    const orig = tree.updateByRecord.bind(tree);
    tree.updateByRecord = (o, n) => {
      onAdjust();
      return orig(o, n);
    };
  },

  invariants(S, sys) {
    const tree = sys[S.tree];
    let leaf = tree.firstLeaf,
      prev = null,
      n = 0;
    while (leaf) {
      if (leaf.prev !== prev) fail(`葉節點 prev 指標錯誤（第 ${n} 個）`);
      if (leaf.records.length === 0) fail(`存在空葉節點（第 ${n} 個）`);
      for (const rec of leaf.records) {
        if (rec !== sys.words[rec.word_key])
          fail(`${rec.word_key} 在樹中仍是舊物件（未替換為最新 WordRecord）`);
      }
      prev = leaf;
      leaf = leaf.next;
      n++;
    }
    if (tree.lastLeaf !== prev) fail('lastLeaf 指標錯誤');

    const maxLeaves = tree.maxChildren * tree.maxChildren;
    if (n > maxLeaves) fail(`葉節點 ${n} 個，超過索引上限 ${maxLeaves}`);

    if (n === 0 && (tree.root || tree.firstLeaf)) fail('清空後 root / firstLeaf 應為 null');
  },
};
