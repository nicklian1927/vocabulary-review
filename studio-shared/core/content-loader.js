// ============================================================
// 讀取內容檔（單字檔等）：下載 JSON 後交給內容模組的 parse() 解析；同一個檔案只下載一次
// ============================================================
import { extractFileName, fetchJson } from './fetch.js';

const cache = new Map();

/**
 * @param {string} path
 * @param {(json: any) => { title: string, description?: string, items: Record<string, any> }} parse 內容模組的解析函式
 */
export function loadContentFile(path, parse) {
  if (!cache.has(path)) {
    const pending = (async () => {
      let json;
      try {
        json = await fetchJson(path, 8000);
      } catch (err) {
        throw new Error(`讀取 ${path} 失敗（${err.message}）`);
      }
      return parse(json);
    })();
    cache.set(path, pending);
    pending.catch(() => cache.delete(path)); // 失敗時下次重試
  }
  return cache.get(path);
}

/** 下拉選單用的名稱：內容檔的 title；讀不到時用檔名 */
export async function loadContentTitle(path, parse) {
  try {
    return (await loadContentFile(path, parse)).title || extractFileName(path);
  } catch {
    return extractFileName(path);
  }
}
