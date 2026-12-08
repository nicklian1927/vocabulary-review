// ============================================================
// 單字聽寫的輪次機制：與畫面無關的純函式，狀態是可以直接 JSON 保存的物件
//
//   - 每一輪：每個單字至少出現一次，順序隨機（盡量避免同一個字連續出現）
//   - 答錯（輸入錯誤或翻卡）：本輪這個字算答錯，並在本輪稍後重新測試一次
//   - 本輪全部測完 → 本輪結果，並累計到每個字的總成績
//   - 下一輪的出現次數（為了後續學習，錯過的字會重複出現）：
//       上一輪答錯：1 + 錯誤次數（最多 1 + MAX_EXTRA 次）
//       曾經答錯、但還沒連續 MASTER_STREAK 輪一次答對：REINFORCE_COUNT 次（複習中）
//       其他：1 次
//   - 輪次不會結束，可以一直繼續；「重新測試」清除全部紀錄
// ============================================================

export const DICTATION_VERSION = 2;
/** 上一輪答錯的字，下一輪最多多出現幾次 */
export const MAX_EXTRA = 2;
/** 曾經答錯的字，要連續幾輪一次答對才回到只出現 1 次 */
export const MASTER_STREAK = 2;
/** 複習中的字每輪出現幾次 */
export const REINFORCE_COUNT = 2;

function randomInt(min, max, random) {
  return min + Math.floor(random() * (max - min + 1));
}

/** 依出現次數排出隨機順序，盡量避免同一個字連續出現 */
export function buildQueue(weights, random = Math.random) {
  const left = Object.fromEntries(Object.entries(weights).filter(([, n]) => n > 0));
  let total = Object.values(left).reduce((a, b) => a + b, 0);
  const queue = [];
  let prev = null;
  while (total > 0) {
    const candidates = Object.keys(left).filter((k) => left[k] > 0 && k !== prev);
    let pick;
    if (!candidates.length) {
      pick = prev; // 只剩同一個字，無法避免連續
    } else {
      // 某個字剩下超過一半時必須先排它，否則最後會被迫連續
      pick = candidates.find((k) => left[k] * 2 > total);
      if (!pick) {
        const sum = candidates.reduce((a, k) => a + left[k], 0);
        let r = random() * sum;
        pick = candidates.find((k) => (r -= left[k]) < 0) ?? candidates[candidates.length - 1];
      }
    }
    queue.push(pick);
    left[pick] -= 1;
    total -= 1;
    prev = pick;
  }
  return queue;
}

const emptyTotals = () => ({ rounds: 0, cards: 0, errors: 0, missedRounds: 0, streak: 0 });

function startRound(state, weights, random) {
  state.weights = weights;
  state.queue = buildQueue(weights, random);
  state.pos = 0;
  state.cardMissed = false;
  state.stats = Object.fromEntries(Object.keys(weights).map((k) => [k, { cards: 0, errors: 0 }]));
  state.phase = 'testing';
  return state;
}

/** 第一輪：每個字出現一次 */
export function createDictation(itemKeys, random = Math.random) {
  const keys = [...new Set(itemKeys)];
  const state = {
    version: DICTATION_VERSION,
    itemKeys: [...keys].sort(),
    round: 1,
    history: [],
    totals: Object.fromEntries(keys.map((k) => [k, emptyTotals()])),
  };
  return startRound(state, Object.fromEntries(keys.map((k) => [k, 1])), random);
}

/** 保存的狀態是否還能用在這組單字（格式正確、單字沒有增減） */
export function isUsableState(state, itemKeys) {
  if (!state || state.version !== DICTATION_VERSION || !Array.isArray(state.queue) || !state.totals) return false;
  const keys = [...new Set(itemKeys)].sort();
  return (
    Array.isArray(state.itemKeys) &&
    state.itemKeys.length === keys.length &&
    state.itemKeys.every((k, i) => k === keys[i])
  );
}

export function currentKey(state) {
  return state.phase === 'testing' ? (state.queue[state.pos] ?? null) : null;
}

/** 本輪進度：第 current / total 張（total 會因為重新測試而增加） */
export function progress(state) {
  return { current: Math.min(state.pos + 1, state.queue.length), total: state.queue.length };
}

/**
 * 答錯（輸入錯誤或翻卡）：本輪這個字算答錯，離開這張卡時會排入本輪稍後重新測試。
 * 同一張卡只算一次錯（輸錯後再翻卡不會重複計算）。
 */
export function markMiss(state) {
  const key = currentKey(state);
  if (!key || state.cardMissed) return state;
  state.stats[key].errors += 1;
  state.cardMissed = true;
  return state;
}

