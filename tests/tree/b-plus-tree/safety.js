/**
 * B+ Tree 套件：刪除/更新定位安全性（泛型資料，不依賴 word 物件）
 * 流程：用舊紀錄的排序值定位相等鍵群 → 群內逐筆以注入的 identify 比對 → 完全一致才刪除
 * 驗收：只刪掉目標那一筆，其餘紀錄的順序與物件指標完全不變
 */
import { test } from '../../shared/runner.js';
import {
  BASE,
  CROSS_LEAF,
  buildTree,
  byId,
  snap,
  expectOnlyRemoved,
  expectUnchanged,
  fail,
} from './helpers.js';

// 三個欄位完全相同、只有 id 不同的雙胞胎資料（a5 / b1），value、tag 皆相同
// x1 排在雙胞胎之前、y1 排在之後
const TWINS = [
  { id: 'x1', value: 0, tag: 0 },
  { id: 'a5', value: 1, tag: 15 },
  { id: 'b1', value: 1, tag: 15 },
  { id: 'y1', value: 99, tag: 99 },
];
// 補在前面的資料，讓 a5 落在第 1 個葉節點最後、b1 落在第 2 個葉節點開頭
const PAD = [
  { id: 'p1', value: 0, tag: 0 },
  { id: 'p2', value: 0, tag: 0 },
];

