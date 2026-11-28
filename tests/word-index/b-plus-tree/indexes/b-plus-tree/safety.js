/**
 * B+ Tree：刪除定位安全性（直接對 BPlusTree 的 deleteByRecord / updateByRecord 測試）
 * 流程：用舊紀錄的排序值定位相等鍵群 → 群內逐筆比對 word_key 與所有欄位 → 完全一致才刪除
 * 驗收：只刪掉目標那一筆，其餘紀錄的順序與物件指標完全不變
 */
import { test } from '../../../../shared/runner.js';
import {
  setup,
  doUpdate,
  changesSort,
  nonSortFields,
  lastSortField,
  expectOnlyRemoved,
  expectUnchanged,
  fail,
  ALL_TREES,
} from '../../framework/harness.js';
import { snap } from './adapter.js';

// 三個欄位完全相同、只有 word_key 不同的雙胞胎資料（a5 / b1），適用所有策略
// x1 在所有策略下都排在雙胞胎之前、y1 都排在之後
const TWINS = [
  { word_key: 'x1', tier: 1, freq_times: 0, score: 0 },
  { word_key: 'a5', tier: 2, freq_times: 1, score: 15 },
  { word_key: 'b1', tier: 2, freq_times: 1, score: 15 },
  { word_key: 'y1', tier: 3, freq_times: 99, score: 99 },
];
// 補在前面的資料，讓 a5 落在第 1 個葉節點最後、b1 落在第 2 個葉節點開頭
const PAD = [
  { word_key: 'p1', tier: 0, freq_times: 0, score: 0 },
  { word_key: 'p2', tier: 0, freq_times: 0, score: 0 },
];