/** 本輪的結果：一次都沒錯的是答對，有錯過的是答錯 */
export function roundResult(state) {
  const correct = [];
  const wrong = [];
  let cards = 0;
  for (const [key, s] of Object.entries(state.stats)) {
    cards += s.cards;
    if (s.errors > 0) wrong.push({ key, errors: s.errors });
    else correct.push(key);
  }
  wrong.sort((a, b) => b.errors - a.errors || a.key.localeCompare(b.key));
  correct.sort((a, b) => a.localeCompare(b));
  return { round: state.round, total: correct.length + wrong.length, cards, correct, wrong };
}

/** 本輪結束：每個字的結果累計到 totals */
function accumulate(state) {
  for (const [key, s] of Object.entries(state.stats)) {
    const t = (state.totals[key] ??= emptyTotals());
    t.rounds += 1;
    t.cards += s.cards;
    t.errors += s.errors;
    if (s.errors > 0) {
      t.missedRounds += 1;
      t.streak = 0;
    } else {
      t.streak += 1;
    }
  }
}

/** 換下一張：這張答錯過就排回本輪稍後（中間至少隔 2 張，剩下不夠時排在最後）；本輪測完時結算 */
export function advance(state, random = Math.random) {
  const key = currentKey(state);
  if (!key) return state;
  state.stats[key].cards += 1;
  if (state.cardMissed) {
    const after = state.queue.length - (state.pos + 1); // 後面還有幾張
    const at = randomInt(state.pos + 1 + Math.min(2, after), state.queue.length, random);
    state.queue.splice(at, 0, key);
  }
  state.cardMissed = false;
  state.pos += 1;
  if (state.pos >= state.queue.length) {
    accumulate(state);
    state.history.push(roundResult(state));
    state.phase = 'summary';
  }
  return state;
}

/**
 * 下一輪每個字的出現次數與原因。
 * @returns {Record<string, { count: number, reason: 'wrong' | 'reinforce' | 'normal' }>}
 */
export function nextPlan(state) {
  const plan = {};
  for (const key of Object.keys(state.stats)) {
    const errors = state.stats[key].errors;
    const t = state.totals[key] ?? emptyTotals();
    if (errors > 0) plan[key] = { count: 1 + Math.min(errors, MAX_EXTRA), reason: 'wrong' };
    else if (t.missedRounds > 0 && t.streak < MASTER_STREAK) plan[key] = { count: REINFORCE_COUNT, reason: 'reinforce' };
    else plan[key] = { count: 1, reason: 'normal' };
  }
  return plan;
}

/** 依上一輪的結果與累計成績開始下一輪 */
export function nextRound(state, random = Math.random) {
  if (state.phase !== 'summary') return state;
  const weights = Object.fromEntries(Object.entries(nextPlan(state)).map(([k, p]) => [k, p.count]));
  state.round += 1;
  return startRound(state, weights, random);
}

/**
 * 累計成績：全部輪次的總覽，以及每個字的累計（依需要加強的程度排序）。
 * firstTryRate：一次答對的輪次比例
 */
export function cumulativeSummary(state) {
  const words = Object.entries(state.totals)
    .map(([key, t]) => ({
      key,
      ...t,
      firstTryRate: t.rounds ? (t.rounds - t.missedRounds) / t.rounds : null,
      status: t.rounds === 0 ? 'new' : t.missedRounds === 0 ? 'perfect' : t.streak >= MASTER_STREAK ? 'mastered' : 'learning',
    }))
    .sort((a, b) => b.missedRounds - a.missedRounds || b.errors - a.errors || a.key.localeCompare(b.key));
  const rounds = state.history.length;
  const roundAnswers = state.history.reduce((a, h) => a + h.total, 0);
  const roundCorrect = state.history.reduce((a, h) => a + h.correct.length, 0);
  return {
    rounds,
    cards: state.history.reduce((a, h) => a + h.cards, 0),
    firstTryRate: roundAnswers ? roundCorrect / roundAnswers : null,
    learning: words.filter((w) => w.status === 'learning').length,
    mastered: words.filter((w) => w.status === 'mastered' || w.status === 'perfect').length,
    words,
  };
}

/** 比對答案：不分大小寫，忽略標點、多餘空白，連字號視同空白，彎引號視同 ' */
export function normalizeAnswer(text) {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[‘’`´]/g, "'")
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCorrectAnswer(input, word) {
  const a = normalizeAnswer(input);
  return a !== '' && a === normalizeAnswer(word);
}
