/**
 * word-index 模組對外出口：專案其他程式請從這裡 import
 *   import { WordIndexBPlusSystem } from "./src/word-index/index.js";
 */
export { WordIndexBPlusSystem } from "./WordIndexBPlusSystem.js";
export { WordRecord } from "./models/WordRecord.js";
export { createCompositeComparator, BPlusTree } from "../b-plus-tree/index.js";
