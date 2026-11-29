// ============================================================
// 讀取網站設定、單字檔清單、單字檔與策略檔
// ============================================================
const DEFAULT_REVIEW_FOLDER = 'learning_state';
const DEFAULT_TEMPLATE_FILE = './template.json';
const DEFAULT_STRATEGIES = [
  './FORGETTING_CURVE.json',
  './NEW_WORD_SPRINT.json',
  { strategy_id: 'RANDOM_TIER', strategy_name: '隨機階層型', scheduler: 'RANDOM_TIER' },
];

export function fetchWithTimeout(url, timeoutMs = 4000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { cache: 'no-store', signal: controller.signal }).finally(() => {
    clearTimeout(timer);
  });
}

// ---------- 離線快取（localStorage） ----------
// 「預載全部（離線用）」會把單字檔清單、單字檔、設定與策略檔存進 localStorage，key = offline-cache:<完整網址>。
// fetchJson 先讀網路；網路失敗（離線、逾時、HTTP 錯誤）時改用快取。

const OFFLINE_PREFIX = 'offline-cache:';

function offlineKey(url) {
  return OFFLINE_PREFIX + new URL(url, window.location.href).href;
}

function readOfflineCache(url) {
  try {
    const raw = window.localStorage.getItem(offlineKey(url));
    return raw === null ? undefined : JSON.parse(raw).data;
  } catch {
    return undefined;
  }
}

function writeOfflineCache(url, data) {
  try {
    window.localStorage.setItem(offlineKey(url), JSON.stringify({ saved_at: new Date().toISOString(), data }));
  } catch (err) {
    throw new Error(`無法寫入離線快取（${err.message}），localStorage 空間可能不足`);
  }
}

async function fetchJsonFromNetwork(url, timeoutMs) {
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
    return await fetchJsonFromNetwork(url, timeoutMs);
  } catch (err) {
    const cached = readOfflineCache(url);
    if (cached !== undefined) return cached;
    throw err;
  }
}

/** 預載用：只讀網路，成功後存進離線快取 */
export async function fetchJsonAndCache(url, timeoutMs = 8000) {
  const data = await fetchJsonFromNetwork(url, timeoutMs);
  writeOfflineCache(url, data);
  return data;
}

/** 只讀網路、不寫快取（預載學習紀錄檔時使用） */
export const fetchJsonNoCache = fetchJsonFromNetwork;

export function ensureTrailingSlash(url) {
  if (!url) return './';
  return url.endsWith('/') ? url : `${url}/`;
}

export async function loadSiteConfig(configUrl = './config.json', timeoutMs = 3000) {
  try {
    return await fetchJson(configUrl, timeoutMs);
  } catch (err) {
    throw new Error(`無法讀取設定檔 ${configUrl}（${err.message}）`);
  }
}

/** ./dir/verb.json → ./dir/learning_state/verb_learning_state.json */
export function buildReviewFilePath(vocabPath, reviewFolder = DEFAULT_REVIEW_FOLDER) {
  const clean = String(vocabPath || '').trim();
  const queryIdx = clean.indexOf('?');
  const base = queryIdx >= 0 ? clean.slice(0, queryIdx) : clean;
  const reviewName = /\.json$/i.test(base) ? base.replace(/\.json$/i, '_learning_state.json') : `${base}_learning_state.json`;
  const lastSlash = reviewName.lastIndexOf('/');
  if (lastSlash >= 0) {
    const dir = reviewName.slice(0, lastSlash);
    const fname = reviewName.slice(lastSlash + 1);
    return `${dir}/${reviewFolder}/${fname}`;
  }
  return `./${reviewFolder}/${reviewName}`;
}

export function extractFileName(filePath) {
  const clean = String(filePath || '').split('?')[0];
  const parts = clean.split('/');
  return parts[parts.length - 1] || 'learning_state.json';
}

// ---------- 單字檔 ----------

const text = (v) => String(v ?? '').trim();