export default function safetySuite(F) {
  const G = 'B+ Tree 刪除定位安全性';
  const { key: crossKey, partner } = CROSS_LEAF;

  test(F, G, '排序值相同、id 不同 → 不可刪除', () => {
    const tree = buildTree(BASE);
    const target = byId(BASE, crossKey);
    const before = snap(tree);
    if (tree.deleteByRecord({ ...target, id: 'zz' }) !== false) fail('應回傳 false');
    expectUnchanged(before, snap(tree));
  });

  for (const [dir, v] of [
    ['在真正位置之前', -1],
    ['在真正位置之後', 9999],
  ]) {
    test(F, G, `id 相同、排序值不同（位置${dir}）→ 不可刪除`, () => {
      const tree = buildTree(BASE);
      const target = byId(BASE, crossKey);
      const before = snap(tree);
      const wrongPos = { ...target, value: v };
      if (tree.deleteByRecord(wrongPos) !== false) fail('應回傳 false（不可只憑 id 掃到別處刪除）');
      expectUnchanged(before, snap(tree));
    });
  }

  test(F, G, 'id、排序值相同，但非排序欄位（tag）不一致（過期副本）→ 不可刪除', () => {
    const tree = buildTree(BASE);
    const target = byId(BASE, crossKey);
    const before = snap(tree);
    const stale = { ...target, tag: target.tag + 1 };
    if (tree.deleteByRecord(stale) !== false) fail('應回傳 false（所有欄位都必須一致）');
    expectUnchanged(before, snap(tree));
  });

  test(F, G, `相等鍵群刪後面那筆（${partner}），前面的 ${crossKey} 不受影響`, () => {
    const tree = buildTree(BASE);
    const target = byId(BASE, partner);
    const before = snap(tree);
    if (tree.deleteByRecord(target) !== true) fail('應回傳 true');
    expectOnlyRemoved(before, snap(tree), target);
  });

  test(F, G, '用不同物件但所有欄位相同（副本）→ 刪除 id 相符的那筆', () => {
    const tree = buildTree(BASE);
    const target = byId(BASE, partner);
    const before = snap(tree);
    if (tree.deleteByRecord({ ...target }) !== true) fail('應回傳 true');
    expectOnlyRemoved(before, snap(tree), target);
  });

  test(F, G, '相等鍵群跨越 3 個以上葉節點，逐一刪除群內每一筆', () => {
    const tree = buildTree(BASE);
    const src = byId(BASE, crossKey);
    const recordsById = { [crossKey]: src, [partner]: byId(BASE, partner) };

    for (let i = 1; i <= 7; i++) {
      const rec = { id: `e${i}`, value: src.value, tag: src.tag + 100 + i };
      recordsById[rec.id] = rec;
      tree.insertRecord(rec);
    }

    const group = snap(tree).filter((r) => r.value === src.value);
    const leaves = new Set();
    for (let l = tree.firstLeaf; l; l = l.next) {
      if (l.records.some((r) => group.includes(r))) leaves.add(l);
    }
    if (leaves.size < 3) fail(`相等鍵群只跨 ${leaves.size} 個葉節點，測試資料不足`);

    for (const id of ['e4', 'e7', crossKey, 'e1', partner, 'e6', 'e2', 'e3', 'e5']) {
      const before = snap(tree);
      const target = recordsById[id];
      if (tree.deleteByRecord(target) !== true) fail(`${id} 應回傳 true`);
      expectOnlyRemoved(before, snap(tree), target);
    }
  });

  test(F, G, '更新時舊紀錄已不在樹中 → 不可誤刪剛插入的新紀錄', () => {
    const tree = buildTree(BASE);
    const src = byId(BASE, 'r7');
    tree.deleteByRecord(src);
    const oldGhost = { ...src, value: src.value + 2 }; // 已不存在於樹中
    const newRec = { ...src, value: src.value + 2 }; // 與舊紀錄 id、所有欄位都相同
    tree.updateByRecord(oldGhost, newRec);
    const hits = snap(tree).filter((r) => r.id === 'r7');
    if (hits.length !== 1 || hits[0] !== newRec) fail(`樹中 r7 應只剩新紀錄 1 筆，實際 ${hits.length} 筆`);
  });

  // ---- 三欄位完全相同（a5 / b1）----
  for (const [name, delId, keepId] of [
    ['刪後面的 b1，前面的 a5 不可被刪', 'b1', 'a5'],
    ['刪前面的 a5，後面的 b1 不可被刪', 'a5', 'b1'],
  ]) {
    test(F, G, `三欄位完全相同（a5 / b1）：${name}`, () => {
      const tree = buildTree(TWINS);
      const keep = byId(TWINS, keepId);
      const del = byId(TWINS, delId);
      const before = snap(tree);
      if (tree.deleteByRecord(del) !== true) fail('應回傳 true');
      expectOnlyRemoved(before, snap(tree), del);
      if (!snap(tree).includes(keep)) fail(`誤刪了 ${keep.id}`);
    });
  }

  test(F, G, '三欄位完全相同（a5 / b1）：分在不同葉節點時刪 b1', () => {
    const all = [...TWINS, ...PAD];
    const tree = buildTree(all);
    const a5 = byId(all, 'a5');
    const b1 = byId(all, 'b1');

    let aLeaf, bLeaf;
    for (let l = tree.firstLeaf; l; l = l.next) {
      if (l.records.includes(a5)) aLeaf = l;
      if (l.records.includes(b1)) bLeaf = l;
    }
    if (aLeaf === bLeaf) fail('測試資料未讓 a5 / b1 分在不同葉節點');

    const before = snap(tree);
    if (tree.deleteByRecord(b1) !== true) fail('應回傳 true');
    expectOnlyRemoved(before, snap(tree), b1);
    if (!snap(tree).includes(a5)) fail('誤刪了 a5');
  });

  test(F, G, '三欄位完全相同（a5 / b1）：更新 b1（調整與不調整）不可動到 a5', () => {
    const tree = buildTree(TWINS);
    const a5 = byId(TWINS, 'a5');
    const b1 = byId(TWINS, 'b1');

    // 不調整：只改非排序欄位 tag，位置不變，原地替換
    const noAdjustNew = { ...b1, tag: 77 };
    if (!tree.replaceRecord(b1, noAdjustNew)) fail('replaceRecord 應回傳 true');
    if (!snap(tree).includes(a5)) fail('a5 被動到了（不調整階段）');

    // 調整：改排序欄位 value，先插新位置再刪舊位置
    const adjustNew = { ...noAdjustNew, value: 50 };
    tree.updateByRecord(noAdjustNew, adjustNew);
    if (!snap(tree).includes(a5)) fail('a5 被動到了（調整階段）');
  });
}
