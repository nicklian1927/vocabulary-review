/**
 * fixture 撰寫輔助：讓測試資料以表格 / 字串形式呈現，方便閱讀與調整
 */

/** 表格轉物件陣列：table(["word_key","tier"], [["a1",1], ...]) */
export const table = (header, rows) =>
  rows.map((row) => Object.fromEntries(header.map((h, i) => [h, row[i]])));

/** 以空白分隔的順序字串轉陣列："a1 a2 a3" → ["a1","a2","a3"] */
export const seq = (s) => s.trim().split(/\s+/);

/** 編輯案例：分組、名稱、key、patch、是否調整、預期順序 */
export const edit = (group, name, key, patch, adjust, order) => ({ group, name, key, patch, adjust, order: seq(order) });
