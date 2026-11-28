import { fileURLToPath } from 'node:url';
// 演算法與模組的單元測試（規格書六）
import {
  AvlTree,
  buildSequence,
  DescendingRestartFallback,
  LocalWordDataAccess,
  createDefaultIndexRegistry,
  learningStateKey,
  validateStrategyConfig,
  toLocalIsoString,
} from '../src/index.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { w } from './helpers.js';
const readPublic = (f) =>
  JSON.parse(readFileSync(join(fileURLToPath(new URL('../public', import.meta.url)), f), 'utf8'));
test('6.1 NEW_WORD_SPRINT 的輪詢序列', () => {
  expect(buildSequence({ 1: 5, 2: 4, 3: 7, 4: 3, 5: 1 }, 20).join(',')).toBe(
    '3,1,2,4,3,1,3,2,5,1,3,4,2,3,1,3,4,2,1,3',
  );
});
test('6.2 遞補的實際尋找順序', () => {
  const fb = new DescendingRestartFallback();
  const orderFor = (plan) => {
    const seen = [];
    fb.resolve(plan, (t) => {
      if (!seen.includes(t)) seen.push(t);
      return false;
    });
    return seen.join(',');
  };
  expect(orderFor(5)).toBe('5,4,3,2,1');
  expect(orderFor(4)).toBe('4,3,2,1,5');
  expect(orderFor(3)).toBe('3,2,1,4,5');
  expect(orderFor(2)).toBe('2,1,3,4,5');
  expect(orderFor(1)).toBe('1,3,2,4,5');
  expect(fb.resolve(2, () => false)).toBeNull();
  expect(fb.resolve(2, (t) => t === 5)).toBe(5);
});
test('AVL 樹：隨機插入與刪除後仍與排序結果一致', () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const tree = new AvlTree((a, b) => a - b);
  const set = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = Math.floor(rnd() * 500);
    if (rnd() < 0.6) {
      tree.insert(v);
      set.add(v);
    } else {
      expect(tree.remove(v)).toBe(set.delete(v));
    }
  }
  expect(tree.toArray()).toEqual([...set].sort((a, b) => a - b));
  expect(tree.size()).toBe(set.size);
  expect([...tree.iterateFrom((v) => v >= 250)]).toEqual(
    [...set].filter((v) => v >= 250).sort((a, b) => a - b),
  );
});
test('載入時 indexes 與 words 不一致會重新排序（8.3）', () => {
  const da = new LocalWordDataAccess(createDefaultIndexRegistry());
  da.load({ a: w('a', 1, 3, 10), b: w('b', 1, 1, 12) }, { freq_times: ['a', 'b'], tier_freq_times: ['a'] });
  expect(da.snapshotIndexes()).toEqual({
    freq_times: ['b', 'a'],
    tier_freq_times: ['b', 'a'],
    tier_score_freq_times: ['a', 'b'],
  });
});
test('策略檔驗證：cycle.size 必須等於配額加總', () => {
  const ok = readPublic('strategy_forgetting_curve.json');
  expect(() => validateStrategyConfig(ok)).not.toThrow();
  const bad = { ...ok, cycle: { ...ok.cycle, size: 21 } };
  expect(() => validateStrategyConfig(bad)).toThrow(/不一致/);
  expect(() => validateStrategyConfig(readPublic('strategy_random_tier.json'))).not.toThrow();
});
test('R-70 localStorage key', () => {
  expect(learningStateKey('vocabulary_dict.json')).toBe('vocabulary_dict_learning_state.json');
  expect(learningStateKey('data/toeic.json')).toBe('toeic_learning_state.json');
});
test('時間格式帶時區', () => {
  const s = toLocalIsoString(new Date('2026-11-28T03:15:00+08:00'));
  expect(Date.parse(s)).toBe(Date.parse('2026-11-28T03:15:00+08:00'));
  expect(s).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);
});
