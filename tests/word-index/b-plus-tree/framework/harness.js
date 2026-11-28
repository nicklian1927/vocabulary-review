/**
 * 測試共用工具：建立系統、參考模型、各項驗收檢查
 * - 與排序策略無關：策略差異由 fixture 的 strategy.sortFields 決定
 * - 與索引結構無關：結構專屬的監看與檢查由「索引結構轉接器」提供（見 useIndex）
 */
import { WordIndexBPlusSystem } from '../../../../src/word-index/index.js';

export const ALL_TREES = ['freqTimesTree', 'tierScoreTree', 'tierFreqTimesTree', 'tierScoreFreqTimesTree'];
export const FIELDS = ['tier', 'freq_times', 'score'];

export function fail(msg) {
  throw new Error(msg);
}
export const eqArr = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

// ---------- 索引結構轉接器 ----------
// 轉接器介面（例：tests/word-index/indexes/b-plus-tree/adapter.js）
//   name                         結構名稱
//   watchAdjust(tree, onAdjust)  監看「需要調整位置」的操作，每發生一次呼叫 onAdjust()
//   invariants(S, sys)           結構專屬的一致性檢查（checkAll 最後會呼叫）
let INDEX = null;
export function useIndex(adapter) {
  INDEX = adapter;
}
function requireIndex() {
  if (!INDEX) fail('尚未指定索引結構轉接器（請在 run.js 呼叫 useIndex）');
  return INDEX;
}

// ---------- 策略相關的推導 ----------
/** 依排序欄位建立比較器（依序比對，不相加） */
export const makeCmp = (sortFields) => (a, b) => {
  for (const f of sortFields) if (a[f] !== b[f]) return a[f] - b[f];
  return 0;
};
/** 不參與排序的欄位 */
export const nonSortFields = (S) => FIELDS.filter((f) => !S.sortFields.includes(f));
/** 修改是否動到排序欄位（= 是否需要調整位置） */
export const changesSort = (S, rec, patch) =>
  S.sortFields.some((f) => patch[f] !== undefined && patch[f] !== rec[f]);
/** 排序欄位中的最後一個（例如 tierFreqTimes 的 freq_times） */
export const lastSortField = (S) => S.sortFields[S.sortFields.length - 1];

// ---------- 參考模型（陣列版，模擬同一套規則） ----------
// 建構 = 穩定排序；新增 / 需調整的編輯 = 插在所有相等鍵之後；不需調整的編輯 = 原地替換；刪除 = 移除
export class Model {
  constructor(S, list) {
    this.cmp = makeCmp(S.sortFields);
    this.arr = list.map((w) => ({ ...w })).sort(this.cmp);
  }
  _insertAfterEquals(w) {
    let i = this.arr.findIndex((x) => this.cmp(w, x) < 0);
    if (i === -1) i = this.arr.length;
    this.arr.splice(i, 0, { ...w });
  }
  insert(w) {
    this._insertAfterEquals(w);
  }
  update(key, patch) {
    const i = this.arr.findIndex((x) => x.word_key === key);
    if (i === -1) return;
    const old = this.arr[i];
    const neu = { ...old };
    for (const f of FIELDS) if (patch[f] !== undefined) neu[f] = patch[f];
    if (this.cmp(old, neu) === 0) this.arr[i] = neu;
    else {
      this.arr.splice(i, 1);
      this._insertAfterEquals(neu);
    }
  }
  delete(key) {
    const i = this.arr.findIndex((x) => x.word_key === key);
    if (i !== -1) this.arr.splice(i, 1);
  }
  keys() {
    return this.arr.map((x) => x.word_key);
  }
}

// ---------- 建立受測系統 ----------
/** 建立系統與模型，並透過轉接器監看受測索引的「調整」次數（用來驗證調整 / 不調整） */
export function setup(S, list) {
  const words = {};
  for (const w of list) words[w.word_key] = { ...w };
  const sys = new WordIndexBPlusSystem({ words });
  const model = new Model(S, list);
  const tree = sys[S.tree];
  sys.adjustCalls = 0;
  requireIndex().watchAdjust(tree, () => {
    sys.adjustCalls += 1;
  });
  return { sys, model, tree };
}

// ---------- 驗收檢查 ----------
/**
 * 整體一致性
 * - 通用：順序與模型一致、排序正確、鍵集合與 words 一致、所有索引鍵集合同步
 * - 結構專屬：由轉接器的 invariants 檢查
 */
export function checkAll(S, sys, model) {
  const cmp = makeCmp(S.sortFields);
  const keys = sys.toKeyArray(S.tree);

  const exp = model.keys();
  if (!eqArr(keys, exp)) fail(`順序不符\n      預期 ${exp.join(',')}\n      實際 ${keys.join(',')}`);

  for (let i = 1; i < keys.length; i++) {
    if (cmp(sys.words[keys[i - 1]], sys.words[keys[i]]) > 0)
      fail(`排序違反策略：${keys[i - 1]} > ${keys[i]}`);
  }

  const wk = Object.keys(sys.words).sort();
  if (!eqArr([...keys].sort(), wk)) fail(`鍵集合不一致：索引 ${[...keys].sort()} / words ${wk}`);

  for (const t of ALL_TREES) {
    if (t === S.tree) continue;
    if (!eqArr([...sys.toKeyArray(t)].sort(), wk)) fail(`${t} 鍵集合未同步`);
  }

  requireIndex().invariants(S, sys);
}

/** 指定順序（fixture 手算的驗收結果） */
export function expectOrder(S, sys, expected) {
  const keys = sys.toKeyArray(S.tree);
  if (!eqArr(keys, expected))
    fail(`指定順序不符\n      預期 ${expected.join(',')}\n      實際 ${keys.join(',')}`);
}

/** 執行編輯並驗收：調整 / 不調整判斷、欄位已更新、整體一致性 */
export function doUpdate(S, sys, model, key, patch, shouldAdjust) {
  const before = sys.adjustCalls;
  sys.update(key, patch);
  model.update(key, patch);
  const adjusted = sys.adjustCalls > before;
  if (adjusted !== shouldAdjust)
    fail(`調整判斷錯誤：預期${shouldAdjust ? '調整' : '不調整'}，實際${adjusted ? '調整' : '不調整'}`);
  const w = sys.words[key];
  for (const f of FIELDS) if (patch[f] !== undefined && w[f] !== patch[f]) fail(`${key}.${f} 未更新`);
  checkAll(S, sys, model);
}

// ---------- 紀錄陣列比對（與結構無關，搭配結構提供的快照使用） ----------
/** 只刪掉 removed 那一筆，其餘紀錄的順序與物件指標完全不變 */
export function expectOnlyRemoved(before, after, removed) {
  const exp = before.filter((r) => r !== removed);
  if (after.length !== exp.length || after.some((r, i) => r !== exp[i])) {
    fail(
      `刪除結果不符\n      預期 ${exp.map((r) => r.word_key).join(',')}\n      實際 ${after.map((r) => r.word_key).join(',')}`,
    );
  }
}
export function expectUnchanged(before, after) {
  if (after.length !== before.length || after.some((r, i) => r !== before[i]))
    fail('不應刪除任何紀錄，但索引內容已改變');
}
