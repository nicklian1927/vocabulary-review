// ============================================================
// 依學習主題分類的 localStorage
//
// 每個學習頁面（內容模組）有自己的命名空間，key 一律加上前綴，避免不同主題互相覆蓋或清除：
//   studio:<主題>:record:<檔名>     學習紀錄（例：studio:vocabulary:record:verb-1-100）
//   studio:<主題>:offline:<網址>    離線快取
//   studio:<主題>:pref:<名稱>       偏好設定（例：朗讀語音）
//   studio:<主題>:dictation:<檔名>  單字聽寫（輸入學習模式）的輪次與結果
// 「清除全部紀錄」只移除目前主題前綴的 key，其他主題與其他網站資料不受影響。
//
// 一個頁面只有一個主題：createStudio() 啟動時呼叫 configureStorage(content.id)。
// ============================================================

let namespace = 'default';

export const STORAGE_KINDS = { record: 'record', offline: 'offline', pref: 'pref', dictation: 'dictation' };

/** 設定目前頁面的主題（只能是英數字、- 或 _） */
export function configureStorage(ns) {
  if (!/^[A-Za-z0-9_-]+$/.test(String(ns || ''))) throw new Error(`主題名稱不正確：${ns}`);
  namespace = ns;
}

export function storageNamespace() {
  return namespace;
}

/** 目前主題所有 key 的共同前綴 */
export function namespacePrefix() {
  return `studio:${namespace}:`;
}

/** 完整的 localStorage key：studio:<主題>:<種類>:<名稱> */
export function storageKey(kind, name) {
  return `${namespacePrefix()}${kind}:${name}`;
}

export function getItem(kind, name) {
  return window.localStorage.getItem(storageKey(kind, name));
}

export function setItem(kind, name, value) {
  window.localStorage.setItem(storageKey(kind, name), value);
}

export function removeItem(kind, name) {
  window.localStorage.removeItem(storageKey(kind, name));
}

/** 目前主題的所有 key（完整 key） */
export function namespaceKeys() {
  const prefix = namespacePrefix();
  const keys = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && k.startsWith(prefix)) keys.push(k);
  }
  return keys;
}

/** 清除目前主題的所有資料（學習紀錄與離線快取），回傳清除的項目數；其他主題不受影響 */
export function clearNamespace() {
  const keys = namespaceKeys();
  for (const k of keys) window.localStorage.removeItem(k);
  return keys.length;
}

/**
 * 舊版資料搬移（分類之前只有單字頁面）：
 *   - 沒有前綴、內容是學習紀錄的 key（例：verb-1-100）→ studio:<主題>:record:<key>
 *   - offline-cache:<網址> → studio:<主題>:offline:<網址>
 * 目標已存在時保留目標、刪除舊資料。只應由原本就使用這些資料的主題呼叫。
 * @param {(value: any) => boolean} isRecord 判斷內容是否為學習紀錄
 * @returns {number} 搬移的項目數
 */
export function migrateLegacyKeys(isRecord) {
  const moves = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (!k || k.startsWith('studio:')) continue;
    if (k.startsWith('offline-cache:')) {
      moves.push([k, storageKey(STORAGE_KINDS.offline, k.slice('offline-cache:'.length))]);
      continue;
    }
    try {
      if (isRecord(JSON.parse(window.localStorage.getItem(k)))) {
        moves.push([k, storageKey(STORAGE_KINDS.record, k)]);
      }
    } catch {
      // 不是 JSON：不是學習紀錄，不處理
    }
  }
  for (const [from, to] of moves) {
    if (window.localStorage.getItem(to) === null) window.localStorage.setItem(to, window.localStorage.getItem(from));
    window.localStorage.removeItem(from);
  }
  return moves.length;
}
