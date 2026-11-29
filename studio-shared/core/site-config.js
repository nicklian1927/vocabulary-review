// ============================================================
// 頁面設定（config.json）、內容檔清單（manifest.json）、策略檔、學習紀錄檔路徑
// 與學習內容無關：每個學習頁面都用同一份流程，內容的解析交給內容模組。
// ============================================================
import { ensureTrailingSlash, fetchJson } from './fetch.js';

export const DEFAULT_RECORD_FOLDER = 'learning_state';
const DEFAULT_TEMPLATE_FILE = './template.json';
const DEFAULT_STRATEGIES = [
  './FORGETTING_CURVE.json',
  './NEW_WORD_SPRINT.json',
  { strategy_id: 'RANDOM_TIER', strategy_name: '隨機階層型', scheduler: 'RANDOM_TIER' },
];

const text = (v) => String(v ?? '').trim();

/**
 * ./dir/verb.json → ./dir/learning_state/verb_learning_state.json
 * 有分區（section）時：./dir/toeic-1.json + part1 → ./dir/learning_state/toeic-1__part1_learning_state.json
 */
export function buildRecordFilePath(contentPath, recordFolder = DEFAULT_RECORD_FOLDER, section = '') {
  const clean = String(contentPath || '').trim();
  const queryIdx = clean.indexOf('?');
  const base = (queryIdx >= 0 ? clean.slice(0, queryIdx) : clean).replace(/\.json$/i, '');
  const recordName = `${base}${section ? `__${section}` : ''}_learning_state.json`;
  const lastSlash = recordName.lastIndexOf('/');
  if (lastSlash >= 0) {
    return `${recordName.slice(0, lastSlash)}/${recordFolder}/${recordName.slice(lastSlash + 1)}`;
  }
  return `./${recordFolder}/${recordName}`;
}

function resolveFileUrl(baseUrl, entry) {
  const raw =
    typeof entry === 'string'
      ? entry.trim()
      : String(entry?.path || entry?.url || entry?.file || entry?.filename || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw) || raw.startsWith('./') || raw.startsWith('/')) return raw;
  return `${ensureTrailingSlash(baseUrl)}${raw}`;
}

const isContentFile = (p) =>
  p && p.toLowerCase().endsWith('.json') && !/_(review|learning_state)\.json$/i.test(p);

/**
 * 讀取頁面的 config.json；讀不到時使用預設值。
 * 內容來源寫在 `content`（舊版的 `vocab` 也接受）；`defaults` 原樣交給內容模組使用。
 * @returns {Promise<{ configUrl: string, baseUrl: string, manifestUrl: string, defaults: object,
 *   recordFolder: string, templatePath: string, strategies: Array<string|object>, sortStrategyId?: string }>}
 */
export async function loadSiteSettings(configUrl = './config.json') {
  let cfg = {};
  try {
    cfg = (await fetchJson(configUrl, 3000)) || {};
  } catch {
    // 沒有 config.json 時使用預設值
  }
  const sourceCfg = [cfg.content, cfg.vocab].find((v) => v && typeof v === 'object') ?? {};
  let baseUrl = './';
  if (text(sourceCfg.baseUrl)) baseUrl = ensureTrailingSlash(text(sourceCfg.baseUrl));
  else if (text(sourceCfg.folderName)) {
    baseUrl = ensureTrailingSlash(`./${text(sourceCfg.folderName).replace(/^\/+|\/+$/g, '')}`);
  }
  const recordCfg = cfg.learningRecord && typeof cfg.learningRecord === 'object' ? cfg.learningRecord : {};
  return {
    configUrl,
    baseUrl,
    manifestUrl: resolveFileUrl(baseUrl, text(sourceCfg.manifestFile) || 'manifest.json'),
    defaults: cfg.defaults && typeof cfg.defaults === 'object' ? cfg.defaults : {},
    recordFolder: text(recordCfg.folder || recordCfg.reviewFolder) || DEFAULT_RECORD_FOLDER,
    templatePath: text(recordCfg.templateFile) || DEFAULT_TEMPLATE_FILE,
    strategies: Array.isArray(cfg.strategies) && cfg.strategies.length ? cfg.strategies : DEFAULT_STRATEGIES,
    sortStrategyId: typeof cfg.sortStrategyId === 'string' ? cfg.sortStrategyId : undefined,
  };
}

/**
 * manifest 內容 → 內容檔網址清單。
 * 接受：["a.json", …]、{ "files": [...] } 或 { "items": [...] }；每項可為檔名、相對 / 絕對路徑，
 * 或 { path | url | file | filename }。相對檔名以 manifest 所在的 baseUrl 為準。清單為空時拋錯。
 */
export function parseFileList(data, baseUrl, manifestUrl) {
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.files)
      ? data.files
      : Array.isArray(data?.items)
        ? data.items
        : [];
  const files = Array.from(new Set(rawList.map((entry) => resolveFileUrl(baseUrl, entry)).filter(isContentFile)));
  if (files.length === 0) throw new Error(`清單 ${manifestUrl} 中沒有任何檔案`);
  return files;
}

/** 從 manifest.json 取得內容檔清單（唯一來源）；讀不到或清單為空時拋錯 */
export async function loadFileList({ baseUrl, manifestUrl }) {
  let data;
  try {
    data = await fetchJson(manifestUrl, 4000);
  } catch (err) {
    throw new Error(`無法讀取檔案清單 ${manifestUrl}（${err.message}）`);
  }
  return parseFileList(data, baseUrl, manifestUrl);
}

/** 讀取學習策略設定：清單中可以是檔案路徑或直接寫在 config.json 的設定物件 */
export async function loadStrategyConfigs(entries = DEFAULT_STRATEGIES) {
  const out = [];
  for (const entry of entries) {
    if (entry && typeof entry === 'object') {
      out.push(entry);
      continue;
    }
    try {
      out.push(await fetchJson(entry, 3000));
    } catch (err) {
      throw new Error(`讀取策略檔 ${entry} 失敗（${err.message}）`);
    }
  }
  return out;
}
