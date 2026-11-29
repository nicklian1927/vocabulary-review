// 規格書 七、BDD 驗收情境 1～27
import {
  AvlIndexEngine,
  BPlusTreeIndexEngine,
  IndexRegistry,
  LocalWordDataAccess,
  VocabularyReview,
} from '../../src/index.js';
import {
  createHarness,
  ctx,
  SORT_STRATEGY_IDS,
  fixedRandom,
  harnessWithState,
  loadStrategyConfigs,
  makeState,
  w,
  wordsInAllTiers,
} from './helpers.js';
const q = (r) => r;
describe.each(SORT_STRATEGY_IDS)('排序策略 %s', (SORT) => {
  beforeEach(() => {
    ctx.sortStrategyId = SORT;
  });
  afterEach(() => {
    ctx.sortStrategyId = undefined;
  });
  describe('Scenario 1～5：載入與結算', () => {
    test('1 新字首次載入', async () => {
      const h = createHarness();
      h.app.init();
      h.app.addWords(['ideal']);
      const s = h.stored();
      expect(s.words.ideal).toEqual({ word_key: 'ideal', tier: 3, freq_times: -1, score: 45 });
      expect(s.tiers['tier-3']).toEqual({ tier: 3, freq_min: 0, freq_max: 0, words: {} });
      expect(s).not.toHaveProperty('indexes');
      expect(h.indexes()).toEqual({
        freq_times: ['ideal'],
        tier_freq_times: ['ideal'],
        tier_score_freq_times: ['ideal'],
      });
    });
    test('2 已存在的字不重複載入', async () => {
      const h = harnessWithState(makeState([w('ideal', 1, 11, 15)]));
      expect(h.app.addWords(['ideal'])).toEqual([]);
      expect(h.stored().words.ideal).toEqual(w('ideal', 1, 11, 15));
    });
    test('3 答對加分且留在原 Tier', async () => {
      const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
      h.app.settle({ record: h.stored().words.ideal, tier_plan: 3, result: 'CORRECT' });
      const s = h.stored();
      expect(s.words.ideal).toEqual(w('ideal', 3, 1, 52));
      expect(s.tiers['tier-3'].freq_max).toBe(1);
    });
    test('4 NEUTRAL 持平', async () => {
      const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
      h.app.settle({ record: h.stored().words.ideal, tier_plan: 3, result: 'NEUTRAL' });
      expect(h.stored().words.ideal).toEqual(w('ideal', 3, 1, 45));
    });
    test('5 跨 Tier 搬移與頻率重設', async () => {
      const h = harnessWithState(
        makeState([w('ideal', 3, 0, 55), w('other', 4, 2, 70), w('other2', 4, 6, 71)], {
          tiers: { 3: { freq_min: 0, freq_max: 0 }, 4: { freq_min: 2, freq_max: 6 } },
        }),
      );
      h.app.settle({ record: h.stored().words.ideal, tier_plan: 3, result: 'CORRECT' });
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
      const h = harnessWithState(makeState(wordsInAllTiers()));
      const plans = [];
      for (let i = 0; i < 20; i++) {
        const r = q(h.app.nextQuestion());
        plans.push(r.tier_plan);
        h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'NEUTRAL' });
      }
      expect(plans.join(',')).toBe('1,2,3,1,4,2,3,1,5,1,2,3,1,2,3,1,4,2,3,1');
      expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 });
    });
    test('7 配額在作答後才扣', async () => {
      const h = harnessWithState(makeState(wordsInAllTiers()));
      const first = q(h.app.nextQuestion());
      expect(first.tier_plan).toBe(1);
      expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
      const again = q(h.app.nextQuestion());
      expect(again.tier_plan).toBe(1);
      expect(again.record).toEqual(first.record);
    });
    test('8 遞補並扣原計畫配額', async () => {
      const h = harnessWithState(
        makeState([w('ideal', 3, 0, 45)], { cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } } }),
      );
      const r = q(h.app.nextQuestion());
      expect(r.tier_plan).toBe(2);
      expect(r.tier_actual).toBe(3);
      h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'NEUTRAL' });
      expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 6, 2: 4, 3: 5, 4: 2, 5: 1 });
    });
    test('9 題庫為空', async () => {
      const h = createHarness();
      h.app.init();
      expect(h.app.nextQuestion()).toEqual({ kind: 'NO_WORD' });
    });
    test('10 選 freq_times 最低的字與 freq_min 上調', async () => {
      const h = harnessWithState(
        makeState([w('bread', 2, 1, 30), w('apple', 2, 1, 25)], {
          cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } },
        }),
      );
      const r = q(h.app.nextQuestion());
      // 同 Tier、同 freq_times：AVL 依 word_key 取 apple；B+ Tree 依加入順序取先加入的 bread
      expect(r.record.word_key).toBe(SORT === 'AVL_TREE' ? 'apple' : 'bread');
      expect(h.stored().tiers['tier-2'].freq_min).toBe(1);
    });
    test('11 防偏移觸發', async () => {
      const h = harnessWithState(
        makeState([w('apple', 2, 5, 25), w('bread', 2, 2, 26), w('cake', 2, 7, 27)], {
          cycle: { remaining_quotas: { 1: 6, 2: 5, 3: 5, 4: 2, 5: 1 } },
          tiers: { 2: { freq_min: 0, freq_max: 7 } },
        }),
      );
      const r = q(h.app.nextQuestion());
      expect(r.record.word_key).toBe('bread');
      expect(h.stored().tiers['tier-2'].freq_min).toBe(2);
    });
  });
  describe('Scenario 12～13：時間收回', () => {
    test('12 未滿 24 小時不收回', async () => {
      const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]), { now: '2026-11-29T03:14:00+08:00' });
      h.app.nextQuestion();
      const s = h.stored();
      expect(s.words.ideal.score).toBe(45);
      expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-11-28T03:15:00+08:00'));
    });
    test('13 滿 24 小時全體收回', async () => {
      const h = harnessWithState(makeState([w('ideal', 3, 0, 45), w('zebra', 5, 0, 85)]), {
        now: '2026-11-30T05:00:00+08:00',
      });
      h.app.nextQuestion();
      const s = h.stored();
      expect(s.words.ideal).toMatchObject({ score: 37, tier: 2 });
      expect(s.words.zebra).toMatchObject({ score: 73, tier: 4 });
      expect(h.indexes().tier_score_freq_times).toEqual(['ideal', 'zebra']);
      expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-11-30T05:00:00+08:00'));
    });
    test('第一次使用只記錄時間（R-50）', async () => {
      const state = makeState([w('ideal', 3, 0, 45)], { cycle: { last_decay_sweep_at: null } });
      const h = harnessWithState(state, { now: '2026-12-01T10:00:00+08:00' });
      h.app.nextQuestion();
      const s = h.stored();
      expect(s.words.ideal.score).toBe(45);
      expect(Date.parse(s.cycle_state.last_decay_sweep_at)).toBe(Date.parse('2026-12-01T10:00:00+08:00'));
    });
  });
  describe('Scenario 14～16：策略與續接', () => {
    test('14 RANDOM_TIER 不扣配額、沿用計分策略', async () => {
      const h = harnessWithState(
        makeState([w('ideal', 3, 0, 45)], {
          cycle: { active_strategy_id: 'RANDOM_TIER', scoring_strategy_id: 'NEW_WORD_SPRINT' },
        }),
        { options: { random: fixedRandom([3]) } },
      );
      const r = q(h.app.nextQuestion());
      expect(r.tier_plan).toBe(3);
      h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'CORRECT' });
      const s = h.stored();
      expect(s.words.ideal.score).toBe(55);
      expect(s.cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
    });
    test('15 配額策略切換於新輪生效', async () => {
      const h = harnessWithState(makeState(wordsInAllTiers()));
      const answer = () => {
        const r = q(h.app.nextQuestion());
        h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'NEUTRAL' });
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
    test('15b 本輪還沒作答 → 配額策略立即切換；已作答則等本輪結束', async () => {
      const h = harnessWithState(makeState(wordsInAllTiers()));
      h.app.nextQuestion(); // 只出題、未作答，仍算尚未開始
      h.app.requestStrategySwitch('NEW_WORD_SPRINT');
      let s = h.stored();
      expect(h.app.activeStrategyId).toBe('NEW_WORD_SPRINT');
      expect(s.cycle_state.pending_strategy_id).toBeNull();
      expect(s.cycle_state.remaining_quotas).toEqual({ 1: 5, 2: 4, 3: 7, 4: 3, 5: 1 });
      // 尚未開始時可以再切回
      h.app.requestStrategySwitch('FORGETTING_CURVE');
      expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
      // 答一題後就要等本輪結束
      const r = q(h.app.nextQuestion());
      h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'NEUTRAL' });
      h.app.requestStrategySwitch('NEW_WORD_SPRINT');
      s = h.stored();
      expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
      expect(s.cycle_state.pending_strategy_id).toBe('NEW_WORD_SPRINT');
      // 選回目前的策略 → 取消等待中的切換
      h.app.requestStrategySwitch('FORGETTING_CURVE');
      expect(h.stored().cycle_state.pending_strategy_id).toBeNull();
    });
    test('15c 載入的紀錄帶著 pending、但本輪還沒作答 → 出題時立即切換', async () => {
      const h = harnessWithState(
        makeState(wordsInAllTiers(), {
          cycle: {
            active_strategy_id: 'NEW_WORD_SPRINT',
            pending_strategy_id: 'FORGETTING_CURVE',
            remaining_quotas: { 1: 5, 2: 4, 3: 7, 4: 3, 5: 1 },
          },
        }),
      );
      expect(h.app.activeStrategyId).toBe('NEW_WORD_SPRINT');
      h.app.nextQuestion();
      const s = h.stored();
      expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
      expect(s.cycle_state.pending_strategy_id).toBeNull();
      expect(s.cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
    });
    test('16 中途離開後續接（上層取出紀錄、之後再傳回來）', async () => {
      const h = harnessWithState(makeState(wordsInAllTiers()));
      for (let i = 0; i < 4; i++) {
        const r = q(h.app.nextQuestion());
        h.app.settle({ record: r.record, tier_plan: r.tier_plan, result: 'NEUTRAL' });
      }
      const saved = h.app.getLearningState();
      expect(saved.cycle_state.remaining_quotas).toEqual({ 1: 5, 2: 4, 3: 4, 4: 2, 5: 1 });
      const reopened = createHarness();
      reopened.app.loadLearningState(saved);
      expect(q(reopened.app.nextQuestion()).tier_plan).toBe(4);
    });
  });
  describe('Scenario 17：索引排序', () => {
    test('17 索引排序', async () => {
      const h = harnessWithState(
        makeState([w('apple', 1, 12, 15), w('banana', 2, 5, 25), w('cherry', 1, 30, 8)]),
      );
      expect(h.indexes()).toEqual({
        freq_times: ['banana', 'apple', 'cherry'],
        tier_freq_times: ['apple', 'cherry', 'banana'],
        tier_score_freq_times: ['cherry', 'apple', 'banana'],
      });
    });
  });
});
describe('學習紀錄（只在記憶體）與策略清單', () => {
  test('init 重設為空白紀錄', () => {
    const process = vi.fn((s) => s);
    const h = createHarness({ options: { processor: { process } } });
    h.app.init();
    expect(process).toHaveBeenCalledOnce();
    const s = h.stored();
    expect(s.words).toEqual({});
    expect(s).not.toHaveProperty('indexes');
    expect(h.indexes()).toEqual({ freq_times: [], tier_freq_times: [], tier_score_freq_times: [] });
    expect(s.cycle_state).toMatchObject({
      active_strategy_id: 'FORGETTING_CURVE',
      pending_strategy_id: null,
      remaining_quotas: { 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 },
      last_decay_sweep_at: null,
    });
  });
  test('init 丟棄目前的紀錄與策略狀態', () => {
    const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    h.app.requestStrategySwitch('RANDOM_TIER');
    h.app.init();
    expect(h.stored().words).toEqual({});
    expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
    expect(h.app.nextQuestion()).toEqual({ kind: 'NO_WORD' });
  });
  test('尚未 init 或載入紀錄時拋錯', () => {
    const h = createHarness();
    expect(() => h.app.nextQuestion()).toThrow(/尚未初始化/);
  });
  test('出題只回傳紀錄資訊，不含單字內容', () => {
    const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    expect(h.app.nextQuestion()).toEqual({
      kind: 'QUESTION',
      record: { word_key: 'ideal', tier: 3, freq_times: 0, score: 45 },
      tier_plan: 1,
      tier_actual: 3,
    });
  });
  test('結算帶回出題時的 WordRecord；舊資料過期或不存在時拋錯且不更新', () => {
    const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    const q = h.app.nextQuestion();
    expect(Object.isFrozen(q.record)).toBe(true);
    h.app.settle({ record: q.record, tier_plan: q.tier_plan, result: 'CORRECT' });
    const after = h.stored();
    // 同一份舊資料再交一次：紀錄已經改變 → 拋錯
    expect(() => h.app.settle({ record: q.record, tier_plan: q.tier_plan, result: 'CORRECT' })).toThrow(
      /舊資料已過期/,
    );
    // 欄位被改過的副本 → 拋錯
    const forged = { ...h.stored().words.ideal, score: 99 };
    expect(() => h.app.settle({ record: forged, tier_plan: 3, result: 'CORRECT' })).toThrow(/舊資料已過期/);
    expect(() =>
      h.app.settle({ record: { ...forged, word_key: 'nope' }, tier_plan: 3, result: 'CORRECT' }),
    ).toThrow(/單字不存在/);
    expect(() => h.app.settle({ word_key: 'ideal', tier_plan: 3, result: 'CORRECT' })).toThrow(
      /record 不正確/,
    );
    expect(h.stored()).toEqual(after);
  });
  test('出題後跨過 24 小時再出題，前一題的紀錄已過期', () => {
    const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    const first = h.app.nextQuestion();
    h.clock.set('2026-11-29T04:00:00+08:00');
    const second = h.app.nextQuestion(); // 時間扣分改變了 score
    expect(second.record.score).toBe(41);
    expect(() =>
      h.app.settle({ record: first.record, tier_plan: first.tier_plan, result: 'CORRECT' }),
    ).toThrow(/舊資料已過期/);
    h.app.settle({ record: second.record, tier_plan: second.tier_plan, result: 'CORRECT' });
    expect(h.stored().words.ideal.score).toBe(48);
  });
  test('傳入的紀錄與取出的紀錄都是副本', () => {
    const input = makeState([w('ideal', 3, 0, 45)]);
    const before = structuredClone(input);
    const h = harnessWithState(input);
    h.app.settle({ record: h.stored().words.ideal, tier_plan: 3, result: 'CORRECT' });
    expect(input).toEqual(before);
    const out = h.app.getLearningState();
    out.words.ideal.score = 0;
    expect(h.stored().words.ideal.score).toBe(52);
  });
  test('loadLearningState 換成另一份紀錄，舊資料全部丟棄', () => {
    const h = harnessWithState(makeState([w('old', 3, 0, 45)]));
    h.app.requestStrategySwitch('RANDOM_TIER');
    h.app.loadLearningState(makeState([w('fresh', 2, 0, 30)]));
    expect(Object.keys(h.stored().words)).toEqual(['fresh']);
    expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
    expect(h.app.search('tier_freq_times', { tier: 3 })).toEqual([]);
  });
  test('loadLearningState 格式不正確時拋錯並保留原本的資料', () => {
    const h = harnessWithState(makeState([w('ideal', 3, 0, 45)]));
    expect(() => h.app.loadLearningState({ words: {} })).toThrow(/格式不正確/);
    expect(Object.keys(h.stored().words)).toEqual(['ideal']);
  });
  test('紀錄中的策略不存在時改用計分策略並重新開始一輪', () => {
    const h = harnessWithState(
      makeState(wordsInAllTiers(), {
        cycle: { active_strategy_id: 'GONE', remaining_quotas: { 1: 1, 2: 0, 3: 0, 4: 0, 5: 0 } },
      }),
    );
    expect(h.app.activeStrategyId).toBe('FORGETTING_CURVE');
    expect(h.stored().cycle_state.remaining_quotas).toEqual({ 1: 7, 2: 5, 3: 5, 4: 2, 5: 1 });
  });
  test('listStrategies 列出可選的策略（不需要先 init）', () => {
    const h = createHarness();
    expect(h.app.listStrategies()).toEqual([
      { strategy_id: 'FORGETTING_CURVE', strategy_name: '標準遺忘曲線型', scheduler: 'QUOTA_ROUND_ROBIN' },
      {
        strategy_id: 'NEW_WORD_SPRINT',
        strategy_name: '新字衝刺／擴充詞彙型',
        scheduler: 'QUOTA_ROUND_ROBIN',
      },
      { strategy_id: 'RANDOM_TIER', strategy_name: '隨機階層型', scheduler: 'RANDOM_TIER' },
    ]);
  });
  test('建立時驗證策略設定', () => {
    const [fc, sprint] = loadStrategyConfigs();
    expect(() => new VocabularyReview({})).toThrow(/options.strategies/);
    expect(() => new VocabularyReview({ strategies: [sprint] })).toThrow(/FORGETTING_CURVE/);
    expect(() => new VocabularyReview({ strategies: [fc, fc] })).toThrow(/重複/);
    expect(() => new VocabularyReview({ strategies: [{ ...fc, cycle: { ...fc.cycle, size: 99 } }] })).toThrow(
      /不一致/,
    );
  });
});
describe('排序策略', () => {
  const tiedState = () => makeState([w('bread', 2, 1, 30), w('apple', 2, 1, 25), w('cake', 2, 3, 20)]);
  const B_PLUS = { options: { sortStrategyId: 'B_PLUS_TREE' } };
  test('listSortStrategies 列出可選的排序策略（不需要先 init）', () => {
    const h = createHarness();
    expect(h.app.listSortStrategies()).toEqual([
      { sort_strategy_id: 'AVL_TREE', sort_strategy_name: 'AVL 平衡樹', description: expect.any(String) },
      { sort_strategy_id: 'B_PLUS_TREE', sort_strategy_name: 'B+ Tree', description: expect.any(String) },
    ]);
    expect(h.app.activeSortStrategyId).toBe('AVL_TREE');
  });
  test('建立時選擇排序策略，資料依排序策略排列', () => {
    const avl = harnessWithState(tiedState());
    const bplus = harnessWithState(tiedState(), B_PLUS);
    expect(bplus.app.activeSortStrategyId).toBe('B_PLUS_TREE');
    expect(avl.app.search('tier_freq_times', { tier: 2 })).toEqual(['apple', 'bread', 'cake']);
    expect(bplus.app.search('tier_freq_times', { tier: 2 })).toEqual(['bread', 'apple', 'cake']);
  });
  test('建立時排序策略不存在 → 拋錯', () => {
    expect(() => createHarness({ options: { sortStrategyId: 'NOPE' } })).toThrow(/找不到排序策略/);
  });
  test('switchSortStrategy 立即生效，保留學習紀錄與策略狀態', () => {
    const h = harnessWithState(tiedState());
    h.app.requestStrategySwitch('NEW_WORD_SPRINT');
    const before = h.stored();
    h.app.switchSortStrategy('B_PLUS_TREE');
    const after = h.stored();
    expect(h.app.activeSortStrategyId).toBe('B_PLUS_TREE');
    expect(after.words).toEqual(before.words);
    expect(after.cycle_state).toEqual(before.cycle_state);
    // 換到 B+ Tree 時沿用目前順序：同分的 apple、bread 維持 AVL 排出的順序
    expect(h.app.search('tier_freq_times', { tier: 2 })).toEqual(['apple', 'bread', 'cake']);
  });
  test('從 B+ Tree 換回 AVL 時依 AVL 規則重新排序', () => {
    const h = harnessWithState(tiedState(), B_PLUS);
    h.app.switchSortStrategy('AVL_TREE');
    expect(h.app.search('tier_freq_times', { tier: 2 })).toEqual(['apple', 'bread', 'cake']);
  });
  test('switchSortStrategy 不存在的 id → 拋錯並保持原狀', () => {
    const h = harnessWithState(tiedState());
    expect(() => h.app.switchSortStrategy('NOPE')).toThrow(/找不到排序策略/);
    expect(h.app.activeSortStrategyId).toBe('AVL_TREE');
  });
  test('init 前也能切換排序策略，init 不會重設排序策略', () => {
    const h = createHarness();
    h.app.switchSortStrategy('B_PLUS_TREE');
    h.app.init();
    expect(h.app.activeSortStrategyId).toBe('B_PLUS_TREE');
    h.app.addWords(['bread', 'apple']);
    expect(h.app.search('tier_freq_times', { tier: 3 })).toEqual(['bread', 'apple']);
  });
  test('B+ Tree 產生的紀錄可以用 AVL 載入，反之亦然', () => {
    const bplus = harnessWithState(tiedState(), B_PLUS);
    const saved = bplus.stored();
    expect(saved).not.toHaveProperty('indexes');
    expect(bplus.indexes().tier_freq_times).toEqual(['bread', 'apple', 'cake']);
    const avl = harnessWithState(saved);
    expect(avl.indexes().tier_freq_times).toEqual(['apple', 'bread', 'cake']);
    const back = harnessWithState(avl.stored(), B_PLUS);
    expect(back.stored()).not.toHaveProperty('indexes');
  });
  test('自訂排序策略；缺少 tier_freq_times 時無法載入紀錄', () => {
    const broken = {
      sort_strategy_id: 'ONLY_FREQ',
      createEngine: () => new AvlIndexEngine(new IndexRegistry()),
    };
    const h = createHarness({ options: { sortStrategies: [broken] } });
    expect(h.app.activeSortStrategyId).toBe('ONLY_FREQ');
    expect(() => h.app.init()).toThrow(/tier_freq_times 為必要索引/);
    expect(() => createHarness({ options: { sortStrategies: [] } })).toThrow(/不可為空/);
    expect(() => createHarness({ options: { sortStrategies: [broken, broken] } })).toThrow(/重複/);
  });
  test('兩種排序策略查詢到的字相同，只有同分的順序可能不同', () => {
    let seed = 7;
    const rand = (n) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    const avl = new LocalWordDataAccess(new AvlIndexEngine());
    const bplus = new LocalWordDataAccess(new BPlusTreeIndexEngine());
    avl.load({}, {});
    bplus.load({}, {});
    for (let i = 0; i < 400; i++) {
      const key = `k${rand(60)}`;
      const old = avl.get(key);
      const next = { word_key: key, tier: 1 + rand(5), freq_times: rand(8), score: rand(100) };
      if (old) {
        avl.updateWord(old, next);
        bplus.updateWord(bplus.get(key), next);
      } else {
        avl.addWord(next);
        bplus.addWord(next);
      }
    }
    const queries = [
      ['freq_times', {}],
      ['freq_times', { minFreq: 2, maxFreq: 5 }],
      ...[1, 2, 3, 4, 5].flatMap((tier) => [
        ['tier_freq_times', { tier }],
        ['tier_freq_times', { tier, minFreq: 1, maxFreq: 4 }],
        ['tier_score_freq_times', { tier, minScore: 20, maxScore: 70 }],
      ]),
    ];
    const keyOf = {
      freq_times: ['freq_times'],
      tier_freq_times: ['tier', 'freq_times'],
      tier_score_freq_times: ['tier', 'score', 'freq_times'],
    };
    const lte = (p, c) => {
      for (let i = 0; i < p.length; i++) if (p[i] !== c[i]) return p[i] < c[i];
      return true;
    };
    for (const [index, query] of queries) {
      const a = avl.search(index, query);
      const b = bplus.search(index, query);
      expect([...b].sort()).toEqual([...a].sort());
      const vals = b.map((k) => keyOf[index].map((f) => bplus.get(k)[f]));
      for (let i = 1; i < vals.length; i++) {
        expect(lte(vals[i - 1], vals[i])).toBe(true);
      }
    }
    expect(bplus.search('tier_freq_times', { tier: 1, limit: 1 })).toHaveLength(1);
    expect(bplus.search('tier_freq_times', { tier: 9 })).toEqual([]);
  });
});

describe('學習紀錄不含索引', () => {
  test('載入帶有 indexes 的舊紀錄：忽略並依 words 重新排序，取出時也沒有 indexes', () => {
    const old = { ...makeState([w('apple', 1, 12, 15), w('banana', 2, 5, 25)]) };
    old.indexes = { freq_times: ['apple', 'banana'], tier_freq_times: ['banana', 'apple'] };
    const h = harnessWithState(old);
    expect(h.stored()).not.toHaveProperty('indexes');
    expect(h.indexes().freq_times).toEqual(['banana', 'apple']);
  });
});
