// ============================================================
// 學習紀錄管理：localStorage、相對路徑檔案、載入順序、清除、匯出（R-70～R-76）
// ============================================================
import { TIERS, tierKey } from '../types.js';
export const SCHEMA_VERSION = 1;
/** R-70：vocabulary_dict.json → vocabulary_dict_learning_state.json */
export function learningStateKey(vocabularySource) {
  const base = vocabularySource.split(/[\\/]/).pop() ?? vocabularySource;
  return base.replace(/\.json$/i, '') + '_learning_state.json';
}
export class LocalStorageLearningStateStore {
  storage;
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
  }
  read(key) {
    const raw = this.storage.getItem(key);
    if (raw === null) return null;
    try {
      const parsed = JSON.parse(raw);
      return looksLikeLearningState(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  write(key, state) {
    this.storage.setItem(key, JSON.stringify(state));
  }
  remove(key) {
    this.storage.removeItem(key);
  }
}
/** 測試或非瀏覽器環境使用 */
export class MemoryStorage {
  data = new Map();
  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null;
  }
  setItem(key, value) {
    this.data.set(key, value);
  }
  removeItem(key) {
    this.data.delete(key);
  }
}
/** 用 fetch 讀 JSON；404 或解析失敗 → null */
export function createFetchJson(fetchFn = globalThis.fetch.bind(globalThis)) {
  return async (path) => {
    try {
      const res = await fetchFn(path);
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  };
}
export class FetchStateFileSource {
  fetchJson;
  stateDir;
  templateFile;
  constructor(fetchJson, stateDir = 'learning_state/', templateFile = 'learning_state.template.json') {
    this.fetchJson = fetchJson;
    this.stateDir = stateDir;
    this.templateFile = templateFile;
  }
  async fetchLearningState(key) {
    const json = await this.fetchJson(joinPath(this.stateDir, key));
    return looksLikeLearningState(json) ? json : null;
  }
  async fetchTemplate() {
    const json = await this.fetchJson(joinPath(this.stateDir, this.templateFile));
    if (!looksLikeLearningState(json)) throw new Error('找不到初始樣板 learning_state.template.json');
    return json;
  }
}
export const noopProcessor = { process: (s) => s };
export class LearningStateLoader {
  store;
  files;
  processor;
  constructor(store, files, processor = noopProcessor) {
    this.store = store;
    this.files = files;
    this.processor = processor;
  }
  async load(key, vocabulary) {
    const stored = this.store.read(key);
    if (stored) return { state: normalizeState(stored), source: 'localStorage' };
    let source = 'file';
    let state = await this.files.fetchLearningState(key);
    if (!state) {
      source = 'template';
      state = await this.files.fetchTemplate();
    }
    state = normalizeState(this.processor.process(normalizeState(state), vocabulary));
    this.store.write(key, state);
    return { state, source };
  }
}
export const browserDownload = (filename, text) => {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
export class LearningStateExporter {
  store;
  download;
  constructor(store, download = browserDownload) {
    this.store = store;
    this.download = download;
  }
  /** 沒有資料時回傳 false */
  export(key) {
    const state = this.store.read(key);
    if (!state) return false;
    this.download(key, JSON.stringify(state, null, 2));
    return true;
  }
}
// ---------- 輔助 ----------
function joinPath(dir, file) {
  return dir.endsWith('/') ? dir + file : `${dir}/${file}`;
}
function looksLikeLearningState(v) {
  const s = v;
  return !!s && typeof s === 'object' && !!s.cycle_state && typeof s.cycle_state === 'object' && !!s.tiers;
}
/** 補齊缺少的欄位，讓舊資料或手動編輯過的檔案也能使用 */
export function normalizeState(s) {
  const state = {
    schema_version: s.schema_version ?? SCHEMA_VERSION,
    cycle_state: {
      active_strategy_id: s.cycle_state.active_strategy_id ?? 'FORGETTING_CURVE',
      pending_strategy_id: s.cycle_state.pending_strategy_id ?? null,
      scoring_strategy_id: s.cycle_state.scoring_strategy_id ?? 'FORGETTING_CURVE',
      cycle_size: s.cycle_state.cycle_size ?? 20,
      remaining_quotas: { ...(s.cycle_state.remaining_quotas ?? {}) },
      last_decay_sweep_at: s.cycle_state.last_decay_sweep_at ?? null,
    },
    tiers: {},
    words: { ...(s.words ?? {}) },
    indexes: { ...(s.indexes ?? {}) },
  };
  for (const t of TIERS) {
    const old = s.tiers?.[tierKey(t)];
    state.tiers[tierKey(t)] = {
      tier: t,
      freq_min: old?.freq_min ?? 0,
      freq_max: old?.freq_max ?? 0,
      words: {},
    }; // R-62
  }
  return state;
}
