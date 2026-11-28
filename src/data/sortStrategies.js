// ============================================================
// 排序策略：決定索引用哪一種資料結構維護順序。
// 學習策略決定「從哪個 Tier 取字、怎麼計分」，排序策略決定「同一個 Tier 裡的字怎麼排」。
// ============================================================
import { AvlIndexEngine } from './AvlIndexEngine.js';
import { BPlusTreeIndexEngine } from './BPlusTreeIndexEngine.js';
export const DEFAULT_SORT_STRATEGY_ID = 'AVL_TREE';
/** 選字與遞補使用，每個排序策略都必須提供 */
export const REQUIRED_INDEX = 'tier_freq_times';
/** @type {import('../typedefs.js').SortStrategy[]} */
export const DEFAULT_SORT_STRATEGIES = [
  {
    sort_strategy_id: 'AVL_TREE',
    sort_strategy_name: 'AVL 平衡樹',
    description: '同分時依 freq_times、word_key 排序，順序唯一',
    createEngine: () => new AvlIndexEngine(),
  },
  {
    sort_strategy_id: 'B_PLUS_TREE',
    sort_strategy_name: 'B+ Tree',
    description: '只依排序欄位排序，同分時依加入的先後排列',
    createEngine: () => new BPlusTreeIndexEngine(),
  },
];
/** 驗證排序策略清單：不可為空、id 不可重複、必須能建立索引引擎 */
export function validateSortStrategies(list) {
  if (!Array.isArray(list) || list.length === 0) throw new Error('排序策略清單不可為空');
  const ids = new Set();
  for (const s of list) {
    if (!s || typeof s.sort_strategy_id !== 'string' || !s.sort_strategy_id) {
      throw new Error('排序策略缺少 sort_strategy_id');
    }
    if (ids.has(s.sort_strategy_id)) throw new Error(`排序策略 id 重複：${s.sort_strategy_id}`);
    if (typeof s.createEngine !== 'function')
      throw new Error(`排序策略缺少 createEngine：${s.sort_strategy_id}`);
    ids.add(s.sort_strategy_id);
  }
  return [...list];
}
