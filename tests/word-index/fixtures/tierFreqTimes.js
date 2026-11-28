/**
 * 策略 tierFreqTimes：先比 tier，再比 freq_times；score 不參與排序
 * 調整規則：tier 或 freq_times 有變 → 調整；只改 score 或全不變 → 不調整
 */
import { table, seq, edit } from './helpers.js';

const BASE = 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5';

export default {
  strategy: {
    name: 'tierFreqTimes',
    tree: 'tierFreqTimesTree',
    sortFields: ['tier', 'freq_times'],
    desc: 'tier → freq_times；score 不參與排序',
  },

  // ---------- 初始資料 ----------
  // 葉容量 4 → [a1 a2 a3 a4] [a5 b1 b2 b3] [b4 b5 c1 c2] [c3 c4 c5]
  // 相等鍵：a2/a3、b3/b4（跨葉節點）、c2/c3（跨葉節點）
  base: table(['word_key', 'tier', 'freq_times', 'score'], [
    ['a1', 1,  5, 50],
    ['a2', 1, 10, 40],
    ['a3', 1, 10, 30],
    ['a4', 1, 20, 20],
    ['a5', 1, 30, 10],
    ['b1', 2,  1, 15],
    ['b2', 2, 10, 25],
    ['b3', 2, 15, 35],
    ['b4', 2, 15, 45],
    ['b5', 2, 40, 55],
    ['c1', 3,  2, 12],
    ['c2', 3,  8, 22],
    ['c3', 3,  8, 32],
    ['c4', 3, 50, 42],
    ['c5', 3, 60, 52],
  ]),
  baseOrder: seq(BASE),

  // ---------- 新增（結果由參考模型驗收） ----------
  inserts: [
    ['插到最前面（最小 tier、最小 freq）',     { tier: 0, freq_times: 0,  score: 1 }],
    ['插到最後面（最大 tier）',                 { tier: 9, freq_times: 0,  score: 1 }],
    ['插到同 tier 中間',                        { tier: 2, freq_times: 12, score: 1 }],
    ['插到同 tier 最前',                        { tier: 2, freq_times: 0,  score: 1 }],
    ['插到同 tier 最後（tier 交界）',            { tier: 2, freq_times: 99, score: 1 }],
    ['與單一既有紀錄相等（排在其後）',           { tier: 1, freq_times: 20, score: 1 }],
    ['與兩筆相等鍵相等（排在兩筆之後）',         { tier: 1, freq_times: 10, score: 1 }],
    ['與跨葉節點的相等鍵相等',                   { tier: 2, freq_times: 15, score: 1 }],
    ['score 極端值（不影響排序）',              { tier: 1, freq_times: 6,  score: -999 }],
  ],

  // ---------- 編輯：位置情境（輸入 patch → 是否調整 → 預期順序） ----------
  updates: [
    edit('全不變', 'patch 值與原值相同', 'a4', { tier: 1, freq_times: 20, score: 20 }, false, BASE),
    edit('全不變', '空 patch',           'a4', {}, false, BASE),

    edit('只改 freq_times', '同 tier 內往後移（跨越多筆）',     'a1', { freq_times: 25 },  true, 'a2 a3 a4 a1 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '同 tier 內往前移',                 'a5', { freq_times: 1 },   true, 'a5 a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '數值改變但位置不變',               'a4', { freq_times: 21 },  true, BASE),
    edit('只改 freq_times', '改到與他筆相等（排到相等鍵之後）', 'a1', { freq_times: 10 },  true, 'a2 a3 a1 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '從相等鍵群中移出',                 'a2', { freq_times: 11 },  true, 'a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '跨葉節點相等鍵中的前一筆移出',     'b3', { freq_times: 16 },  true, 'a1 a2 a3 a4 a5 b1 b2 b4 b3 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '移到同 tier 最後（不越過 tier）',  'b1', { freq_times: 999 }, true, 'a1 a2 a3 a4 a5 b2 b3 b4 b5 b1 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '整棵樹第一筆移到其 tier 最後',     'a1', { freq_times: 999 }, true, 'a2 a3 a4 a5 a1 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '整棵樹最後一筆往前',               'c5', { freq_times: 0 },   true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c5 c1 c2 c3 c4'),

    edit('只改 score（不參與排序）', '一般紀錄',                       'a4', { score: 999 }, false, BASE),
    edit('只改 score（不參與排序）', '相等鍵群中的一筆',               'a3', { score: 0 },   false, BASE),
    edit('只改 score（不參與排序）', '跨葉節點相等鍵（前一葉的那筆）', 'b3', { score: 0 },   false, BASE),
    edit('只改 score（不參與排序）', '跨葉節點相等鍵（後一葉的那筆）', 'b4', { score: 0 },   false, BASE),

    edit('改 freq_times + score', '同 tier 內往後', 'b1', { score: 1, freq_times: 12 }, true, 'a1 a2 a3 a4 a5 b2 b1 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 freq_times + score', '同 tier 內往前', 'c4', { score: 1, freq_times: 3 },  true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c4 c2 c3 c5'),
    edit('改 freq_times + score', '位置不變',       'c4', { score: 1, freq_times: 55 }, true, BASE),

    edit('只改 tier', 'tier 升階',                     'a5', { tier: 3 }, true, 'a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 a5 c4 c5'),
    edit('只改 tier', 'tier 降階',                     'c1', { tier: 1 }, true, 'c1 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c2 c3 c4 c5'),
    edit('只改 tier', '改 tier 後與新 tier 的紀錄相等', 'b2', { tier: 1 }, true, 'a1 a2 a3 b2 a4 a5 b1 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 tier', '改成全新 tier（最小）',          'b5', { tier: 0 }, true, 'b5 a1 a2 a3 a4 a5 b1 b2 b3 b4 c1 c2 c3 c4 c5'),

    edit('改 tier + score', 'tier 升階', 'a1', { tier: 2, score: 0 }, true, 'a2 a3 a4 a5 b1 a1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 tier + score', 'tier 降階', 'c5', { tier: 2, score: 0 }, true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c5 c1 c2 c3 c4'),

    edit('改 tier + freq_times', 'tier 升階、freq_times 減少', 'a5', { tier: 3, freq_times: 1 },  true, 'a1 a2 a3 a4 b1 b2 b3 b4 b5 a5 c1 c2 c3 c4 c5'),
    edit('改 tier + freq_times', 'tier 降階、freq_times 增加', 'c1', { tier: 2, freq_times: 41 }, true, BASE),

    edit('全改', 'tier 升階、freq_times 增加',          'a1', { tier: 3, freq_times: 55, score: 0 },  true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 a1 c5'),
    edit('全改', 'tier 降階、freq_times 減少，移到第一', 'c5', { tier: 1, freq_times: 0, score: 0 },   true, 'c5 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4'),
    edit('全改', '移到最後',                            'a1', { tier: 3, freq_times: 999, score: 0 }, true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5 a1'),
    edit('全改', '跨葉節點相等鍵中的一筆搬走',          'c3', { tier: 1, freq_times: 10, score: 0 },  true, 'a1 a2 a3 c3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c4 c5'),
  ],

  // ---------- 編輯：27 種組合（每個欄位 不變 / 增 / 減，是否調整由 sortFields 推導） ----------
  combos: {
    targets: [['一般紀錄', 'b2'], ['跨葉節點相等鍵', 'b3']],
    deltas: { tier: [+1, -1], score: [+10, -10], freq_times: [+7, -9] }, // [增, 減]，freq +7 會越過相鄰紀錄
  },

  // ---------- 編輯：連續編輯 / 改回原值 ----------
  editSequence: {
    key: 'b2',
    steps: [
      [{ score: 1 }, false],
      [{ freq_times: 35 }, true],
      [{ score: 2 }, false],
      [{ tier: 1, freq_times: 1 }, true],
      [{ tier: 2, freq_times: 10 }, true],
    ],
  },
  revert: {
    key: 'a2', away: { freq_times: 99 }, back: { freq_times: 10 },
    order: seq('a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'), // 回到原值後排到相等鍵 a3 之後
  },

  // ---------- 刪除 ----------
  deletes: [
    ['刪第一筆', 'a1'], ['刪最後一筆', 'c5'], ['刪中間', 'b2'],
    ['刪相等鍵群中的前一筆', 'a2'], ['刪相等鍵群中的後一筆', 'a3'],
    ['刪跨葉節點相等鍵（前一葉）', 'b3'], ['刪跨葉節點相等鍵（後一葉）', 'b4'],
  ],
  crossLeaf: { key: 'b3', partner: 'b4' }, // 刪除定位安全性測試用的跨葉節點相等鍵

  // ---------- 搜尋（第一筆 >= 目標，超過最大值環繞） ----------
  searches: [
    [{ tier: 2, freq_times: 12 }, 'b3', false],
    [{ tier: 2, freq_times: 15 }, 'b3', false], // 相等鍵取最前面那筆
    [{ tier: 2, freq_times: 41 }, 'c1', false], // 超過 tier 2 最大值，跳到 tier 3
    [{ tier: 0, freq_times: 0 },  'a1', false],
    [{ tier: 3, freq_times: 61 }, 'a1', true],  // 超過整棵樹最大值 → 環繞
  ],
};
