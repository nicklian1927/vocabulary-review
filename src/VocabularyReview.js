// ============================================================
// 對外入口 VocabularyReviewFacade（規格書 4.3）
// 負責組裝所有模組；每個外部資源都可以注入替換。
// 管轄範圍只有學習紀錄（score、freq_times、tier…）與策略：
//   - 單字詳細內容、檔案讀取、保存、呼叫時機都由介面或流程端處理
//   - 學習紀錄只存在記憶體：init() 重設、loadLearningState() 放入、getLearningState() 取出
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
  createInitialState,
  looksLikeLearningState,
  noopProcessor,
  normalizeState,
} from './state/learningState.js';
import { validateStrategyConfig } from './strategy/config.js';
import {
  createDefaultStrategyRegistry,
  DEFAULT_SCORING_STRATEGY_ID,
  StrategyManager,
} from './strategy/StrategyManager.js';
/**
 * 對外入口。對外操作：init、loadLearningState、getLearningState、listStrategies、
 * requestStrategySwitch、addWords、nextQuestion、settle、search。
 */
export class VocabularyReview {
  options;
  configs;
  rt = null;
  clock;
  random;
  /**
   * @param {Object} options
   * @param {import('./typedefs.js').StrategyConfig[]} options.strategies 策略設定（內容同 public/strategy_*.json），必須包含 FORGETTING_CURVE
   * @param {import('./typedefs.js').Clock} [options.clock]
   * @param {import('./typedefs.js').RandomSource} [options.random] RANDOM_TIER 使用
   * @param {import('./typedefs.js').LearningStateProcessor} [options.processor] R-72 資料處理，預設不做任何事
   * @param {() => import('./data/indexes.js').IndexRegistry} [options.createIndexRegistry] 決定「已設定的索引」（R-67），必須包含 tier_freq_times
   * @param {import('./typedefs.js').FallbackPolicy} [options.fallback] 預設 DescendingRestartFallback
   */
  constructor(options) {
    this.options = options ?? {};
    this.configs = validateStrategies(this.options.strategies);
    this.clock = this.options.clock ?? systemClock;
    this.random = this.options.random ?? mathRandom;
  }
  // ---------- 學習紀錄 ----------
  /** 把記憶體中的學習紀錄重設為空白紀錄 */
  init() {
    this.rt = this.buildRuntime(createInitialState(this.defaultConfig()));
  }
  /** 載入一份學習紀錄，取代目前的紀錄；格式不正確時拋錯，並保留原本的資料 */
  loadLearningState(learningState) {
    if (!looksLikeLearningState(learningState)) {
      throw new Error('學習紀錄格式不正確：至少需要 cycle_state 與 tiers');
    }
    this.rt = this.buildRuntime(learningState);
  }
  /** 目前的學習紀錄 JSON（副本，修改它不會影響內部資料） */
  getLearningState() {
    const rt = this.runtime();
    return structuredClone({ ...rt.state, indexes: rt.data.snapshotIndexes() });
  }
  // ---------- 策略 ----------
  /** 可選的學習策略（決定出題順序的方式） @returns {import('./typedefs.js').StrategyInfo[]} */
  listStrategies() {
    return this.configs.map((c) => ({
      strategy_id: c.strategy_id,
      strategy_name: c.strategy_name ?? c.strategy_id,
      scheduler: c.scheduler,
    }));
  }
  get activeStrategyId() {
    return this.runtime().strategies.activeId;
  }
  /** 配額策略之間的切換在下一輪生效；涉及 RANDOM_TIER 時立即生效（R-13、R-14） */
  requestStrategySwitch(strategyId) {
    this.runtime().strategies.requestSwitch(strategyId);
  }
  // ---------- 單字與作答 ----------
  /** 加入新字的紀錄（只需要 word_key），回傳實際新增的 word_key（R-03、R-04） */
  addWords(wordKeys) {
    return this.runtime().tiers.addWords(wordKeys);
  }
  /** 依策略取出下一個要複習的 word_key */
  nextQuestion() {
    return this.runtime().selection.nextQuestion();
  }
  /** 作答結果：result 為 CORRECT / NEUTRAL / WRONG，依策略重新計分、累計次數、調整 Tier 與排序、扣本輪配額 */
  settle(answer) {
    this.runtime().selection.settle(answer);
  }
  // ---------- 查詢（給介面或除錯使用） ----------
  search(index, query) {
    return this.runtime().data.search(index, query);
  }
  // ---------- 內部 ----------
  runtime() {
    if (!this.rt) throw new Error('尚未初始化，請先呼叫 init() 或 loadLearningState()');
    return this.rt;
  }
  defaultConfig() {
    return this.configs.find((c) => c.strategy_id === DEFAULT_SCORING_STRATEGY_ID);
  }
  /** 全部重新組裝；任何一步失敗都不會動到目前的 runtime */
  buildRuntime(raw) {
    const processor = this.options.processor ?? noopProcessor;
    const state = normalizeState(processor.process(normalizeState(raw))); // R-72
    const registry = (this.options.createIndexRegistry ?? createDefaultIndexRegistry)();
    if (!registry.has('tier_freq_times')) throw new Error('tier_freq_times 為必要索引（選字與遞補使用）');
    const data = new LocalWordDataAccess(registry);
    data.load(state.words, state.indexes);
    const frequency = new FrequencyDomain(state, data);
    let strategies;
    const scoring = () => strategies.scoring;
    const tiers = new TierDomain(data, frequency, scoring);
    strategies = new StrategyManager(
      createDefaultStrategyRegistry(this.configs),
      state.cycle_state,
      this.random,
      () => tiers.rebucket(),
    );
    const sweeper = new DecaySweeper(state, data, tiers, frequency, scoring, this.clock);
    const picker = new LowestFrequencyPicker(state, data, frequency);
    const fallback = this.options.fallback ?? new DescendingRestartFallback();
    const selection = new WordSelectionService(strategies, sweeper, fallback, picker, tiers, data, this.clock);
    return { state, data, tiers, strategies, selection };
  }
}
function validateStrategies(strategies) {
  if (!Array.isArray(strategies) || strategies.length === 0) {
    throw new Error('請傳入策略設定 options.strategies');
  }
  const configs = strategies.map((c) => validateStrategyConfig(structuredClone(c)));
  const ids = new Set();
  for (const c of configs) {
    if (ids.has(c.strategy_id)) throw new Error(`策略 id 重複：${c.strategy_id}`);
    ids.add(c.strategy_id);
  }
  if (!ids.has(DEFAULT_SCORING_STRATEGY_ID)) {
    throw new Error(`策略設定必須包含預設策略 ${DEFAULT_SCORING_STRATEGY_ID}`);
  }
  return configs;
}
