// ============================================================
// 學習紀錄的保存與載入（介面端負責；函式庫只在記憶體處理學習紀錄）
//
// 每個內容檔（單字檔等）一份紀錄，切換檔案時互不影響。
// localStorage 的 key = studio:<主題>:record:<檔名（省略副檔名）>（見 storage.js），不同學習主題互不影響。
// 載入順序：
//   1. localStorage 有資料 → 使用它
//   2. 沒有 → 讀取 learning_state/<檔名>_learning_state.json，存進 localStorage 後重新走一次 1
//   3. 也沒有 → 讀取 template.json，存進 localStorage 後重新走一次 1
//   4. 以上都失敗 → 拋出錯誤
// 保存與匯出的紀錄不含 indexes：載入時函式庫會依 words 重新排序
// ============================================================
import { looksLikeLearningState } from '../../src/index.js';
import { extractFileName, fetchJson } from './fetch.js';
import { clearNamespace, getItem, removeItem, setItem, storageKey, STORAGE_KINDS } from './storage.js';

const RECORD = STORAGE_KINDS.record;

/** 內容檔路徑 → 紀錄名稱（檔名、省略副檔名）：./a/verb-1-100.json → verb-1-100；完整 key 見 recordStorageKey() */
export function storageKeyFor(contentPath, section = '') {
  const base = extractFileName(contentPath).replace(/\.json$/i, '');
  return section ? `${base}__${section}` : base; // 分區各自一份紀錄：toeic-1__part1
}

/** 移除 indexes（不需要保存；舊紀錄裡有的也一併拿掉） */
function withoutIndexes(learningState) {
  const { indexes, ...rest } = learningState;
  return rest;
}

/** 紀錄名稱 → 完整的 localStorage key（顯示用） */
export function recordStorageKey(key) {
  return storageKey(RECORD, key);
}

function readStorage(key) {
  const raw = getItem(RECORD, key);
  if (raw === null) return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`localStorage 中「${recordStorageKey(key)}」的學習紀錄不是有效的 JSON，可按「重新讀取紀錄」清除後重新載入`);
  }
  if (!looksLikeLearningState(parsed)) {
    throw new Error(`localStorage 中「${recordStorageKey(key)}」的學習紀錄格式不正確，可按「重新讀取紀錄」清除後重新載入`);
  }
  return withoutIndexes(parsed);
}

/** 讀取 JSON 檔；不存在、讀取失敗或不是學習紀錄格式（例如舊版的 progress 格式）→ null */
async function fetchLearningState(url) {
  try {
    const json = await fetchJson(url, 4000); // 網路失敗時使用離線快取（例如樣板）
    return looksLikeLearningState(json) ? withoutIndexes(json) : null;
  } catch {
    return null;
  }
}

/** 寫入 localStorage；空間不足等錯誤會拋出 */
export function saveLearningRecord(key, learningState) {
  try {
    setItem(RECORD, key, JSON.stringify(withoutIndexes(learningState)));
  } catch (err) {
    throw new Error(`無法寫入 localStorage「${recordStorageKey(key)}」：${err.message}`);
  }
}

/** 這個檔案在 localStorage 是否已有學習紀錄 */
export function hasLearningRecord(key) {
  return getItem(RECORD, key) !== null;
}

/** 匯出：從 localStorage 取出這個檔案的學習紀錄；沒有時回傳 null */
export function exportLearningRecord(key) {
  return readStorage(key);
}

/** 重新讀取：移除 localStorage 的紀錄（之後再呼叫 loadLearningRecord 就會從 learning_state 檔或樣板重新載入） */
export function clearLearningRecord(key) {
  removeItem(RECORD, key);
}

/** 清除全部：只清除目前學習主題的 localStorage（學習紀錄與離線快取），回傳清除的項目數；其他主題不受影響 */
export function clearAllLearningRecords() {
  return clearNamespace();
}

/**
 * 依載入順序取得學習紀錄。
 * @returns {Promise<{ key: string, state: object, source: 'localStorage' | 'file' | 'template' }>}
 */
export async function loadLearningRecord({ contentPath, recordPath, templatePath, section = '' }) {
  const key = storageKeyFor(contentPath, section);
  let source = 'localStorage';
  // 最多三輪：localStorage → 學習紀錄檔 → 樣板；每次存進 localStorage 後都回到第 1 步重新讀取
  for (let round = 0; round < 3; round++) {
    const stored = readStorage(key);
    if (stored) return { key, state: stored, source };
    if (source === 'localStorage') {
      source = 'file';
      const fromFile = await fetchLearningState(recordPath);
      if (fromFile) {
        saveLearningRecord(key, fromFile);
        continue;
      }
    }
    if (source === 'file') {
      source = 'template';
      const template = await fetchLearningState(templatePath);
      if (template) {
        saveLearningRecord(key, template);
        continue;
      }
    }
    break;
  }
  throw new Error(
    `無法取得「${key}」的學習紀錄：localStorage 沒有資料，也讀不到 ${extractFileName(recordPath)} 與 ${templatePath}`,
  );
}
