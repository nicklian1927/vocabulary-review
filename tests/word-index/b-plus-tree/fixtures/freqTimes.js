/**
 * 策略 freqTimes：只比 freq_times；tier、score 都不參與排序
 * 調整規則：freq_times 有變 → 調整；只改 tier、score 或全不變 → 不調整
 * （與 tier 系列策略最大的差別：改 tier 不會移動位置）
 */
import { table, seq, edit } from './helpers.js';

const BASE = 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5';

export default {
  strategy: {
    name: 'freqTimes',
    tree: 'freqTimesTree',
    sortFields: ['freq_times'],
    desc: 'freq_times；tier、score 不參與排序',
  },

  // ---------- 初始資料 ----------
  // freq_times 由小到大即為 a1 ~ c5；葉容量 4 → [a1 a2 a3 a4] [a5 b1 b2 b3] [b4 b5 c1 c2] [c3 c4 c5]
  // 相等鍵：a2/a3（10）、b3/b4（45，跨葉節點）、c2/c3（58，跨葉節點）
  base: table(['word_key', 'tier', 'freq_times', 'score'], [
    ['a1', 1,  5, 50],
    ['a2', 1, 10, 40],
    ['a3', 1, 10, 30],
    ['a4', 1, 20, 20],
    ['a5', 1, 30, 10],
    ['b1', 2, 31, 15],
    ['b2', 2, 40, 25],
    ['b3', 2, 45, 35],
    ['b4', 2, 45, 45],
    ['b5', 2, 50, 55],
    ['c1', 3, 52, 12],
    ['c2', 3, 58, 22],
    ['c3', 3, 58, 32],
    ['c4', 3, 70, 42],
    ['c5', 3, 80, 52],
  ]),
  baseOrder: seq(BASE),

  // ---------- 新增 ----------
  inserts: [
    ['插到最前面',                       { freq_times: 0,   tier: 1, score: 1 }],
    ['插到最後面',                       { freq_times: 999, tier: 1, score: 1 }],
    ['插到中間',                         { freq_times: 42,  tier: 1, score: 1 }],
    ['與單一既有紀錄相等（排在其後）',    { freq_times: 20,  tier: 1, score: 1 }],
    ['與兩筆相等鍵相等（排在兩筆之後）',  { freq_times: 10,  tier: 1, score: 1 }],
    ['與跨葉節點的相等鍵相等',            { freq_times: 45,  tier: 1, score: 1 }],
    ['tier / score 極端值（不影響排序）', { freq_times: 6,   tier: -5, score: -999 }],
  ],

  // ---------- 編輯：位置情境 ----------
  updates: [
    edit('全不變', 'patch 值與原值相同', 'a4', { tier: 1, freq_times: 20, score: 20 }, false, BASE),
    edit('全不變', '空 patch',           'a4', {}, false, BASE),

    edit('只改 freq_times', '往後移（跨越多筆）',               'a1', { freq_times: 25 },  true, 'a2 a3 a4 a1 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '往前移到第一',                     'a5', { freq_times: 1 },   true, 'a5 a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '數值改變但位置不變',               'a4', { freq_times: 21 },  true, BASE),
    edit('只改 freq_times', '改到與他筆相等（排到相等鍵之後）', 'a1', { freq_times: 10 },  true, 'a2 a3 a1 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '從相等鍵群中移出',                 'a2', { freq_times: 11 },  true, 'a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '跨葉節點相等鍵中的前一筆移出',     'b3', { freq_times: 46 },  true, 'a1 a2 a3 a4 a5 b1 b2 b4 b3 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '越過不同 tier 的紀錄（tier 不影響）', 'b1', { freq_times: 55 }, true, 'a1 a2 a3 a4 a5 b2 b3 b4 b5 c1 b1 c2 c3 c4 c5'),
    edit('只改 freq_times', '整棵樹第一筆移到最後',             'a1', { freq_times: 999 }, true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5 a1'),
    edit('只改 freq_times', '整棵樹最後一筆移到第一',           'c5', { freq_times: 0 },   true, 'c5 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4'),

    edit('只改 score（不參與排序）', '一般紀錄',                       'a4', { score: 999 }, false, BASE),
    edit('只改 score（不參與排序）', '相等鍵群中的一筆',               'a3', { score: 0 },   false, BASE),
    edit('只改 score（不參與排序）', '跨葉節點相等鍵（前一葉的那筆）', 'b3', { score: 0 },   false, BASE),
    edit('只改 score（不參與排序）', '跨葉節點相等鍵（後一葉的那筆）', 'b4', { score: 0 },   false, BASE),

    edit('只改 tier（不參與排序）', 'tier 升階',                       'a5', { tier: 3 }, false, BASE),
    edit('只改 tier（不參與排序）', 'tier 降階',                       'c1', { tier: 1 }, false, BASE),
    edit('只改 tier（不參與排序）', '跨葉節點相等鍵（前一葉的那筆）', 'b3', { tier: 9 }, false, BASE),

    edit('改 tier + score（皆不參與排序）', 'tier 升階、score 扣分', 'a1', { tier: 2, score: 0 }, false, BASE),

    edit('改 freq_times + score', '往後',     'b1', { score: 1, freq_times: 41 }, true, 'a1 a2 a3 a4 a5 b2 b1 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 freq_times + score', '往前',     'c4', { score: 1, freq_times: 53 }, true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c4 c2 c3 c5'),
    edit('改 freq_times + score', '位置不變', 'c4', { score: 1, freq_times: 75 }, true, BASE),

    edit('改 tier + freq_times', 'tier 升階、freq_times 減少', 'a5', { tier: 3, freq_times: 1 },  true, 'a5 a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 tier + freq_times', 'tier 降階、freq_times 減少', 'c1', { tier: 2, freq_times: 46 }, true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 c1 b5 c2 c3 c4 c5'),

    edit('全改', 'tier 升階、freq_times 增加',          'a1', { tier: 3, freq_times: 75, score: 0 },  true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 a1 c5'),
    edit('全改', 'tier 降階、freq_times 減少，移到第一', 'c5', { tier: 1, freq_times: 0, score: 0 },   true, 'c5 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4'),
    edit('全改', '移到最後',                            'a1', { tier: 3, freq_times: 999, score: 0 }, true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5 a1'),
    edit('全改', '跨葉節點相等鍵中的一筆搬走',          'c3', { tier: 1, freq_times: 10, score: 0 },  true, 'a1 a2 a3 c3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c4 c5'),
  ],

  // ---------- 編輯：27 種組合 ----------
  combos: {
    targets: [['一般紀錄', 'b2'], ['跨葉節點相等鍵', 'b3']],
    deltas: { tier: [+1, -1], score: [+10, -10], freq_times: [+7, -9] }, // freq +7 會越過相鄰紀錄
  },

  // ---------- 編輯：連續編輯 / 改回原值 ----------
  editSequence: {
    key: 'b2',
    steps: [
      [{ score: 1 }, false],
      [{ freq_times: 35 }, true],
      [{ tier: 9 }, false],
      [{ tier: 1, freq_times: 1 }, true],
      [{ tier: 2, freq_times: 40 }, true],
    ],
  },
  revert: {
    key: 'a2', away: { freq_times: 99 }, back: { freq_times: 10 },
    order: seq('a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
  },

  // ---------- 刪除 ----------
  deletes: [
    ['刪第一筆', 'a1'], ['刪最後一筆', 'c5'], ['刪中間', 'b2'],
    ['刪相等鍵群中的前一筆', 'a2'], ['刪相等鍵群中的後一筆', 'a3'],
    ['刪跨葉節點相等鍵（前一葉）', 'b3'], ['刪跨葉節點相等鍵（後一葉）', 'b4'],
  ],
  crossLeaf: { key: 'b3', partner: 'b4' },

  // ---------- 搜尋（query 可為物件或數字） ----------
  searches: [
    [{ freq_times: 41 }, 'b3', false],
    [{ freq_times: 45 }, 'b3', false], // 相等鍵取最前面那筆
    [41,                 'b3', false], // 數字查詢（等同 { freq_times: 41 }）
    [{ freq_times: 0 },  'a1', false],
    [{ freq_times: 81 }, 'a1', true],  // 超過最大值 → 環繞
  ],
};
