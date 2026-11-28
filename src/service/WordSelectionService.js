// ============================================================
// 取得單字 Domain（協調者）：出題與結算（流程 5.2、5.3）
// ============================================================
import { ANSWER_RESULTS, isTierId } from '../constants.js';
import { hasWordsIn } from '../selection/selection.js';
export class WordSelectionService {
  strategies;
  sweeper;
  fallback;
  picker;
  tiers;
  data;
  clock;
  constructor(strategies, sweeper, fallback, picker, tiers, data, clock) {
    this.strategies = strategies;
    this.sweeper = sweeper;
    this.fallback = fallback;
    this.picker = picker;
    this.tiers = tiers;
    this.data = data;
    this.clock = clock;
  }
  nextQuestion() {
    this.sweeper.sweepIfDue(this.clock.now()); // R-50～R-52
    this.strategies.beginCycleIfNeeded(); // R-13
    const scheduler = this.strategies.scheduler;
    const tier_plan = scheduler.nextTierPlan(); // R-10、R-11（不扣配額）
    const tier_actual = this.fallback.resolve(tier_plan, hasWordsIn(this.data)); // R-20～R-22
    if (tier_actual === null) {
      return { kind: 'NO_WORD' };
    }
    const word = this.picker.pick(tier_actual, this.strategies.antiSkew); // R-30～R-32
    return {
      kind: 'QUESTION',
      record: word, // 完整的 WordRecord（不可變），結算時原樣帶回
      tier_plan,
      tier_actual,
    };
  }
  settle(answer) {
    if (!isTierId(answer.tier_plan)) throw new Error(`tier_plan 不正確：${String(answer.tier_plan)}`);
    if (!ANSWER_RESULTS.includes(answer.result)) throw new Error(`result 不正確：${String(answer.result)}`);
    if (!answer.record || typeof answer.record.word_key !== 'string') {
      throw new Error('record 不正確：請傳入出題時拿到的 WordRecord');
    }
    this.tiers.applyAnswer(answer.record, answer.result); // R-40～R-42、R-33
    this.strategies.scheduler.onAnswered(answer.tier_plan); // R-12
  }
}
