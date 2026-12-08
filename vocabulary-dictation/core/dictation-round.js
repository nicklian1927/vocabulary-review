// ============================================================
// 聽寫（輸入學習模式）的輪次機制：與畫面無關的純函式，狀態是可以直接 JSON 保存的物件
//
//   - 每一輪：每個單字至少出現一次，順序隨機（盡量避免同一個字連續出現）
//   - 答錯（輸入錯誤或翻卡）：本輪這個字算「不熟」，並在本輪稍後重新測試一次
//   - 本輪全部測完 → 總整理（答對 / 答錯）
//   - 下一輪：上一輪答錯的字多出現幾次（1 + 錯誤次數，最多 1 + MAX_EXTRA 次）
//   - 某一輪全部一次就答對 → 完成
// ============================================================

export const DICTATION_VERSION = 1;
/** 上一輪答錯的字，下一輪最多多出現幾次 */
export const MAX_EXTRA = 2;

/** 隨機整數 [min, max] */
function randomInt(min, max, random) {
  return min + Math.floor(random() * (max - min + 1));
}

/** 洗牌，並盡量避免同一個字連續出現 */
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
        // 依剩餘次數加權抽一個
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

function startRound(state, weights, random) {
  state.weights = weights;
  state.queue = buildQueue(weights, random);
  state.pos = 0;
  state.cardMissed = false;
  state.stats = Object.fromEntries(Object.keys(weights).map((k) => [k, { errors: 0, passes: 0 }]));
  state.phase = 'testing';
  return state;
}

/** 第一輪：每個字出現一次 */
export function createDictation(itemKeys, random = Math.random) {
  const keys = [...new Set(itemKeys)];
  const state = { version: DICTATION_VERSION, itemKeys: [...keys].sort(), round: 1, history: [] };
  return startRound(state, Object.fromEntries(keys.map((k) => [k, 1])), random);
}

/** 保存的狀態是否還能用在這組單字（格式正確、單字沒有增減） */
export function isUsableState(state, itemKeys) {
  if (!state || state.version !== DICTATION_VERSION || !Array.isArray(state.queue)) return false;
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
 * 答錯（輸入錯誤或翻卡）：本輪這個字算不熟，離開這張卡時會排入本輪稍後重新測試。
 * 同一張卡只算一次錯（輸錯後再翻卡不會重複計算）。
 */
export function markMiss(state) {
  const key = currentKey(state);
  if (!key || state.cardMissed) return state;
  state.stats[key].errors += 1;
  state.cardMissed = true;
  return state;
}

/** 輸入正確 */
export function markPass(state) {
  const key = currentKey(state);
  if (key) state.stats[key].passes += 1;
  return state;
}

/** 本輪的結果：一次都沒錯的是答對，有錯過的是答錯 */
export function roundResult(state) {
  const correct = [];
  const wrong = [];
  for (const [key, s] of Object.entries(state.stats)) {
    if (s.errors > 0) wrong.push({ key, errors: s.errors });
    else correct.push(key);
  }
  wrong.sort((a, b) => b.errors - a.errors || a.key.localeCompare(b.key));
  correct.sort((a, b) => a.localeCompare(b));
  return { round: state.round, total: correct.length + wrong.length, cards: state.queue.length, correct, wrong };
}

/** 換下一張：這張答錯過就排回本輪稍後（中間至少隔 2 張，剩下不夠時排在最後）；本輪結束時進入總整理 */
export function advance(state, random = Math.random) {
  const key = currentKey(state);
  if (!key) return state;
  if (state.cardMissed) {
    const after = state.queue.length - (state.pos + 1); // 後面還有幾張
    const at = randomInt(state.pos + 1 + Math.min(2, after), state.queue.length, random);
    state.queue.splice(at, 0, key);
  }
  state.cardMissed = false;
  state.pos += 1;
  if (state.pos >= state.queue.length) {
    const result = roundResult(state);
    state.history.push(result);
    state.phase = result.wrong.length === 0 ? 'complete' : 'summary';
  }
  return state;
}

/** 下一輪的出現次數：上一輪答錯的字 1 + 錯誤次數（最多 1 + MAX_EXTRA），答對的 1 次 */
export function nextWeights(state) {
  return Object.fromEntries(
    Object.entries(state.stats).map(([k, s]) => [k, s.errors > 0 ? 1 + Math.min(s.errors, MAX_EXTRA) : 1]),
  );
}

/** 依上一輪的結果開始下一輪 */
export function nextRound(state, random = Math.random) {
  if (state.phase !== 'summary') return state;
  const weights = nextWeights(state);
  state.round += 1;
  return startRound(state, weights, random);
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
