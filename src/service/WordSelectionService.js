// ============================================================
// 取得單字 Domain（協調者）：出題與結算（流程 5.2、5.3）
// ============================================================
import { ANSWER_RESULTS, isTierId } from '../types.js';
import { hasWordsIn } from '../selection/selection.js';
export class WordSelectionService {
  strategies;
  sweeper;
  fallback;
  picker;
  tiers;
  data;
  vocabulary;
  clock;
  save;
  constructor(strategies, sweeper, fallback, picker, tiers, data, vocabulary, clock, save) {
    this.strategies = strategies;
    this.sweeper = sweeper;
    this.fallback = fallback;
    this.picker = picker;
    this.tiers = tiers;
    this.data = data;
    this.vocabulary = vocabulary;
    this.clock = clock;
    this.save = save;
  }
  nextQuestion() {
    this.sweeper.sweepIfDue(this.clock.now()); // R-50～R-52
    this.strategies.beginCycleIfNeeded(); // R-13
    const scheduler = this.strategies.scheduler;
    const tier_plan = scheduler.nextTierPlan(); // R-10、R-11（不扣配額）
    const tier_actual = this.fallback.resolve(tier_plan, hasWordsIn(this.data)); // R-20～R-22
    if (tier_actual === null) {
      this.save();
      return { kind: 'NO_WORD' };
    }
    const word = this.picker.pick(tier_actual, this.strategies.antiSkew); // R-30～R-32
    this.save();
    return {
      kind: 'QUESTION',
      word_key: word.word_key,
      tier_plan,
      tier_actual,
      content: this.vocabulary.words[word.word_key] ?? null,
    };
  }
  settle(answer) {
    if (!isTierId(answer.tier_plan)) throw new Error(`tier_plan 不正確：${String(answer.tier_plan)}`);
    if (!ANSWER_RESULTS.includes(answer.result)) throw new Error(`result 不正確：${String(answer.result)}`);
    this.tiers.applyAnswer(answer.word_key, answer.result); // R-40～R-42、R-33
    this.strategies.scheduler.onAnswered(answer.tier_plan); // R-12
    this.save();
  }
}
