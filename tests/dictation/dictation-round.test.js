import { describe, expect, it } from "vitest";
import {
  advance,
  buildQueue,
  createDictation,
  cumulativeSummary,
  currentKey,
  isCorrectAnswer,
  isUsableState,
  markMiss,
  nextPlan,
  nextRound,
  progress,
} from "../../vocabulary-dictation/core/dictation-round.js";

/** 可重現的亂數 */
function seeded(seed = 1) {
  let s = seed;
  return () => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  };
}

/** 照順序作答：wrongOnce 裡的字第一次出現時答錯（翻卡），其他都答對 */
function playRound(state, wrongOnce = [], random = seeded(7)) {
  const missed = new Set();
  const seen = [];
  while (state.phase === "testing") {
    const key = currentKey(state);
    seen.push(key);
    if (wrongOnce.includes(key) && !missed.has(key)) {
      missed.add(key);
      markMiss(state);
    }
    advance(state, random);
  }
  return seen;
}

const countIn = (queue, keys) =>
  Object.fromEntries(keys.map((k) => [k, queue.filter((q) => q === k).length]));

describe("dictation round", () => {
  const keys = ["apple", "banana", "cherry", "date", "elder"];

  it("first round shows every word exactly once", () => {
    const state = createDictation(keys, seeded(3));
    expect([...state.queue].sort()).toEqual(keys);
    expect(state.round).toBe(1);
    expect(state.phase).toBe("testing");
  });

  it("round ends with a summary; all correct still allows the next round", () => {
    const state = createDictation(keys, seeded(3));
    playRound(state);
    expect(state.phase).toBe("summary");
    expect(state.history[0]).toMatchObject({
      round: 1,
      total: 5,
      cards: 5,
      wrong: [],
    });
    nextRound(state, seeded(1));
    expect(state.round).toBe(2);
    expect([...state.queue].sort()).toEqual(keys);
  });

  it("a missed word is retested later in the same round", () => {
    const state = createDictation(keys, seeded(3));
    const seen = playRound(state, ["cherry"]);
    expect(seen.filter((k) => k === "cherry")).toHaveLength(2);
    expect(state.history[0]).toMatchObject({
      cards: 6,
      wrong: [{ key: "cherry", errors: 1 }],
    });
    expect(state.history[0].correct).toHaveLength(4);
  });

  it("retest is placed with at least 2 cards in between when possible", () => {
    for (let seed = 1; seed < 40; seed++) {
      const state = createDictation(keys, seeded(seed));
      const key = currentKey(state);
      markMiss(state);
      advance(state, seeded(seed + 100));
      expect(state.queue.indexOf(key, 1)).toBeGreaterThanOrEqual(3);
    }
  });

  it("wrong input then flip on the same card counts once", () => {
    const state = createDictation(keys, seeded(3));
    const key = currentKey(state);
    markMiss(state);
    markMiss(state);
    expect(state.stats[key].errors).toBe(1);
  });

  it("errors accumulate across rounds and never decrease", () => {
    const state = createDictation(keys, seeded(3));
    playRound(state, ["banana", "date"]);
    expect(nextPlan(state).banana).toEqual({ count: 2, reason: "wrong" });
    nextRound(state, seeded(9));
    expect(countIn(state.queue, keys)).toEqual({
      apple: 1,
      banana: 2,
      cherry: 1,
      date: 2,
      elder: 1,
    });

    playRound(state, ["banana"]); // 第 2 輪：banana 再錯，date 答對
    expect(nextPlan(state).banana).toEqual({ count: 3, reason: "wrong" });
    expect(nextPlan(state).date).toEqual({ count: 2, reason: "accumulated" });
    nextRound(state, seeded(10));
    expect(countIn(state.queue, keys)).toEqual({
      apple: 1,
      banana: 3,
      cherry: 1,
      date: 2,
      elder: 1,
    });

    playRound(state); // 第 3 輪全對：次數維持，不會減少
    nextRound(state, seeded(11));
    expect(countIn(state.queue, keys)).toEqual({
      apple: 1,
      banana: 3,
      cherry: 1,
      date: 2,
      elder: 1,
    });
  });

  it("repeated misses within a round all add to the next-round count", () => {
    const state = createDictation(["a", "b"], seeded(3));
    let guard = 0;
    while (state.phase === "testing" && guard++ < 50) {
      if (currentKey(state) === "a" && state.stats.a.errors < 5)
        markMiss(state);
      advance(state, seeded(guard));
    }
    expect(state.stats.a.errors).toBe(5);
    nextRound(state, seeded(1));
    expect(state.queue.filter((k) => k === "a")).toHaveLength(6);
  });

  it("accumulates results across rounds", () => {
    const state = createDictation(keys, seeded(3));
    playRound(state, ["banana"]);
    nextRound(state, seeded(2));
    playRound(state, ["banana", "cherry"]);
    const c = cumulativeSummary(state);
    expect(c.rounds).toBe(2);
    expect(c.cards).toBe(6 + 8); // 第 1 輪 5+1 張；第 2 輪 6 張（banana×2）+ 2 張重測
    expect(c.firstTryRate).toBeCloseTo(7 / 10);
    const banana = c.words.find((w) => w.key === "banana");
    expect(banana).toMatchObject({
      rounds: 2,
      missedRounds: 2,
      errors: 2,
      nextCount: 3,
      status: "missed",
    });
    expect(c.words[0].key).toBe("banana"); // 最需要加強的排前面
    expect(c.words.find((w) => w.key === "apple")).toMatchObject({
      status: "perfect",
      firstTryRate: 1,
      nextCount: 1,
    });
    expect(c).toMatchObject({ missed: 2, perfect: 3 });
  });

  it("progress grows when a card is requeued", () => {
    const state = createDictation(keys, seeded(3));
    markMiss(state);
    advance(state, seeded(1));
    expect(progress(state)).toEqual({ current: 2, total: 6 });
  });

  it("buildQueue avoids adjacent duplicates when possible", () => {
    for (let seed = 1; seed < 30; seed++) {
      const q = buildQueue({ a: 3, b: 3, c: 1, d: 1, e: 1 }, seeded(seed));
      expect(q).toHaveLength(9);
      for (let i = 1; i < q.length; i++) expect(q[i]).not.toBe(q[i - 1]);
    }
  });

  it("saved state is reused only for the same set of words", () => {
    const state = JSON.parse(JSON.stringify(createDictation(keys)));
    expect(isUsableState(state, [...keys].reverse())).toBe(true);
    expect(isUsableState(state, keys.slice(1))).toBe(false);
    expect(isUsableState({ ...state, version: 1 }, keys)).toBe(false);
    expect(isUsableState(null, keys)).toBe(false);
  });
});

describe("isCorrectAnswer", () => {
  it("ignores case, spacing, punctuation and curly quotes", () => {
    expect(isCorrectAnswer("  Ideal ", "ideal")).toBe(true);
    expect(isCorrectAnswer("hand in", "hand in...")).toBe(true);
    expect(isCorrectAnswer("well known", "well-known")).toBe(true);
    expect(isCorrectAnswer("don't", "don’t")).toBe(true);
    expect(isCorrectAnswer("idea", "ideal")).toBe(false);
    expect(isCorrectAnswer("", "ideal")).toBe(false);
  });
});