/** 把一個單字項目整理成介面使用的格式 */
function normalizeEntry(key, raw) {
  const classes = Array.isArray(raw.class_type) ? raw.class_type : raw.word_class; // class_type 為目前格式
  const wordClass = Array.isArray(classes)
    ? classes.map((c) => ({ pos: text(c.pos), meaning_zh: text(c.meaning_zh || c.zh) }))
    : raw.pos || raw.meaning_zh || raw.zh
      ? [{ pos: text(raw.pos), meaning_zh: text(raw.meaning_zh || raw.zh) }] // 舊格式：單一詞性
      : [];
  const collocations = (Array.isArray(raw.collocations) ? raw.collocations : [])
    .map((c) =>
      typeof c === 'string'
        ? { phrase: text(c), meaning_zh: '' }
        : { phrase: text(c.phrase || c.en), meaning_zh: text(c.meaning_zh || c.zh) },
    )
    .filter((c) => c.phrase);
  const rawSentences = Array.isArray(raw.short_sentences)
    ? raw.short_sentences
    : Array.isArray(raw.sentences)
      ? raw.sentences
      : [];
  const short_sentences = rawSentences
    .map((s) =>
      typeof s === 'string'
        ? { en: text(s), zh: '' }
        : { en: text(s.en || s.sentence), zh: text(s.zh || s.meaning_zh) },
    )
    .filter((s) => s.en);
  // related_words：可為字串，或 { word / phrase, meaning_zh / zh }
  const related_words = (Array.isArray(raw.related_words) ? raw.related_words : [])
    .map((r) =>
      typeof r === 'string'
        ? { word: text(r), meaning_zh: '' }
        : { word: text(r.word || r.phrase || r.en), meaning_zh: text(r.meaning_zh || r.zh) },
    )
    .filter((r) => r.word);
  return {
    word_key: key,
    // 單字文字：words.<key>.word；未提供或為樣板字串 ${words.key} 時使用 key
    word: raw.word && !/^\$\{.*\}$/.test(text(raw.word)) ? text(raw.word) : key,
    ipa: text(raw.ipa || raw.phonetic),
    word_class: wordClass.filter((c) => c.pos || c.meaning_zh),
    related_words,
    collocations,
    short_sentences,
  };
}

/**
 * 解析單字檔，回傳 { title, description, words: { [word_key]: entry } }。
 * 目前格式：{ title, description, words: { ideal: { word, ipa, class_type, related_words, collocations, short_sentences } } }
 *   words 的 key 就是 word_key（學習紀錄用的 key）。
 * 也接受：words 為陣列（每項的 word_key，沒有時用單字文字）；舊格式 packs、單字陣列。
 */
export function parseVocabulary(json) {
  if (!json || typeof json !== 'object') throw new Error('單字檔的根節點必須是物件或陣列');
  const words = {};
  const addArray = (list) => {
    for (const raw of list) {
      const key = text(raw?.word_key || raw?.word || raw?.term);
      if (key) words[key] = normalizeEntry(key, raw);
    }
  };
  if (json.words && typeof json.words === 'object' && !Array.isArray(json.words)) {
    for (const [key, raw] of Object.entries(json.words)) {
      if (raw && typeof raw === 'object') words[key] = normalizeEntry(key, raw);
    }
  } else if (Array.isArray(json.packs)) {
    for (const p of json.packs) addArray(Array.isArray(p.words) ? p.words : p.vocabulary || []);
  } else if (Array.isArray(json.words) || Array.isArray(json.vocabulary)) {
    addArray(json.words || json.vocabulary);
  } else if (Array.isArray(json)) {
    addArray(json);
  } else {
    throw new Error('找不到 words（物件或陣列）、packs 或單字陣列');
  }
  if (Object.keys(words).length === 0) throw new Error('單字檔中沒有可用的單字');
  return { title: text(json.title), description: text(json.description), words };
}

const vocabularyCache = new Map();

/** 讀取並解析單字檔；同一個檔案只下載一次（網路失敗時使用離線快取） */
export function loadVocabulary(vocabPath) {
  if (!vocabularyCache.has(vocabPath)) {
    const pending = (async () => {
      let json;
      try {
        json = await fetchJson(vocabPath, 8000);
      } catch (err) {
        throw new Error(`讀取 ${vocabPath} 失敗（${err.message}）`);
      }
      return parseVocabulary(json);
    })();
    vocabularyCache.set(vocabPath, pending);
    pending.catch(() => vocabularyCache.delete(vocabPath)); // 失敗時下次重試
  }
  return vocabularyCache.get(vocabPath);
}

