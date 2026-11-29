// ============================================================
// 預載全部（離線用）：把離線操作需要的資料都存進 localStorage
//   - config.json、策略檔、初始樣板、檔案清單、所有內容檔 → 離線快取（offline-cache:<網址>）
//   - 每個內容檔的學習紀錄檔 learning_state/<檔名>_learning_state.json → 直接存成該檔案的學習紀錄
//     （localStorage 已有紀錄的不覆蓋，避免蓋掉尚未下載的作答）
// 之後網路失敗時，讀取會自動改用這些快取。
// ============================================================
import { looksLikeLearningState } from '../../src/index.js';
import { fetchJsonAndCache, fetchJsonNoCache } from './fetch.js';
import { hasLearningRecord, saveLearningRecord, storageKeyFor } from './learning-record.js';
import { buildRecordFilePath, parseFileList } from './site-config.js';

const CONCURRENCY = 4;

/**
 * @param {object} settings loadSiteSettings() 的結果
 * @param {(json: any) => { title: string }} parse 內容模組的解析函式（確認內容檔可用、取得 title）
 * @param {(done: number, total: number) => void} [onProgress]
 * @returns {Promise<{ files: string[], titles: Record<string,string>, contentCached: number,
 *   recordsLoaded: number, recordsKept: number, recordsMissing: number, failures: string[] }>}
 */
export async function preloadAllForOffline(settings, parse, onProgress = () => {}) {
  const failures = [];

  // 1. 設定、策略檔、樣板（本機檔案；失敗只記錄，不中斷）
  const localFiles = [
    settings.configUrl,
    settings.templatePath,
    ...settings.strategies.filter((s) => typeof s === 'string'),
  ];
  for (const url of localFiles) {
    try {
      await fetchJsonAndCache(url, 4000);
    } catch (err) {
      failures.push(`${url}（${err.message}）`);
    }
  }

  // 2. 檔案清單（失敗就無法繼續）
  let files;
  try {
    files = parseFileList(await fetchJsonAndCache(settings.manifestUrl), settings.baseUrl, settings.manifestUrl);
  } catch (err) {
    throw new Error(`無法讀取檔案清單 ${settings.manifestUrl}（${err.message}）`);
  }

  // 3. 每個內容檔 + 它的學習紀錄檔
  const result = {
    files,
    titles: {},
    contentCached: 0,
    recordsLoaded: 0,
    recordsKept: 0,
    recordsMissing: 0,
    failures,
  };
  let done = 0;
  onProgress(done, files.length);
  const queue = [...files];
  const worker = async () => {
    while (queue.length) {
      const path = queue.shift();
      try {
        result.titles[path] = parse(await fetchJsonAndCache(path)).title;
        result.contentCached += 1;
      } catch (err) {
        failures.push(`${path}（${err.message}）`);
      }
      const key = storageKeyFor(path);
      if (hasLearningRecord(key)) {
        result.recordsKept += 1;
      } else {
        try {
          const record = await fetchJsonNoCache(buildRecordFilePath(path, settings.recordFolder), 8000);
          if (!looksLikeLearningState(record)) throw new Error('格式不正確');
          saveLearningRecord(key, record);
          result.recordsLoaded += 1;
        } catch {
          result.recordsMissing += 1; // 沒有學習紀錄檔：之後會用初始樣板（已快取）建立
        }
      }
      onProgress(++done, files.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, files.length) }, worker));
  return result;
}