export default function safetySuite(F) {
  const S = F.strategy;
  const G = 'B+ Tree 刪除定位安全性';
  const { key: crossKey, partner } = F.crossLeaf;
  const sortLast = lastSortField(S);
  const otherField = nonSortFields(S)[0];

  test(F, G, '排序值相同、word_key 不同 → 不可刪除', () => {
    const { sys, tree } = setup(S, F.base);
    const before = snap(tree);
    if (tree.deleteByRecord({ ...sys.words[crossKey], word_key: 'zz' }) !== false) fail('應回傳 false');
    expectUnchanged(before, snap(tree));
  });

  for (const [dir, v] of [
    ['在真正位置之前', -1],
    ['在真正位置之後', 9999],
  ]) {
    test(F, G, `word_key 相同、排序值不同（位置${dir}）→ 不可刪除`, () => {
      const { sys, tree } = setup(S, F.base);
      const before = snap(tree);
      const wrongPos = { ...sys.words[crossKey], [sortLast]: v };
      if (tree.deleteByRecord(wrongPos) !== false) fail('應回傳 false（不可只憑 word_key 掃到別處刪除）');
      expectUnchanged(before, snap(tree));
    });
  }

  // 所有欄位都參與排序的策略（例如 tierScoreFreqTimes）沒有非排序欄位：任何欄位不同都會改變排序值，
  // 已由上面「排序值不同」的案例涵蓋
  if (otherField)
    test(F, G, `word_key、排序值相同，但非排序欄位（${otherField}）不一致（過期副本）→ 不可刪除`, () => {
      const { sys, tree } = setup(S, F.base);
      const before = snap(tree);
      const stale = { ...sys.words[crossKey], [otherField]: sys.words[crossKey][otherField] + 1 };
      if (tree.deleteByRecord(stale) !== false) fail('應回傳 false（所有欄位都必須一致）');
      expectUnchanged(before, snap(tree));
    });

  test(F, G, `相等鍵群刪後面那筆（${partner}），前面的 ${crossKey} 不受影響`, () => {
    const { sys, tree } = setup(S, F.base);
    const before = snap(tree);
    if (tree.deleteByRecord(sys.words[partner]) !== true) fail('應回傳 true');
    expectOnlyRemoved(before, snap(tree), sys.words[partner]);
  });

  test(F, G, '用不同物件但所有欄位相同（副本）→ 刪除 word_key 相符的那筆', () => {
    const { sys, tree } = setup(S, F.base);
    const before = snap(tree);
    if (tree.deleteByRecord({ ...sys.words[partner] }) !== true) fail('應回傳 true');
    expectOnlyRemoved(before, snap(tree), sys.words[partner]);
  });

  test(F, G, '相等鍵群跨越 3 個以上葉節點，逐一刪除群內每一筆', () => {
    const { sys, tree } = setup(S, F.base);
    const src = sys.words[crossKey];
    for (let i = 1; i <= 7; i++) {
      // 有非排序欄位時讓它不同；沒有時插入除了 word_key 外完全相同的紀錄
      const vary = otherField ? { [otherField]: src[otherField] + 100 + i } : {};
      sys.insert({ ...src, word_key: `e${i}`, ...vary });
    }
    const group = snap(tree).filter((r) => S.sortFields.every((f) => r[f] === src[f]));
    const leaves = new Set();
    for (let l = tree.firstLeaf; l; l = l.next) if (l.records.some((r) => group.includes(r))) leaves.add(l);
    if (leaves.size < 3) fail(`相等鍵群只跨 ${leaves.size} 個葉節點，測試資料不足`);
    for (const key of ['e4', 'e7', crossKey, 'e1', partner, 'e6', 'e2', 'e3', 'e5']) {
      const before = snap(tree);
      const target = sys.words[key];
      if (tree.deleteByRecord(target) !== true) fail(`${key} 應回傳 true`);
      expectOnlyRemoved(before, snap(tree), target);
    }
  });

  test(F, G, '更新時舊紀錄已不在樹中 → 不可誤刪剛插入的新紀錄', () => {
    const { sys, tree } = setup(S, F.base);
    const key = F.baseOrder[6];
    const src = sys.words[key];
    tree.deleteByRecord(src);
    const oldGhost = { ...src, [sortLast]: src[sortLast] + 2 }; // 已不存在於樹中
    const newRec = { ...src, [sortLast]: src[sortLast] + 2 }; // 與舊紀錄 word_key、所有欄位都相同
    tree.updateByRecord(oldGhost, newRec);
    const hits = snap(tree).filter((r) => r.word_key === key);
    if (hits.length !== 1 || hits[0] !== newRec)
      fail(`樹中 ${key} 應只剩新紀錄 1 筆，實際 ${hits.length} 筆`);
  });

  // ---- 三欄位完全相同（a5 / b1）----
  const allSnap = (sys) => ALL_TREES.map((t) => snap(sys[t]));
  const expectOnlyRemovedAll = (sys, before, removed, keep) => {
    allSnap(sys).forEach((after, i) => {
      expectOnlyRemoved(before[i], after, removed);
      if (!after.includes(keep)) fail(`${ALL_TREES[i]} 誤刪了 ${keep.word_key}`);
    });
  };

  for (const [name, delKey, keepKey] of [
    ['刪後面的 b1，前面的 a5 不可被刪', 'b1', 'a5'],
    ['刪前面的 a5，後面的 b1 不可被刪', 'a5', 'b1'],
  ]) {
    test(F, G, `三欄位完全相同（a5 / b1）：${name}（三棵樹）`, () => {
      const { sys } = setup(S, TWINS);
      const keep = sys.words[keepKey],
        del = sys.words[delKey];
      const before = allSnap(sys);
      if (sys.delete(delKey) !== true) fail('應回傳 true');
      expectOnlyRemovedAll(sys, before, del, keep);
    });
  }

  test(F, G, '三欄位完全相同（a5 / b1）：分在不同葉節點時刪 b1（三棵樹）', () => {
    const { sys, tree } = setup(S, [...TWINS, ...PAD]);
    let aLeaf, bLeaf;
    for (let l = tree.firstLeaf; l; l = l.next) {
      if (l.records.includes(sys.words.a5)) aLeaf = l;
      if (l.records.includes(sys.words.b1)) bLeaf = l;
    }
    if (aLeaf === bLeaf) fail('測試資料未讓 a5 / b1 分在不同葉節點');
    const keep = sys.words.a5,
      del = sys.words.b1;
    const before = allSnap(sys);
    if (sys.delete('b1') !== true) fail('應回傳 true');
    expectOnlyRemovedAll(sys, before, del, keep);
  });

  test(F, G, '三欄位完全相同（a5 / b1）：編輯 b1（調整與不調整）不可動到 a5（三棵樹）', () => {
    const { sys, model } = setup(S, TWINS);
    const a5 = sys.words.a5;
    const noAdjust = otherField ? { [otherField]: 77 } : {};
    const adjust = { [sortLast]: 50 };
    doUpdate(S, sys, model, 'b1', noAdjust, changesSort(S, sys.words.b1, noAdjust));
    doUpdate(S, sys, model, 'b1', adjust, changesSort(S, sys.words.b1, adjust));
    for (const t of ALL_TREES) if (!snap(sys[t]).includes(a5)) fail(`${t} 中的 a5 被動到了`);
  });
}
