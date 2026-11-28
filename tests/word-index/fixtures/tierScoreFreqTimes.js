/**
 * 策略 tierScoreFreqTimes：先比 tier，再比 score，最後比 freq_times；三個欄位都參與排序
 * 調整規則：任一欄位有變 → 調整；全不變 → 不調整
 */
import { table, seq, edit } from './helpers.js';

const BASE = 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5';

export default {
  strategy: {
    name: 'tierScoreFreqTimes',
    tree: 'tierScoreFreqTimesTree',
    sortFields: ['tier', 'score', 'freq_times'],
    desc: 'tier → score → freq_times',
  },

  // ---------- 初始資料 ----------
  // 葉容量 4 → [a1 a2 a3 a4] [a5 b1 b2 b3] [b4 b5 c1 c2] [c3 c4 c5]
  // 三欄位完全相等：a2/a3、b3/b4（跨葉節點）
  // tier、score 相同但 freq_times 不同：c2(22) < c3(32)（跨葉節點，由 freq_times 決定先後）
  base: table(['word_key', 'tier', 'freq_times', 'score'], [
    ['a1', 1, 50,  5],
    ['a2', 1, 30, 10],
    ['a3', 1, 30, 10],
    ['a4', 1, 20, 20],
    ['a5', 1, 10, 30],
    ['b1', 2, 15,  1],
    ['b2', 2, 25, 10],
    ['b3', 2, 35, 15],
    ['b4', 2, 35, 15],
    ['b5', 2, 55, 40],
    ['c1', 3, 12,  2],
    ['c2', 3, 22,  8],
    ['c3', 3, 32,  8],
    ['c4', 3, 42, 50],
    ['c5', 3, 52, 60],
  ]),
  baseOrder: seq(BASE),

  // ---------- 新增 ----------
  inserts: [
    ['插到最前面（最小 tier、最小 score）',                 { tier: 0, score: 0,  freq_times: 1 }],
    ['插到最後面（最大 tier）',                              { tier: 9, score: 0,  freq_times: 1 }],
    ['插到同 tier 中間',                                     { tier: 2, score: 12, freq_times: 1 }],
    ['同 tier、score，依 freq_times 插到中間（c2 與 c3 之間）', { tier: 3, score: 8,  freq_times: 25 }],
    ['同 tier、score，freq_times 最小（排在該群最前）',      { tier: 2, score: 15, freq_times: 0 }],
    ['與單一既有紀錄完全相等（排在其後）',                   { tier: 1, score: 20, freq_times: 20 }],
    ['與兩筆相等鍵完全相等（排在兩筆之後）',                 { tier: 1, score: 10, freq_times: 30 }],
    ['與跨葉節點的相等鍵完全相等',                           { tier: 2, score: 15, freq_times: 35 }],
    ['freq_times 極端值（同 tier、score 時排最前）',         { tier: 1, score: 10, freq_times: -999 }],
  ],

  // ---------- 編輯：位置情境 ----------
  updates: [
    edit('全不變', 'patch 值與原值相同', 'a4', { tier: 1, score: 20, freq_times: 20 }, false, BASE),
    edit('全不變', '空 patch',           'a4', {}, false, BASE),

    edit('只改 score', '同 tier 內往後移（跨越多筆）',            'a1', { score: 25 },  true, 'a2 a3 a4 a1 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 score', '同 tier 內往前移',                        'a5', { score: 1 },   true, 'a5 a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 score', '數值改變但位置不變',                      'a4', { score: 21 },  true, BASE),
    edit('只改 score', '改到與他筆 score 相同，freq_times 較大排後', 'a1', { score: 10 },  true, 'a2 a3 a1 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 score', '從相等鍵群中移出',                        'a2', { score: 11 },  true, 'a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 score', '跨葉節點相等鍵中的前一筆移出',            'b3', { score: 16 },  true, 'a1 a2 a3 a4 a5 b1 b2 b4 b3 b5 c1 c2 c3 c4 c5'),
    edit('只改 score', '移到同 tier 最後（不越過 tier）',         'b1', { score: 999 }, true, 'a1 a2 a3 a4 a5 b2 b3 b4 b5 b1 c1 c2 c3 c4 c5'),
    edit('只改 score', '整棵樹最後一筆往前',                      'c5', { score: 0 },   true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c5 c1 c2 c3 c4'),

    edit('只改 freq_times', '同 tier、score 內往後（越過 c3）',     'c2', { freq_times: 40 },  true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c3 c2 c4 c5'),
    edit('只改 freq_times', '同 tier、score 內往前（越過 c2）',     'c3', { freq_times: 1 },   true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c3 c2 c4 c5'),
    edit('只改 freq_times', '相等鍵群中的後一筆移到前面',          'a3', { freq_times: 0 },   true, 'a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '跨葉節點相等鍵（後一葉的那筆）移到前面', 'b4', { freq_times: 0 },   true, 'a1 a2 a3 a4 a5 b1 b2 b4 b3 b5 c1 c2 c3 c4 c5'),
    edit('只改 freq_times', '數值改變但位置不變（score 已決定位置）', 'a4', { freq_times: 999 }, true, BASE),

    edit('改 score + freq_times', '同 tier 內往後', 'b1', { freq_times: 1, score: 12 }, true, 'a1 a2 a3 a4 a5 b2 b1 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 score + freq_times', '同 tier 內往前', 'c4', { freq_times: 1, score: 3 },  true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c4 c2 c3 c5'),
    edit('改 score + freq_times', '位置不變',       'c4', { freq_times: 1, score: 55 }, true, BASE),
    edit('改 score + freq_times', '移入同 score 群且 freq_times 最小（位置不變）', 'a1', { score: 10, freq_times: 0 }, true, BASE),

    edit('只改 tier', 'tier 升階',                                  'a5', { tier: 3 }, true, 'a1 a2 a3 a4 b1 b2 b3 b4 b5 c1 c2 c3 a5 c4 c5'),
    edit('只改 tier', 'tier 降階',                                  'c1', { tier: 1 }, true, 'c1 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c2 c3 c4 c5'),
    edit('只改 tier', '改 tier 後與新 tier 的紀錄 score 相同，依 freq_times 排前', 'b2', { tier: 1 }, true, 'a1 b2 a2 a3 a4 a5 b1 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('只改 tier', '改成全新 tier（最小）',                       'b5', { tier: 0 }, true, 'b5 a1 a2 a3 a4 a5 b1 b2 b3 b4 c1 c2 c3 c4 c5'),

    edit('改 tier + freq_times', 'tier 升階', 'a1', { tier: 2, freq_times: 0 }, true, 'a2 a3 a4 a5 b1 a1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
    edit('改 tier + freq_times', 'tier 降階', 'c5', { tier: 2, freq_times: 0 }, true, 'a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c5 c1 c2 c3 c4'),

    edit('改 tier + score', 'tier 升階、score 扣分', 'a5', { tier: 3, score: 1 },  true, 'a1 a2 a3 a4 b1 b2 b3 b4 b5 a5 c1 c2 c3 c4 c5'),
    edit('改 tier + score', 'tier 降階、score 加分', 'c1', { tier: 2, score: 41 }, true, BASE),

    edit('全改', 'tier 升階、score 加分',                'a1', { tier: 3, score: 55, freq_times: 0 },  true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 a1 c5'),
    edit('全改', 'tier 降階、score 扣分，移到第一',      'c5', { tier: 1, score: 0, freq_times: 0 },   true, 'c5 a1 a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4'),
    edit('全改', '移到最後',                             'a1', { tier: 3, score: 999, freq_times: 0 }, true, 'a2 a3 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5 a1'),
    edit('全改', '跨葉節點相等鍵中的一筆搬到另一個相等鍵群之後', 'b4', { tier: 1, score: 10, freq_times: 30 }, true, 'a1 a2 a3 b4 a4 a5 b1 b2 b3 b5 c1 c2 c3 c4 c5'),
  ],

  // ---------- 編輯：27 種組合 ----------
  combos: {
    targets: [['一般紀錄', 'b2'], ['跨葉節點相等鍵', 'b3']],
    deltas: { tier: [+1, -1], score: [+7, -9], freq_times: [+10, -10] },
  },

  // ---------- 編輯：連續編輯 / 改回原值 ----------
  editSequence: {
    key: 'b2',
    steps: [
      [{ freq_times: 26 }, true],
      [{ score: 35 }, true],
      [{ freq_times: 26 }, false], // 與目前值相同
      [{ tier: 1, score: 1 }, true],
      [{ tier: 2, score: 10, freq_times: 25 }, true],
    ],
  },
  revert: {
    key: 'a2', away: { score: 99 }, back: { score: 10 },
    order: seq('a1 a3 a2 a4 a5 b1 b2 b3 b4 b5 c1 c2 c3 c4 c5'),
  },

  // ---------- 刪除 ----------
  deletes: [
    ['刪第一筆', 'a1'], ['刪最後一筆', 'c5'], ['刪中間', 'b2'],
    ['刪相等鍵群中的前一筆', 'a2'], ['刪相等鍵群中的後一筆', 'a3'],
    ['刪跨葉節點相等鍵（前一葉）', 'b3'], ['刪跨葉節點相等鍵（後一葉）', 'b4'],
    ['刪同 tier、score 群中 freq_times 較小的那筆', 'c2'],
  ],
  crossLeaf: { key: 'b3', partner: 'b4' },

  // ---------- 搜尋 ----------
  searches: [
    [{ tier: 2, score: 12, freq_times: 0 },  'b3', false],
    [{ tier: 2, score: 15, freq_times: 35 }, 'b3', false],
    [{ tier: 2, score: 15, freq_times: 36 }, 'b5', false],
    [{ tier: 3, score: 8, freq_times: 23 },  'c3', false],
    [{ tier: 2, score: 41, freq_times: 0 },  'c1', false],
    [{ tier: 0, score: 0, freq_times: 0 },   'a1', false],
    [{ tier: 3, score: 60, freq_times: 53 }, 'a1', true],
  ],
};
