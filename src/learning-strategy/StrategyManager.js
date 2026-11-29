// ============================================================
// 策略組裝與切換（R-13～R-16，流程 5.8）
// ============================================================
import { hasScoring } from '../constants.js';
import { ConfigScoringPolicy, sameScoreRanges } from './ScoringPolicy.js';
import { QuotaRoundRobinScheduler, RandomTierScheduler } from './schedulers.js';
export const DEFAULT_SCORING_STRATEGY_ID = 'FORGETTING_CURVE';
export class StrategyRegistry {
  factories = new Map();
  configs = new Map();
  registerScheduler(schedulerType, factory) {
    this.factories.set(schedulerType, factory);
    return this;
  }
  addConfig(config) {
    this.configs.set(config.strategy_id, config);
    return this;
  }
  hasConfig(id) {
    return this.configs.has(id);
  }
  list() {
    return [...this.configs.values()].map((c) => ({
      strategy_id: c.strategy_id,
      strategy_name: c.strategy_name ?? c.strategy_id,
      scheduler: c.scheduler,
    }));
  }
  getConfig(id) {
    const c = this.configs.get(id);
    if (!c) throw new Error(`找不到策略：${id}`);
    return c;
  }
  create(id, deps) {
    const config = this.getConfig(id);
    const factory = this.factories.get(config.scheduler);
    if (!factory) throw new Error(`未註冊的 scheduler：${config.scheduler}`);
    return {
      id,
      config,
      scheduler: factory(config, deps),
      scoring: hasScoring(config) ? new ConfigScoringPolicy(config) : null,
      antiSkew: hasScoring(config) ? config.anti_skew : null,
    };
  }
}
export function createDefaultStrategyRegistry(configs) {
  const registry = new StrategyRegistry()
    .registerScheduler('QUOTA_ROUND_ROBIN', (c, deps) => {
      if (!hasScoring(c)) throw new Error('QUOTA_ROUND_ROBIN 需要配額設定');
      return new QuotaRoundRobinScheduler(deps.cycle, c.cycle.tier_quotas, c.cycle.size);
    })
    .registerScheduler('RANDOM_TIER', (_c, deps) => new RandomTierScheduler(deps.random));
  for (const c of configs) registry.addConfig(c);
  return registry;
}
export class StrategyManager {
  registry;
  cycle;
  random;
  onScoringChanged;
  active;
  scoringStrategy;
  constructor(registry, cycle, random, onScoringChanged = () => {}) {
    this.registry = registry;
    this.cycle = cycle;
    this.random = random;
    this.onScoringChanged = onScoringChanged;
    if (
      !registry.hasConfig(cycle.scoring_strategy_id) ||
      !hasScoring(registry.getConfig(cycle.scoring_strategy_id))
    ) {
      cycle.scoring_strategy_id = DEFAULT_SCORING_STRATEGY_ID; // R-15
    }
    this.scoringStrategy = registry.create(cycle.scoring_strategy_id, this.deps());
    if (!registry.hasConfig(cycle.active_strategy_id)) {
      // 紀錄中的策略不存在 → 改用計分策略，並重新開始一輪
      cycle.active_strategy_id = cycle.scoring_strategy_id;
      this.active = registry.create(cycle.active_strategy_id, this.deps());
      this.active.scheduler.startNewCycle();
    } else {
      this.active = registry.create(cycle.active_strategy_id, this.deps());
    }
    if (cycle.pending_strategy_id && !registry.hasConfig(cycle.pending_strategy_id))
      cycle.pending_strategy_id = null;
  }
  deps() {
    return { cycle: this.cycle, random: this.random };
  }
  /** 可選的策略清單 */
  list() {
    return this.registry.list();
  }
  get activeId() {
    return this.active.id;
  }
  get scheduler() {
    return this.active.scheduler;
  }
  /** 目前用來計分的策略（RANDOM_TIER 時為上一個配額策略） */
  get scoring() {
    return this.scoringStrategy.scoring;
  }
  get antiSkew() {
    return this.active.antiSkew ?? this.scoringStrategy.antiSkew;
  }
  /**
   * R-13、R-14：涉及 RANDOM_TIER，或本輪還沒有作答（尚未開始）→ 立即生效；
   * 配額策略之間且本輪已經開始作答 → 等本輪結束後生效
   */
  requestSwitch(id) {
    const target = this.registry.getConfig(id);
    if (id === this.active.id) {
      this.cycle.pending_strategy_id = null; // 選回目前的策略：取消等待中的切換
      return;
    }
    const involvesRandom =
      this.active.config.scheduler === 'RANDOM_TIER' || target.scheduler === 'RANDOM_TIER';
    if (involvesRandom || !this.scheduler.hasStarted()) {
      this.apply(id);
      return;
    }
    this.cycle.pending_strategy_id = id;
  }
  /** 每次出題前呼叫：一輪結束就開新輪，有 pending 先切換 */
  beginCycleIfNeeded() {
    const pending = this.cycle.pending_strategy_id;
    // 有等待中的切換、且本輪還沒作答（包含本輪剛結束）→ 立即切換
    // （例如舊版留下的 pending，或載入的紀錄本來就帶著 pending）
    if (pending && !this.scheduler.hasStarted()) {
      this.apply(pending);
      return;
    }
    if (this.scheduler.isCycleEnd()) this.scheduler.startNewCycle();
  }
  apply(id) {
    const next = this.registry.create(id, this.deps());
    if (next.scoring) {
      const oldScoring = this.scoring;
      this.scoringStrategy = next;
      this.cycle.scoring_strategy_id = id;
      if (!sameScoreRanges(oldScoring, next.scoring)) this.onScoringChanged(oldScoring, next.scoring);
    }
    this.active = next;
    this.cycle.active_strategy_id = id;
    this.cycle.pending_strategy_id = null;
    this.active.scheduler.startNewCycle();
  }
}
