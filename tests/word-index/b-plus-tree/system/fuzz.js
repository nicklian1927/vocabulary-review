/** 5. 隨機混合操作（固定種子，可重現） */
import { test } from '../../../shared/runner.js';
import { setup, checkAll, fail } from '../framework/harness.js';

function rng(seed) {
  return () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
}

const RUNS = [
  // [名稱, 種子, 步數, tier 範圍, 值範圍]
  ['大量相等鍵（tier 0~2、值 0~4），300 步', 1, 300, 3, 5],
  ['少量相等鍵（tier 0~4、值 0~999），300 步', 2, 300, 5, 1000],
  ['持續成長到 25 個以上葉節點，600 步', 3, 600, 3, 1000],
];

export default function fuzzSuite(F) {
  const S = F.strategy;
  for (const [name, seed, ops, tierRange, valRange] of RUNS) {
    test(F, '隨機', name, () => {
      const r = rng(seed);
      const ri = (n) => Math.floor(r() * n);
      const { sys, model } = setup(S, F.base);
      let next = 0;
      for (let i = 0; i < ops; i++) {
        const keys = Object.keys(sys.words);
        const op = keys.length === 0 ? 0 : ri(3);
        let desc;
        if (op === 0) {
          const w = {
            word_key: `r${next++}`,
            tier: ri(tierRange),
            freq_times: ri(valRange),
            score: ri(valRange),
          };
          desc = `insert ${JSON.stringify(w)}`;
          sys.insert(w);
          model.insert(w);
        } else if (op === 1) {
          const key = keys[ri(keys.length)];
          const patch = {};
          if (r() < 0.5) patch.tier = ri(tierRange);
          if (r() < 0.5) patch.freq_times = ri(valRange);
          if (r() < 0.5) patch.score = ri(valRange);
          desc = `update ${key} ${JSON.stringify(patch)}`;
          sys.update(key, patch);
          model.update(key, patch);
        } else {
          const key = keys[ri(keys.length)];
          desc = `delete ${key}`;
          sys.delete(key);
          model.delete(key);
        }
        try {
          checkAll(S, sys, model);
        } catch (e) {
          fail(`第 ${i + 1} 步 ${desc}：${e.message}`);
        }
      }
    });
  }
}
