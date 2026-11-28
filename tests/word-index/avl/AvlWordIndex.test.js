// 規格書 七、BDD 驗收情境 24～27：資料調用介面（AVL 單字索引）
import {
  AvlIndexEngine,
  createDefaultIndexRegistry,
  IndexRegistry,
  LocalWordDataAccess,
  TierFreqTimesIndex,
} from '../../../src/index.js';
import { w } from '../../review/helpers.js';
describe('Scenario 24～27：資料調用介面', () => {
  const sample = () => [w('apple', 1, 12, 15), w('banana', 2, 5, 25), w('cherry', 1, 30, 8)];
  const dataAccess = (registry = createDefaultIndexRegistry()) => {
    const da = new LocalWordDataAccess(new AvlIndexEngine(registry));
    da.load({}, {});
    return da;
  };
  test('24 依索引策略與條件查詢', () => {
    const da = dataAccess();
    sample().forEach((r) => da.addWord(r));
    expect(da.search('tier_freq_times', { tier: 1 })).toEqual(['apple', 'cherry']);
    expect(da.search('tier_freq_times', { tier: 1, maxFreq: 20 })).toEqual(['apple']);
    expect(da.search('tier_score_freq_times', { tier: 1, maxScore: 10 })).toEqual(['cherry']);
    expect(da.search('freq_times', { limit: 2 })).toEqual(['banana', 'apple']);
  });
  test('25 新增經仲介層加入所有已設定的索引', () => {
    const da = dataAccess();
    da.addWord(w('ideal', 3, -1, 45));
    expect(da.get('ideal')).toEqual(w('ideal', 3, -1, 45));
    expect(da.snapshotIndexes()).toEqual({
      freq_times: ['ideal'],
      tier_freq_times: ['ideal'],
      tier_score_freq_times: ['ideal'],
    });
  });
  test('26 更新帶入舊資料與新資料', () => {
    const da = dataAccess();
    sample().forEach((r) => da.addWord(r));
    const old = da.get('apple');
    const next = { ...old, tier: 2, freq_times: 4, score: 23 };
    da.updateWord(old, next);
    expect(da.get('apple')).toEqual(next);
    expect(da.snapshotIndexes()).toEqual({
      freq_times: ['apple', 'banana', 'cherry'],
      tier_freq_times: ['cherry', 'apple', 'banana'],
      tier_score_freq_times: ['cherry', 'apple', 'banana'],
    });
    expect(() => da.updateWord(old, next)).toThrow(/舊資料已過期/);
  });
  test('27 只作用於已設定的索引', () => {
    const registry = new IndexRegistry().register(new TierFreqTimesIndex());
    const da = dataAccess(registry);
    da.addWord(w('ideal', 3, -1, 45));
    expect(da.snapshotIndexes()).toEqual({ tier_freq_times: ['ideal'] });
    expect(() => da.search('freq_times', {})).toThrow(/索引未註冊/);
  });
});
