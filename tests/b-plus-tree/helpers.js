/**
 * B+ Tree 套件隔離單元測試共用工具：
 * 只用泛型資料（id / value / tag），完全不 import WordRecord / WordIndexBPlusSystem，
 * 用來證明 comparator / identify / toKey 可以在不認識任何物件型別的情況下被注入使用
 */
import { BPlusTree } from '../../src/b-plus-tree/index.js';

export const comparator = (a, b) => a.value - b.value;

export function identify(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (b.id === undefined || a.id !== b.id) return false;

  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every((k) => a[k] === b[k]);
}

export const toKey = (record) => record.id;

// 12 筆，value 由小到大即為 r1 ~ r12；葉容量 4 → [r1 r2 r3 r4] [r5 r6 r7 r8] [r9 r10 r11 r12]
// 相等值：r2/r3（2，同葉節點）、r4/r5（3，跨葉節點）、r8/r9（7，跨葉節點）
export const BASE = [
  { id: 'r1', value: 1, tag: 100 },
  { id: 'r2', value: 2, tag: 101 },
  { id: 'r3', value: 2, tag: 102 },
  { id: 'r4', value: 3, tag: 103 },
  { id: 'r5', value: 3, tag: 104 },
  { id: 'r6', value: 5, tag: 105 },
  { id: 'r7', value: 6, tag: 106 },
  { id: 'r8', value: 7, tag: 107 },
  { id: 'r9', value: 7, tag: 108 },
  { id: 'r10', value: 8, tag: 109 },
  { id: 'r11', value: 9, tag: 110 },
  { id: 'r12', value: 10, tag: 111 },
];

/** 相等鍵跨葉節點的一組（r4 在前一個葉節點最後，r5 在下一個葉節點開頭） */
export const CROSS_LEAF = { key: 'r4', partner: 'r5' };

export function buildTree(records) {
  const map = {};
  for (const r of records) map[r.id] = r;
  const tree = new BPlusTree({ comparator, identify, toKey });
  tree.fromKeyArray(
    records.map((r) => r.id),
    map,
  );
  return tree;
}

export function byId(records, id) {
  return records.find((r) => r.id === id);
}

/** 依葉節點鏈取出所有紀錄物件 */
export function snap(tree) {
  const a = [];
  for (let l = tree.firstLeaf; l; l = l.next) a.push(...l.records);
  return a;
}

export function fail(msg) {
  throw new Error(msg);
}

/** 只刪掉 removed 那一筆，其餘紀錄的順序與物件指標完全不變 */
export function expectOnlyRemoved(before, after, removed) {
  const exp = before.filter((r) => r !== removed);
  if (after.length !== exp.length || after.some((r, i) => r !== exp[i])) {
    fail(
      `刪除結果不符\n      預期 ${exp.map((r) => r.id).join(',')}\n      實際 ${after
        .map((r) => r.id)
        .join(',')}`,
    );
  }
}

export function expectUnchanged(before, after) {
  if (after.length !== before.length || after.some((r, i) => r !== before[i])) {
    fail('不應刪除任何紀錄，但索引內容已改變');
  }
}
