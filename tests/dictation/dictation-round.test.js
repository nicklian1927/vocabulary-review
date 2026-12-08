import { describe, expect, it } from "vitest";
import {
  advance,
  buildQueue,
  createDictation,
  currentKey,
  isCorrectAnswer,
  isUsableState,
  markMiss,
  markPass,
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
    } else {
      markPass(state);
    }
    advance(state, random);
  }
  return seen;
}

describe("dictation round", () => {
  const keys = ["apple", "banana", "cherry", "date", "elder"];

  it("first round shows every word exactly once", () => {
    const state = createDictation(keys, seeded(3));
    expect([...state.queue].sort()).toEqual(keys);
    expect(state.round).toBe(1);
    expect(state.phase).toBe("testing");
  });

  it("all correct on first round → complete", () => {
    const state = createDictation(keys, seeded(3));
    playRound(state);
    expect(state.phase).toBe("complete");
    expect(state.history[0]).toMatchObject({
      round: 1,
      total: 5,
      cards: 5,
      wrong: [],
    });
  });

  it("a missed word is retested later in the same round", () => {
    const state = createDictation(keys, seeded(3));
    const seen = playRound(state, ["cherry"]);
    expect(seen.filter((k) => k === "cherry")).toHaveLength(2);
    expect(seen.length).toBe(6);
    expect(state.phase).toBe("summary");
    const r = state.history[0];
    expect(r.wrong).toEqual([{ key: "cherry", errors: 1 }]);
    expect(r.correct).toHaveLength(4);
  });

  it("retest is placed with at least 2 cards in between when possible", () => {
    for (let seed = 1; seed < 40; seed++) {
      const state = createDictation(keys, seeded(seed));
      const key = currentKey(state);
      markMiss(state);
      advance(state, seeded(seed + 100));
      const at = state.queue.indexOf(key, 1);
      expect(at).toBeGreaterThanOrEqual(3);
    }
  });

  it("wrong input then flip on the same card counts once", () => {
    const state = createDictation(keys, seeded(3));
    const key = currentKey(state);
    markMiss(state);
    markMiss(state);
    expect(state.stats[key].errors).toBe(1);
  });

  it("next round: wrong words appear more often, until all correct", () => {
    const state = createDictation(keys, seeded(3));
    playRound(state, ["banana", "date"]);
    expect(state.phase).toBe("summary");
    nextRound(state, seeded(9));
    expect(state.round).toBe(2);
    const counts = Object.fromEntries(
      keys.map((k) => [k, state.queue.filter((q) => q === k).length]),
    );
    expect(counts).toEqual({
      apple: 1,
      banana: 2,
      cherry: 1,
      date: 2,
      elder: 1,
    });
    playRound(state);
    expect(state.phase).toBe("complete");
    expect(state.history).toHaveLength(2);
  });

  it("repeated misses within a round raise the next-round count (capped)", () => {
    const state = createDictation(["a", "b"], seeded(3));
    // a 連續錯 5 次
    let guard = 0;
    while (state.phase === "testing" && guard++ < 50) {
      const key = currentKey(state);
      if (key === "a" && state.stats.a.errors < 5) markMiss(state);
      else markPass(state);
      advance(state, seeded(guard));
    }
    expect(state.stats.a.errors).toBe(5);
    nextRound(state, seeded(1));
    expect(state.queue.filter((k) => k === "a")).toHaveLength(3);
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
