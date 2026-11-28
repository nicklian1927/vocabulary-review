// ============================================================
// 單字索引：把單字依欄位排序，提供範圍查詢
//   avl/          三個 AVL 單字索引與 IndexRegistry
//   b-plus-tree/  WordIndexBPlusSystem：主資料 + 四棵 B+ Tree（說明見 b-plus-tree/README.md）
// ============================================================
export * from './avl/AvlWordIndex.js';
export { WordIndexBPlusSystem } from './b-plus-tree/WordIndexBPlusSystem.js';
export { createCompositeComparator } from './b-plus-tree/createCompositeComparator.js';
