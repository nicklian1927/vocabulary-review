// ============================================================
// 讀取 JSON（含離線快取）與檔案工具
//
// 離線快取：「預載全部（離線用）」會把需要的檔案存進 localStorage，key = studio:<主題>:offline:<完整網址>。
// fetchJson 先讀網路；網路失敗（離線、逾時、HTTP 錯誤）時改用快取。
// ============================================================

import { getItem, setItem, STORAGE_KINDS } from './storage.js';

export function fetchWithTimeout(url, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { cache: 'no-store', signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

const absoluteUrl = (url) => new URL(url, window.location.href).href;

function readOfflineCache(url) {
  try {
    const raw = getItem(STORAGE_KINDS.offline, absoluteUrl(url));
    return raw === null ? undefined : JSON.parse(raw).data;
  } catch {
    return undefined;
  }
}

function writeOfflineCache(url, data) {
  try {
    setItem(STORAGE_KINDS.offline, absoluteUrl(url), JSON.stringify({ saved_at: new Date().toISOString(), data }));
  } catch (err) {
    throw new Error(`無法寫入離線快取（${err.message}），localStorage 空間可能不足`);
  }
}

/** 這個網址是否已存進離線快取 */
export function isOfflineCached(url) {
  try {
    return getItem(STORAGE_KINDS.offline, absoluteUrl(url)) !== null;
  } catch {
    return false;
  }
}

/** 只讀網路、不寫快取 */
export async function fetchJsonNoCache(url, timeoutMs = 4000) {
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  try {
    return await res.json();
  } catch {
    throw new Error('不是有效的 JSON');
  }
}

/** 讀取 JSON：先讀網路，失敗時改用離線快取；兩者都沒有時拋出網路的錯誤 */
export async function fetchJson(url, timeoutMs = 4000) {
  try {
    return await fetchJsonNoCache(url, timeoutMs);
  } catch (err) {
    const cached = readOfflineCache(url);
    if (cached !== undefined) return cached;
    throw err;
  }
}

/** 預載用：只讀網路，成功後存進離線快取 */
export async function fetchJsonAndCache(url, timeoutMs = 8000) {
  const data = await fetchJsonNoCache(url, timeoutMs);
  writeOfflineCache(url, data);
  return data;
}

// ---------- 路徑與下載 ----------

export function ensureTrailingSlash(url) {
  if (!url) return './';
  return url.endsWith('/') ? url : `${url}/`;
}

export function extractFileName(filePath) {
  const clean = String(filePath || '').split('?')[0];
  const parts = clean.split('/');
  return parts[parts.length - 1] || 'learning_state.json';
}

export function downloadJson(filename, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
