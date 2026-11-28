// ============================================================
// 單字紀錄（WordRecord）的共用工具：全專案共用（資料調用層、Domain、B+ Tree 單字索引）
// ============================================================
/**
 * 兩筆紀錄是否為同一筆且資料一致：
 * - 同一個物件 → 是
 * - 否則 word_key 必須相同，且所有欄位（tier、freq_times、score…）的數量與值都一致才算是
 *   → 排序值相同但 word_key 不同（例如 a5 / b1）不會誤判
 *   → word_key 相同但任何欄位不一致（例如過期副本）也不會誤判
 */
export function isSameRecord(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  if (b.word_key === undefined || a.word_key !== b.word_key) return false;
  const aKeys = Object.keys(a);
  if (aKeys.length !== Object.keys(b).length) return false;
  return aKeys.every((k) => a[k] === b[k]);
}
