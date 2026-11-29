// ============================================================
// ReviewSession：一個內容檔的複習流程（不碰畫面）
//   載入學習紀錄 → 交給學習策略函式庫 → 出題 / 作答 / 切換策略 → 每次改變後存進 localStorage
// 與學習內容無關：題目只有 word_key（內容檔 items 的 key），內容由內容模組負責顯示。
// ============================================================
import { VocabularyReview } from '../../src/index.js';
import {
  clearAllLearningRecords,
  clearLearningRecord,
  exportLearningRecord,
  loadLearningRecord,
  saveLearningRecord,
  storageKeyFor,
} from './learning-record.js';

export const TIERS = [1, 2, 3, 4, 5];

export class ReviewSession {
  /**
   * @param {object} options
   * @param {object[]} options.strategyConfigs 學習策略設定
   * @param {string} [options.sortStrategyId]
   * @param {(message: string) => void} [options.onSaveError] 寫入 localStorage 失敗時
   */
  constructor({ strategyConfigs, sortStrategyId, onSaveError = () => {} }) {
    this.strategyConfigs = strategyConfigs;
    this.onSaveError = onSaveError;
    this.app = new VocabularyReview({
      strategies: strategyConfigs,
      ...(sortStrategyId ? { sortStrategyId } : {}),
    });
    this.recordKey = '';
    this.ready = false;
    this.question = null;
    this.newEventCount = 0; // 尚未下載的作答數
  }

  // ---------- 學習紀錄 ----------

  /** 切換到另一個內容檔（或分區）：清空記憶體中的紀錄 */
  reset(contentPath, section = '') {
    this.app.init();
    this.recordKey = storageKeyFor(contentPath, section);
    this.ready = false;
    this.question = null;
    this.newEventCount = 0;
  }

  /**
   * 讀取學習紀錄並交給函式庫；完成後加入內容檔中的新項目並出題。
   * isCurrent() 回傳 false 代表期間又切換了檔案，這次結果作廢（回傳 null）。
   * @returns {Promise<{ source: 'localStorage'|'file'|'template', added: string[] } | null>}
   */
  async load({ contentPath, recordPath, templatePath, itemKeys, section = '', isCurrent = () => true }) {
    this.app.init(); // 先清空記憶體中的紀錄，避免沿用到上一個檔案
    this.ready = false;
    this.question = null;
    const { key, state, source } = await loadLearningRecord({ contentPath, recordPath, templatePath, section });
    if (!isCurrent()) return null;
    this.app.loadLearningState(state);
    this.recordKey = key;
    this.ready = true;
    const added = this.app.addWords(itemKeys);
    this.persist();
    this.nextQuestion();
    return { source, added };
  }

  /** 把目前的學習紀錄存進 localStorage（key = 檔名） */
  persist() {
    if (!this.ready) return;
    try {
      saveLearningRecord(this.recordKey, this.app.getLearningState());
    } catch (err) {
      this.onSaveError(err.message);
    }
  }

  /** 從 localStorage 取出目前檔案的學習紀錄（匯出 / 顯示用）；沒有時回傳 null，格式錯誤時拋錯 */
  exportRecord() {
    return this.recordKey ? exportLearningRecord(this.recordKey) : null;
  }

  clearRecord() {
    clearLearningRecord(this.recordKey);
    this.newEventCount = 0;
  }

  clearAllRecords() {
    const count = clearAllLearningRecords();
    this.newEventCount = 0;
    return count;
  }

  // ---------- 出題與作答 ----------

  /** 取得下一題（出題可能觸發時間扣分或開始新的一輪，所以也要保存） */
  nextQuestion() {
    if (!this.ready) return null;
    const q = this.app.nextQuestion();
    this.question = q.kind === 'QUESTION' ? q : null;
    this.persist();
    return this.question;
  }

  /**
   * 作答目前的題目：CORRECT / NEUTRAL / WRONG；完成後自動出下一題。
   * 失敗（例如紀錄已過期）時重新出題並拋出錯誤。
   * @returns {{ key: string, fromTier: number, toTier: number } | null}
   */
  answer(result) {
    const q = this.question;
    if (!q) return null;
    try {
      this.app.settle({ record: q.record, tier_plan: q.tier_plan, result });
    } catch (err) {
      this.nextQuestion();
      throw err;
    }
    this.newEventCount += 1;
    this.persist();
    const after = this.app.getLearningState().words[q.record.word_key];
    this.nextQuestion();
    return { key: q.record.word_key, fromTier: q.record.tier, toTier: after.tier };
  }

  // ---------- 輪次、統計 ----------

  /**
   * 本輪進度：配額策略回傳 { current, size, remaining }（remaining 含目前這一題）；
   * 隨機階層型不分輪次，回傳 null
   */
  cycleProgress() {
    if (!this.ready) return null;
    const strategy = this.strategies().find((s) => s.strategy_id === this.app.activeStrategyId);
    if (!strategy || strategy.scheduler === 'RANDOM_TIER') return null;
    const { cycle_size: size, remaining_quotas: quotas } = this.app.getLearningState().cycle_state;
    const remaining = TIERS.reduce((sum, t) => sum + (quotas[String(t)] ?? 0), 0);
    if (!size || remaining <= 0 || remaining > size) return null;
    return { current: size - remaining + 1, size, remaining };
  }

  /** 每個 Tier 有多少個項目 */
  tierCounts() {
    if (!this.ready) return null;
    return TIERS.map((t) => this.app.search('tier_freq_times', { tier: t }).length);
  }

  /** Tier 的名稱（來自計分策略設定的 tiers.<n>.label） */
  tierLabel(tier) {
    if (!this.ready) return '';
    const scoringId = this.app.getLearningState().cycle_state.scoring_strategy_id;
    const cfg = this.strategyConfigs.find((c) => c.strategy_id === scoringId);
    return cfg?.tiers?.[String(tier)]?.label || '';
  }

  // ---------- 策略 ----------

  strategies() {
    return this.app.listStrategies();
  }

  sortStrategies() {
    return this.app.listSortStrategies();
  }

  get activeStrategyId() {
    return this.ready ? this.app.activeStrategyId : undefined;
  }

  get activeSortStrategyId() {
    return this.app.activeSortStrategyId;
  }

  strategyName(id) {
    return this.strategies().find((s) => s.strategy_id === id)?.strategy_name || id;
  }

  /** 等待本輪結束後才生效的策略；沒有時回傳 null */
  pendingStrategy() {
    if (!this.ready) return null;
    const id = this.app.getLearningState().cycle_state.pending_strategy_id;
    return id ? this.strategies().find((s) => s.strategy_id === id) ?? null : null;
  }

  /**
   * 切換學習策略。立即生效時重新出題並回傳 'immediate'；等本輪結束時回傳 'pending'。
   */
  requestStrategySwitch(id) {
    this.app.requestStrategySwitch(id);
    if (this.app.activeStrategyId === id) {
      this.nextQuestion();
      return 'immediate';
    }
    this.persist();
    return 'pending';
  }

  switchSortStrategy(id) {
    this.app.switchSortStrategy(id);
    this.persist();
  }
}
