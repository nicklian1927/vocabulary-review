/**
 * B+ Tree 索引套件對外出口：完全不認識任何物件型別，
 * comparator / identify / toKey 皆由呼叫端注入
 */
export { BPlusTree } from "./BPlusTree.js";
export { IndexNode } from "./IndexNode.js";
export { LeafNode } from "./LeafNode.js";
export { createCompositeComparator } from "./comparators/createCompositeComparator.js";
