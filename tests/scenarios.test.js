// 規格書 七、BDD 驗收情境 1～27
import {
  createDefaultIndexRegistry,
  IndexRegistry,
  LocalWordDataAccess,
  MemoryStorage,
  TierFreqTimesIndex,
} from '../src/index.js';
import {
  createHarness,
  fixedRandom,
  harnessWithState,
  KEY,
  makeState,
  w,
  wordsInAllTiers,
} from './helpers.js';
const q = (r) => r;
describe('Scenario 1～5：載入與結算', () => {
  test('1 新字首次載入', async () => {
    const h = createHarness();
    await h.app.init('vocabulary_dict.json');
    h.app.addWords(['ideal']);
    const s = h.stored();
    expect(s.words.ideal).toEqual({ word_key: 'ideal', tier: 3, freq_times: -1, score: 45 });
    expect(s.tiers['tier-3']).toEqual({ tier: 3, freq_min: 0, freq_max: 0, words: {} });
    expect(s.indexes).toEqual({
      freq_times: ['ideal'],
      tier_freq_times: ['ideal'],
      tier_score_freq_times: ['ideal'],
    });
  });
  test('2 已存在的字不重複載入', async () => {
    const h = await harnessWithState(makeState([w('ideal', 1, 11, 15)]));
    expect(h.app.addWords(['ideal'])).toEqual([]);
    expect(h.stored().words.ideal).toEqual(w('ideal', 1, 11, 15));
  });
  test('3 答對加分且留在原 Tier', async () => {
    const h = await harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    h.app.settle({ word_key: 'ideal', tier_plan: 3, result: 'CORRECT' });
    const s = h.stored();
    expect(s.words.ideal).toEqual(w('ideal', 3, 1, 52));
    expect(s.tiers['tier-3'].freq_max).toBe(1);
  });
  test('4 NEUTRAL 持平', async () => {
    const h = await harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    h.app.settle({ word_key: 'ideal', tier_plan: 3, result: 'NEUTRAL' });
    expect(h.stored().words.ideal).toEqual(w('ideal', 3, 1, 45));
  });
  test('5 跨 Tier 搬移與頻率重設', async () => {
    const h = await harnessWithState(
      makeState([w('ideal', 3, 0, 55), w('other', 4, 2, 70), w('other2', 4, 6, 71)], {
        tiers: { 3: { freq_min: 0, freq_max: 0 }, 4: { freq_min: 2, freq_max: 6 } },
      }),
    );
    h.app.settle({ word_key: 'ideal', tier_plan: 3, result: 'CORRECT' });
    const s = h.stored();
    expect(s.words.ideal).toEqual(w('ideal', 4, 1, 62));
    expect(s.tiers['tier-4']).toMatchObject({ freq_min: 2, freq_max: 6 });
    expect(s.tiers['tier-3']).toMatchObject({ freq_min: 0, freq_max: 0 });
    expect(h.app.search('tier_freq_times', { tier: 4 })).toEqual(['ideal', 'other', 'other2']);
    expect(h.app.search('tier_freq_times', { tier: 3 })).toEqual([]);
  });
});
describe('Scenario 6～11：出題、遞補、選字', () => {
  test('6 平滑加權輪詢出題順序', async () => {
    const h = await harnessWithState(makeState(wordsInAllTiers()));
    const plans = [];
    for (let i = 0; i < 20; i++) {
      const r = q(h.app.nextQuestion());
      plans.push(r.tier_plan);
      h.app.settle({ word_key: r.word_key, tier_plan: r.tier_plan, result: 'NEUTRAL' });
    }
    expect(plans.join(',')).toBe('1,2,3,1,4,2,3,1,5,1,2,3,1,2,3,1,4,2,3,1');
    expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
  });
  test('7 配額在作答後才扣', async () => {
    const h = await harnessWithState(makeState(wordsInAllTiers()));
    const first = q(h.app.nextQuestion());
    expect(first.tier_plan).toBe(1);
    expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
    const again = q(h.app.nextQuestion());
    expect(again.tier_plan).toBe(1);
    expect(again.word_key).toBe(first.word_key);
  });
  test('8 遞補並扣原計畫配額', async () => {
    const h = await harnessWithState(
      makeState([w('ideal', 3, 0, 45)], { cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } } }),
    );
    const r = q(h.app.nextQuestion());
    expect(r.tier_plan).toBe(2);
    expect(r.tier_actual).toBe(3);
    h.app.settle({ word_key: r.word_key, tier_plan: r.tier_plan, result: 'NEUTRAL' });
    expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 6, 2: 4, 3: 5, 4: 2, 5: 1 });
  });
  test('9 題庫為空', async () => {
    const h = createHarness();
    await h.app.init('vocabulary_dict.json');
    expect(h.app.nextQuestion()).toEqual({ kind: 'NO_WORD' });
  });
  test('10 選 freq_times 最低的字與 freq_min 上調', async () => {
    const h = await harnessWithState(
      makeState([w('bread', 2, 1, 30), w('apple', 2, 1, 25)], {
        cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } },
      }),
    );
    const r = q(h.app.nextQuestion());
    expect(r.word_key).toBe('apple');
    expect(h.stored().tiers['tier-2'].freq_min).toBe(1);
  });
  test('11 防偏移觸發', async () => {
    const h = await harnessWithState(
      makeState([w('apple', 2, 5, 25), w('bread', 2, 2, 26), w('cake', 2, 7, 27)], {
        cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } },
        tiers: { 2: { freq_min: 0, freq_max: 7 } },
      }),
    );
    const r = q(h.app.nextQuestion());
    expect(r.word_key).toBe('bread');
    expect(h.stored().tiers['tier-2'].freq_min).toBe(2);
  });
});
describe('Scenario 12～13：時間收回', () => {
  test('12 未滿 24 小時不收回', async () => {
    const h = await harnessWithState(makeState([w('ideal', 3, 0, 45)]), { now: '2026-11-29T03:14:00+08:00' });
    h.app.nextQuestion();
    const s = h.stored();
    expect(s.words.ideal.score).toBe(45);
    expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-11-28T03:15:00+08:00'));
  });
  test('13 滿 24 小時全體收回', async () => {
    const h = await harnessWithState(makeState([w('ideal', 3, 0, 45), w('zebra', 5, 0, 85)]), {
      now: '2026-11-30T05:00:00+08:00',
    });
    h.app.nextQuestion();
    const s = h.stored();
    expect(s.words.ideal).toMatchObject({ score: 37, tier: 2 });
    expect(s.words.zebra).toMatchObject({ score: 73, tier: 4 });
    expect(s.indexes.tier_score_freq_times).toEqual(['ideal', 'zebra']);
    expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-11-30T05:00:00+08:00'));
  });
  test('第一次使用只記錄時間（R-50）', async () => {
    const state = makeState([w('ideal', 3, 0, 45)], { cycle: { last_decay_sweep_at: null } });
    const h = await harnessWithState(state, { now: '2026-12-01T10:00:00+08:00' });
    h.app.nextQuestion();
    const s = h.stored();
    expect(s.words.ideal.score).toBe(45);
    expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-12-01T10:00:00+08:00'));
  });
});
describe('Scenario 14～16：策略與續接', () => {
  test('14 RANDOM_TIER 不扣配額、沿用計分策略', async () => {
    const h = await harnessWithState(
      makeState([w('ideal', 3, 0, 45)], {
        cycle: { active_strategy_id: 'RANDOM_TIER', scoring_strategy_id: 'NEW_WORD_SPRINT' },
      }),
      { options: { random: fixedRandom([3]) } },
    );
    const r = q(h.app.nextQuestion());
    expect(r.tier_plan).toBe(3);
    h.app.settle({ word_key: r.word_key, tier_plan: r.tier_plan, result: 'CORRECT' });
    const s = h.stored();
    expect(s.words.ideal.score).toBe(55);
    expect(s.cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
  });
  test('15 配額策略切換於新輪生效', async () => {
    const h = await harnessWithState(makeState(wordsInAllTiers()));
    const answer = () => {
      const r = q(h.app.nextQuestion());
      h.app.settle({ word_key: r.word_key, tier_plan: r.tier_plan, result: 'NEUTRAL' });
    };
    for (let i = 0; i < 12; i++) answer();
    h.app.requestStrategySwitch('NEW_WORD_SPRINT');
    expect(h.stored().cycle_state.pending_strategy_id).toBe('NEW_WORD_SPRINT');
    expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
    for (let i = 0; i < 8; i++) answer();
    const r = q(h.app.nextQuestion());
    const s = h.stored();
    expect(s.cycle_state.active_strategy_id).toBe('NEW_WORD_SPRINT');
    expect(s.cycle_state.pending_strategy_id).toBeNull();
    expect(s.cycle_state.remaining_quotas).toEqual({ 1: 5, 2: 4, 3: 7, 4: 3, 5: 1 });
    expect(r.tier_plan).toBe(3);
  });
  test('16 中途離開後續接', async () => {
    const storage = new MemoryStorage();
    const h = await harnessWithState(makeState(wordsInAllTiers()), { storage });
    for (let i = 0; i < 4; i++) {
      const r = q(h.app.nextQuestion());
      h.app.settle({ word_key: r.word_key, tier_plan: r.tier_plan, result: 'NEUTRAL' });
    }
    expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 5, 2: 4, 3: 4, 4: 2, 5: 1 });
    const reopened = createHarness({ storage });
    await reopened.app.init('vocabulary_dict.json');
    expect(reopened.app.loadSource).toBe('localStorage');
    expect(q(reopened.app.nextQuestion()).tier_plan).toBe(4);
  });
});
describe('Scenario 17：索引排序', () => {
  test('17 索引排序', async () => {
    const h = await harnessWithState(
      makeState([w('apple', 1, 12, 15), w('banana', 2, 5, 25), w('cherry', 1, 30, 8)]),
    );
    h.app.addWords([]); // 觸發存檔
    expect(h.stored().indexes).toEqual({
      freq_times: ['banana', 'apple', 'cherry'],
      tier_freq_times: ['apple', 'cherry', 'banana'],
      tier_score_freq_times: ['cherry', 'apple', 'banana'],
    });
  });
});
describe('Scenario 18～23：載入順序、清除、匯出', () => {
  const fileState = makeState([w('fromfile', 3, 0, 45)]);
  test('18 localStorage 有資料時優先使用', async () => {
    const h = await harnessWithState(makeState([w('fromstorage', 3, 0, 45)]), {
      files: { [`learning_state/${KEY}`]: fileState },
    });
    expect(h.app.loadSource).toBe('localStorage');
    expect(h.fetched).not.toContain(`learning_state/${KEY}`);
    expect(Object.keys(h.stored().words)).toEqual(['fromstorage']);
  });
  test('19 localStorage 沒資料、相對路徑有檔案', async () => {
    const process = vi.fn((s) => s);
    const h = createHarness({
      files: { [`learning_state/${KEY}`]: fileState },
      options: { processor: { process } },
    });
    await h.app.init('vocabulary_dict.json');
    expect(h.app.loadSource).toBe('file');
    expect(process).toHaveBeenCalledOnce();
    expect(Object.keys(h.stored().words)).toEqual(['fromfile']);
  });
  test('20 都沒有時使用初始樣板', async () => {
    const process = vi.fn((s) => s);
    const h = createHarness({ options: { processor: { process } } });
    await h.app.init('vocabulary_dict.json');
    expect(h.app.loadSource).toBe('template');
    expect(process).toHaveBeenCalledOnce();
    const s = h.stored();
    expect(s.words).toEqual({});
    expect(s.indexes).toEqual({ freq_times: [], tier_freq_times: [], tier_score_freq_times: [] });
    expect(s.cycle_state.last_decay_sweep_at).toBeNull();
  });
  test('21 localStorage 資料損壞', async () => {
    const storage = new MemoryStorage();
    storage.setItem(KEY, '{ not json');
    const h = createHarness({ storage, files: { [`learning_state/${KEY}`]: fileState } });
    await h.app.init('vocabulary_dict.json');
    expect(h.app.loadSource).toBe('file');
  });
  test('22 依 key 清除', async () => {
    const storage = new MemoryStorage();
    storage.setItem('toeic_learning_state.json', JSON.stringify(makeState([])));
    const h = await harnessWithState(makeState([w('fromstorage', 3, 0, 45)]), {
      storage,
      files: { [`learning_state/${KEY}`]: fileState },
    });
    await h.app.clearLearningState(KEY);
    expect(storage.getItem('toeic_learning_state.json')).not.toBeNull();
    expect(h.app.loadSource).toBe('file');
    expect(Object.keys(h.stored().words)).toEqual(['fromfile']);
  });
  test('23 匯出', async () => {
    const download = vi.fn();
    const h = await harnessWithState(makeState([w('ideal', 3, 0, 45)]), { options: { download } });
    expect(h.app.exportLearningState()).toBe(true);
    expect(download).toHaveBeenCalledWith(KEY, JSON.stringify(h.stored(), null, 2));
    expect(h.app.exportLearningState('nothing_learning_state.json')).toBe(false);
  });
});
describe('Scenario 24～27：資料調用介面', () => {
  const sample = () => [w('apple', 1, 12, 15), w('banana', 2, 5, 25), w('cherry', 1, 30, 8)];
  const dataAccess = (registry = createDefaultIndexRegistry()) => {
    const da = new LocalWordDataAccess(registry);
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
