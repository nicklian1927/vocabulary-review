// ============================================================
// 策略介面 1：出題排程（R-10～R-13，演算法 6.1）
// ============================================================
import { TIERS } from '../constants.js';
/** 平滑加權輪詢產生一輪的 Tier 序列（6.1） */
export function buildSequence(quotas, size) {
  const current = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  const seq = [];
  for (let i = 0; i < size; i++) {
    for (const t of TIERS) current[t] += quotas[String(t)] ?? 0;
    let pick = 1;
    for (const t of TIERS) if (current[t] > current[pick]) pick = t; // 同分取編號小
    current[pick] -= size;
    seq.push(pick);
  }
  return seq;
}
/** 配額策略：讀寫 cycle_state.remaining_quotas */
export class QuotaRoundRobinScheduler {
  cycle;
  tierQuotas;
  size;
  consumesQuota = true;
  sequence;
  constructor(cycle, tierQuotas, size) {
    this.cycle = cycle;
    this.tierQuotas = tierQuotas;
    this.size = size;
    this.sequence = buildSequence(tierQuotas, size);
  }
  remainingSum() {
    return TIERS.reduce((s, t) => s + (this.cycle.remaining_quotas[String(t)] ?? 0), 0);
  }
  nextTierPlan() {
    const position = this.size - this.remainingSum();
    if (position < 0 || position >= this.size) {
      // remaining_quotas 不合理（或本輪已結束）→ 開新的一輪
      this.startNewCycle();
      return this.sequence[0];
    }
    return this.sequence[position];
  }
  onAnswered(tierPlan) {
    const k = String(tierPlan);
    const left = this.cycle.remaining_quotas[k] ?? 0;
    if (left > 0) this.cycle.remaining_quotas[k] = left - 1;
  }
  isCycleEnd() {
    return this.remainingSum() === 0;
  }
  /** 本輪是否已經開始作答（至少答過一題、且還沒結束） */
  hasStarted() {
    const position = this.size - this.remainingSum();
    return position > 0 && position < this.size;
  }
  startNewCycle() {
    const q = {};
    for (const t of TIERS) q[String(t)] = this.tierQuotas[String(t)] ?? 0;
    this.cycle.remaining_quotas = q;
    this.cycle.cycle_size = this.size;
  }
}
/** RANDOM_TIER：每題隨機 Tier 1～5，不扣配額（R-11） */
export class RandomTierScheduler {
  random;
  consumesQuota = false;
  constructor(random) {
    this.random = random;
  }
  nextTierPlan() {
    return this.random.nextInt(1, 5);
  }
  onAnswered() {}
  isCycleEnd() {
    return false;
  }
  hasStarted() {
    return false;
  }
  startNewCycle() {}
}
