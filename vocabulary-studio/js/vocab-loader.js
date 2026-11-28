// ============================================================
// 讀取網站設定、單字檔清單、單字檔與策略檔
// ============================================================
export const DEFAULT_VOCAB_PATH = './verb-1-100_packs.json';
export const AVAILABLE_VOCAB_FILES = [
  './verb-1-100_packs.json',
  './verb-101-200_packs.json',
  './noun-1-100_packs.json',
  './adj-1-100_packs.json',
];
const DEFAULT_REVIEW_FOLDER = 'review';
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

export function ensureTrailingSlash(url) {
  if (!url) return './';
  return url.endsWith('/') ? url : `${url}/`;
}

export async function loadSiteConfig(configUrl = './config.json', timeoutMs = 3000) {
  const res = await fetchWithTimeout(configUrl, timeoutMs);
  if (!res.ok) {
    throw new Error(`無法讀取設定檔 ${configUrl}（HTTP ${res.status}）`);
  }
  return res.json();
}

/** ./dir/verb.json → ./dir/review/verb_review.json */
export function buildReviewFilePath(vocabPath, reviewFolder = DEFAULT_REVIEW_FOLDER) {
  const clean = String(vocabPath || DEFAULT_VOCAB_PATH).trim();
  const queryIdx = clean.indexOf('?');
  const base = queryIdx >= 0 ? clean.slice(0, queryIdx) : clean;
  const reviewName = /\.json$/i.test(base) ? base.replace(/\.json$/i, '_review.json') : `${base}_review.json`;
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
  return parts[parts.length - 1] || 'review.json';
}

export function extractJsonFilenamesFromHtml(htmlText, excludeNames = []) {
  const excluded = new Set(excludeNames.map((n) => n.toLowerCase()));
  const doc = new DOMParser().parseFromString(htmlText, 'text/html');
  const names = new Set();
  doc.querySelectorAll('a[href]').forEach((a) => {
    const href = a.getAttribute('href') || '';
    const cleanHref = href.split('?')[0].split('#')[0];
    if (!cleanHref.toLowerCase().endsWith('.json')) return;
    const parts = cleanHref.split('/').filter(Boolean);
    const filename = parts[parts.length - 1];
    if (filename && !filename.startsWith('.') && !excluded.has(filename.toLowerCase())) {
      names.add(decodeURIComponent(filename));
    }
  });
  return Array.from(names);
}

// ---------- 單字檔 ----------

const text = (v) => String(v ?? '').trim();

/** 把一個單字項目整理成介面使用的格式 */
function normalizeEntry(key, raw) {
  const wordClass = Array.isArray(raw.word_class)
    ? raw.word_class.map((c) => ({ pos: text(c.pos), meaning_zh: text(c.meaning_zh || c.zh) }))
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
  return {
    word_key: key,
    // 單字文字：words.<key>.word；未提供或為樣板字串 ${words.key} 時使用 key
    word: raw.word && !/^\$\{.*\}$/.test(text(raw.word)) ? text(raw.word) : key,
    ipa: text(raw.ipa || raw.phonetic),
    word_class: wordClass.filter((c) => c.pos || c.meaning_zh),
    collocations,
    short_sentences,
  };
}

/**
 * 解析單字檔，回傳 { title, description, words: { [word_key]: entry } }。
 * 主要格式：{ title, description, words: { ideal: {...}, annual: {...} } }，word_key = words 的 key。
 * 相容舊格式（packs、words 陣列、單字陣列）：攤平成同一份清單，word_key = 單字文字。
 */
export function parseVocabulary(json) {
  if (!json || typeof json !== 'object') throw new Error('單字檔的根節點必須是物件或陣列');
  const words = {};
  const addArray = (list) => {
    for (const raw of list) {
      const key = text(raw?.word || raw?.term);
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

export async function loadVocabulary(vocabPath) {
  const res = await fetchWithTimeout(vocabPath, 4000);
  if (!res.ok) throw new Error(`讀取 ${vocabPath} 失敗（HTTP ${res.status}）`);
  return parseVocabulary(await res.json());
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
    const res = await fetchWithTimeout(entry, 3000);
    if (!res.ok) throw new Error(`讀取策略檔 ${entry} 失敗（HTTP ${res.status}）`);
    out.push(await res.json());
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

const isVocabFile = (p) => p && p.toLowerCase().endsWith('.json') && !p.toLowerCase().endsWith('_review.json');

/**
 * 讀取 config.json 與單字檔清單。
 * @returns {Promise<{ files: string[], defaults: object, reviewFolder: string, templatePath: string,
 *   strategies: Array<string|object>, sortStrategyId: string|undefined }>}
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

  const vocabCfg = cfg.vocab && typeof cfg.vocab === 'object' ? cfg.vocab : cfg;
  let baseUrl = './';
  if (typeof vocabCfg.baseUrl === 'string' && vocabCfg.baseUrl.trim()) {
    baseUrl = ensureTrailingSlash(vocabCfg.baseUrl.trim());
  } else if (typeof vocabCfg.folderName === 'string' && vocabCfg.folderName.trim()) {
    baseUrl = ensureTrailingSlash(`./${vocabCfg.folderName.trim().replace(/^\/+|\/+$/g, '')}`);
  }
  const manifestFile =
    typeof vocabCfg.manifestFile === 'string' && vocabCfg.manifestFile.trim()
      ? vocabCfg.manifestFile.trim()
      : 'manifest.json';

  let files = Array.isArray(vocabCfg.files)
    ? vocabCfg.files.map((f) => resolveFileUrl(baseUrl, f)).filter(isVocabFile)
    : [];

  if (files.length === 0 && manifestFile) {
    try {
      const manRes = await fetchWithTimeout(`${ensureTrailingSlash(baseUrl)}${manifestFile}`, 2500);
      if (manRes.ok) {
        const manData = await manRes.json();
        const rawList = Array.isArray(manData)
          ? manData
          : Array.isArray(manData?.files)
            ? manData.files
            : Array.isArray(manData?.items)
              ? manData.items
              : [];
        files = rawList.map((entry) => resolveFileUrl(baseUrl, entry)).filter(isVocabFile);
      }
    } catch {
      // 忽略 manifest 讀取失敗
    }
  }

  if (files.length === 0) {
    const fallback = new Set(AVAILABLE_VOCAB_FILES.map((p) => resolveFileUrl(baseUrl, p)));
    try {
      const dirRes = await fetchWithTimeout(ensureTrailingSlash(baseUrl), 2000);
      if (dirRes.ok) {
        extractJsonFilenamesFromHtml(await dirRes.text(), [manifestFile, 'config.json'])
          .filter((n) => !n.toLowerCase().endsWith('_review.json'))
          .forEach((n) => fallback.add(`${ensureTrailingSlash(baseUrl)}${n}`));
      }
    } catch {
      // 忽略目錄列表讀取失敗
    }
    files = Array.from(fallback);
  }

  const recordCfg = cfg.learningRecord && typeof cfg.learningRecord === 'object' ? cfg.learningRecord : {};
  return {
    files: Array.from(new Set(files)),
    defaults,
    reviewFolder: text(recordCfg.reviewFolder) || DEFAULT_REVIEW_FOLDER,
    templatePath: text(recordCfg.templateFile) || DEFAULT_TEMPLATE_FILE,
    strategies: Array.isArray(cfg.strategies) && cfg.strategies.length ? cfg.strategies : DEFAULT_STRATEGIES,
    sortStrategyId: typeof cfg.sortStrategyId === 'string' ? cfg.sortStrategyId : undefined,
  };
}