/** 下拉選單用的名稱：單字檔的 title；讀不到時用檔名 */
export async function loadVocabularyTitle(vocabPath) {
  try {
    return (await loadVocabulary(vocabPath)).title || extractFileName(vocabPath);
  } catch {
    return extractFileName(vocabPath);
  }
}

// ---------- 策略檔 ----------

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

// ---------- 下載 ----------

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

// ---------- 網站設定與單字檔清單 ----------

function resolveFileUrl(baseUrl, entry) {
  const raw =
    typeof entry === 'string'
      ? entry.trim()
      : String(entry?.path || entry?.url || entry?.file || entry?.filename || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw) || raw.startsWith('./') || raw.startsWith('/')) return raw;
  return `${ensureTrailingSlash(baseUrl)}${raw}`;
}

const isVocabFile = (p) => p && p.toLowerCase().endsWith('.json') && !/_(review|learning_state)\.json$/i.test(p);

/**
 * 讀取 config.json。
 * @returns {Promise<{ manifestUrl: string, baseUrl: string, defaults: object, reviewFolder: string,
 *   templatePath: string, strategies: Array<string|object>, sortStrategyId: string|undefined }>}
 */
export async function loadSiteSettings() {
  let cfg = {};
  try {
    cfg = (await loadSiteConfig('./config.json', 3000)) || {};
  } catch {
    // 沒有 config.json 時使用預設值
  }

  const defSource = cfg.defaults && typeof cfg.defaults === 'object' ? cfg.defaults : cfg;
  const defaults = {
    hideCollocationAndSentence: defSource.hideCollocationAndSentence === true,
    hideChineseByDefault: defSource.hideChineseByDefault === true,
  };

  const vocabCfg = cfg.vocab && typeof cfg.vocab === 'object' ? cfg.vocab : {};
  let baseUrl = './';
  if (typeof vocabCfg.baseUrl === 'string' && vocabCfg.baseUrl.trim()) {
    baseUrl = ensureTrailingSlash(vocabCfg.baseUrl.trim());
  } else if (typeof vocabCfg.folderName === 'string' && vocabCfg.folderName.trim()) {
    baseUrl = ensureTrailingSlash(`./${vocabCfg.folderName.trim().replace(/^\/+|\/+$/g, '')}`);
  }
  const manifestFile = text(vocabCfg.manifestFile) || 'manifest.json';

  const recordCfg = cfg.learningRecord && typeof cfg.learningRecord === 'object' ? cfg.learningRecord : {};
  return {
    baseUrl,
    manifestUrl: resolveFileUrl(baseUrl, manifestFile),
    defaults,
    reviewFolder: text(recordCfg.reviewFolder) || DEFAULT_REVIEW_FOLDER,
    templatePath: text(recordCfg.templateFile) || DEFAULT_TEMPLATE_FILE,
    strategies: Array.isArray(cfg.strategies) && cfg.strategies.length ? cfg.strategies : DEFAULT_STRATEGIES,
    sortStrategyId: typeof cfg.sortStrategyId === 'string' ? cfg.sortStrategyId : undefined,
  };
}

/**
 * 從 manifest.json 取得單字檔清單（唯一來源）。
 * 接受：["a.json", …]、{ "files": [...] } 或 { "items": [...] }；每項可為檔名、相對 / 絕對路徑，
 * 或 { path | url | file | filename }。相對檔名以 manifest 所在的 baseUrl 為準。
 * 讀不到或清單為空時拋錯。
 */
export async function loadVocabFileList({ baseUrl, manifestUrl }) {
  let data;
  try {
    data = await fetchJson(manifestUrl, 4000);
  } catch (err) {
    throw new Error(`無法讀取單字檔清單 ${manifestUrl}（${err.message}）`);
  }
  return parseVocabFileList(data, baseUrl, manifestUrl);
}

/** manifest 內容 → 單字檔網址清單；清單為空時拋錯 */
export function parseVocabFileList(data, baseUrl, manifestUrl) {
  const rawList = Array.isArray(data)
    ? data
    : Array.isArray(data?.files)
      ? data.files
      : Array.isArray(data?.items)
        ? data.items
        : [];
  const files = Array.from(new Set(rawList.map((entry) => resolveFileUrl(baseUrl, entry)).filter(isVocabFile)));
  if (files.length === 0) throw new Error(`單字檔清單 ${manifestUrl} 中沒有任何單字檔`);
  return files;
}
