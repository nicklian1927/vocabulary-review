// ============================================================
// 對外入口 VocabularyReviewFacade（規格書 4.3）
// 負責組裝所有模組；每個外部資源都可以注入替換。
// ============================================================
import { mathRandom, systemClock } from './types.js';
import { createDefaultIndexRegistry } from './data/indexes.js';
import { LocalWordDataAccess } from './data/WordDataAccess.js';
import { DecaySweeper } from './domain/DecaySweeper.js';
import { FrequencyDomain } from './domain/FrequencyDomain.js';
import { TierDomain } from './domain/TierDomain.js';
import { DescendingRestartFallback, LowestFrequencyPicker } from './selection/selection.js';
import { WordSelectionService } from './service/WordSelectionService.js';
import {
  createFetchJson,
  FetchStateFileSource,
  LearningStateExporter,
  LearningStateLoader,
  learningStateKey,
  LocalStorageLearningStateStore,
  noopProcessor,
} from './state/learningState.js';
import { validateStrategyConfig } from './strategy/config.js';
import { createDefaultStrategyRegistry, StrategyManager } from './strategy/StrategyManager.js';
const DEFAULT_STRATEGY_FILES = [
  'strategy_forgetting_curve.json',
  'strategy_new_word_sprint.json',
  'strategy_random_tier.json',
];
/**
 * 對外入口。對外操作：init、addWords、nextQuestion、settle、requestStrategySwitch、
 * clearLearningState、exportLearningState、search。
 */
export class VocabularyReview {
  options;
  rt = null;
  fetchJson;
  store;
  clock;
  random;
  exporter;
  /**
   * 所有選項都可省略；省略時使用瀏覽器的 fetch 與 localStorage。
   * @param {Object} [options]
   * @param {import('./typedefs.js').FetchJson} [options.fetchJson] 讀取靜態 JSON（單字來源、策略檔、learning_state/ 下的檔案）
   * @param {import('./typedefs.js').StorageLike} [options.storage] 預設 window.localStorage
   * @param {import('./typedefs.js').Clock} [options.clock]
   * @param {import('./typedefs.js').RandomSource} [options.random] RANDOM_TIER 使用
   * @param {string[]} [options.strategyFiles] 預設三個策略檔
   * @param {string} [options.stateDir] 預設 'learning_state/'
   * @param {string} [options.templateFile] 預設 'learning_state.template.json'
   * @param {import('./typedefs.js').LearningStateProcessor} [options.processor] R-72 資料處理，預設不做任何事
   * @param {import('./typedefs.js').Download} [options.download] 匯出時的下載方式，預設用瀏覽器下載
   * @param {() => import('./data/indexes.js').IndexRegistry} [options.createIndexRegistry] 決定「已設定的索引」（R-67），必須包含 tier_freq_times
   * @param {import('./typedefs.js').FallbackPolicy} [options.fallback] 預設 DescendingRestartFallback
   */
  constructor(options = {}) {
    this.options = options;
    this.fetchJson = options.fetchJson ?? createFetchJson();
    this.store = new LocalStorageLearningStateStore(options.storage);
    this.clock = options.clock ?? systemClock;
    this.random = options.random ?? mathRandom;
    this.exporter = new LearningStateExporter(this.store, options.download);
  }
  // ---------- 初始化（流程 5.1） ----------
  async init(vocabularySource) {
    const key = learningStateKey(vocabularySource);
    const vocabulary = await this.loadVocabulary(vocabularySource);
    const configs = await this.loadStrategies();
    const loader = new LearningStateLoader(
      this.store,
      new FetchStateFileSource(this.fetchJson, this.options.stateDir, this.options.templateFile),
      this.options.processor ?? noopProcessor,
    );
    const { state, source } = await loader.load(key, vocabulary);
    const registry = (this.options.createIndexRegistry ?? createDefaultIndexRegistry)();
    if (!registry.has('tier_freq_times')) throw new Error('tier_freq_times 為必要索引（選字與遞補使用）');
    const data = new LocalWordDataAccess(registry);
    data.load(state.words, state.indexes);
    const frequency = new FrequencyDomain(state, data);
    let strategies;
    const scoring = () => strategies.scoring;
    const tiers = new TierDomain(data, frequency, scoring);
    strategies = new StrategyManager(
      createDefaultStrategyRegistry(configs),
      state.cycle_state,
      this.random,
      () => tiers.rebucket(),
    );
    const sweeper = new DecaySweeper(state, data, tiers, frequency, scoring, this.clock);
    const picker = new LowestFrequencyPicker(state, data, frequency);
    const fallback = this.options.fallback ?? new DescendingRestartFallback();
    const save = () => {
      state.indexes = data.snapshotIndexes();
      this.store.write(key, state);
    };
    const selection = new WordSelectionService(
      strategies,
      sweeper,
      fallback,
      picker,
      tiers,
      data,
      vocabulary,
      this.clock,
      save,
    );
    this.rt = {
      source: vocabularySource,
      key,
      loadSource: source,
      vocabulary,
      state,
      data,
      tiers,
      strategies,
      selection,
    };
  }
  // ---------- 對外操作 ----------
  addWords(wordKeys) {
    const rt = this.runtime();
    const added = rt.tiers.addWords(wordKeys); // R-03、R-04
    this.persist();
    return added;
  }
  nextQuestion() {
    return this.runtime().selection.nextQuestion();
  }
  settle(answer) {
    this.runtime().selection.settle(answer);
  }
  requestStrategySwitch(strategyId) {
    this.runtime().strategies.requestSwitch(strategyId); // R-13、R-14
    this.persist();
  }
  async clearLearningState(key) {
    const target = key ?? this.runtime().key;
    this.store.remove(target); // R-75
    if (this.rt && target === this.rt.key) await this.init(this.rt.source);
  }
  exportLearningState(key) {
    return this.exporter.export(key ?? this.runtime().key); // R-76
  }
  // ---------- 查詢（給介面或除錯使用） ----------
  search(index, query) {
    return this.runtime().data.search(index, query);
  }
  get key() {
    return this.runtime().key;
  }
  get loadSource() {
    return this.runtime().loadSource;
  }
  get vocabulary() {
    return this.runtime().vocabulary;
  }
  get activeStrategyId() {
    return this.runtime().strategies.activeId;
  }
  /** 目前的 learning_state（唯讀快照） */
  snapshot() {
    const rt = this.runtime();
    return structuredClone({ ...rt.state, indexes: rt.data.snapshotIndexes() });
  }
  // ---------- 內部 ----------
  runtime() {
    if (!this.rt) throw new Error('尚未初始化，請先呼叫 init()');
    return this.rt;
  }
  persist() {
    const rt = this.runtime();
    rt.state.indexes = rt.data.snapshotIndexes();
    this.store.write(rt.key, rt.state);
  }
  async loadVocabulary(path) {
    const json = await this.fetchJson(path);
    if (!json || typeof json !== 'object' || !json.words || typeof json.words !== 'object') {
      throw new Error(`讀不到單字來源或格式不正確：${path}`);
    }
    return { title: json.title ?? '', description: json.description ?? '', words: json.words };
  }
  async loadStrategies() {
    const files = this.options.strategyFiles ?? DEFAULT_STRATEGY_FILES;
    const out = [];
    for (const f of files) {
      const json = await this.fetchJson(f);
      if (!json) throw new Error(`讀不到策略檔：${f}`);
      out.push(validateStrategyConfig(json));
    }
    return out;
  }
}
