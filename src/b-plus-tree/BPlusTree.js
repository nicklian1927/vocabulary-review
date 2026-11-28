import { IndexNode } from "./IndexNode.js";
import { LeafNode } from "./LeafNode.js";

/**
 * B+ Tree 平衡樹（樹高固定 = 2：IndexNode(isRoot=true) -> IndexNode(isRoot=false) -> LeafNode）：
 * - 單一 IndexNode（以 isRoot 區分層級）同時管理 k 個分隔鍵（keys）與 k + 1 個子節點指標（children）
 * - maxChildren = 5、maxKeys = 4
 * - 支援依排序差異按需更新、先插新位置再用舊資料指標定位刪除、依資料指標位置刪除
 * - 支援目標參數最小紀錄搜尋（找不到更大的則環繞回第一筆最小紀錄，不干涉任何特定欄位）
 * - 支援 toKeyArray()（由左第一個葉節點至右，依注入的 toKey 轉換）與 fromKeyArray()（依本樹排序策略自動建構）
 * - 不認識任何物件型別：排序（comparator）、身份判斷（identify）、鍵值轉換（toKey）皆由呼叫端注入
 */
export class BPlusTree {
  constructor({
    name = "BPlusTree",
    comparator,
    identify = (a, b) => a === b,
    toKey = (record) => record,
    maxChildren = 5,
    maxKeys = 4,
    defaultLeafCapacity = 4,
  } = {}) {
    if (typeof comparator !== "function") {
      throw new Error("BPlusTree requires an injected comparator function");
    }

    this.name = name;
    this.comparator = comparator;
    this.identify = identify;
    this.toKey = toKey;
    this.maxChildren = maxChildren;
    this.maxKeys = maxKeys;
    this.defaultLeafCapacity = defaultLeafCapacity;

    this.root = null;
    this.firstLeaf = null;
    this.lastLeaf = null;
  }

  /**
   * 固定樹高（Root -> Internal -> Leaf 為 2）
   */
  getHeight() {
    if (!this.root || !this.firstLeaf) return 0;
    return 2;
  }

  /**
   * 樹轉陣列：由左第一個葉節點至右，依注入的 toKey 轉換每筆紀錄
   */
  toKeyArray() {
    const result = [];
    let leaf = this.firstLeaf;

    while (leaf) {
      for (const rec of leaf.records) {
        result.push(this.toKey(rec));
      }
      leaf = leaf.next;
    }

    return result;
  }

  /**
   * 陣列轉 B+ Tree：依本樹的 comparator 策略重新建構
   */
  fromKeyArray(keys, recordsMap = {}) {
    this.root = null;
    this.firstLeaf = null;
    this.lastLeaf = null;

    if (!Array.isArray(keys) || keys.length === 0) {
      return this;
    }

    const records = [];
    for (const key of keys) {
      const rec = recordsMap[key];
      if (rec) {
        records.push(rec);
      }
    }

    if (records.length === 0) {
      return this;
    }

    records.sort((a, b) => this.comparator(a, b));

    const maxLeavesAtHeight2 = this.maxChildren * this.maxChildren;
    const leafCapacity = Math.max(
      this.defaultLeafCapacity,
      Math.ceil(records.length / maxLeavesAtHeight2)
    );

    // 1. 建立葉節點層與雙向 linklist
    const leaves = [];
    for (let i = 0; i < records.length; i += leafCapacity) {
      leaves.push(new LeafNode(records.slice(i, i + leafCapacity)));
    }
    // 先以陣列順序串起 next，_relinkLeafChain 才能沿 next 走完整條鏈並補上 prev
    for (let i = 0; i < leaves.length - 1; i++) {
      leaves[i].next = leaves[i + 1];
    }
    this.firstLeaf = leaves[0];
    this.lastLeaf = leaves[leaves.length - 1];
    this._relinkLeafChain();

    // 2. 重建內部節點（isRoot = false）與根節點（isRoot = true），同步 k 個分隔鍵與 k + 1 個子節點指標
    this._rebuildIndexLayers();
    return this;
  }

  /**
   * 新增單筆資料：定位目標 LeafNode 插入中間排序位置，超過容量則切割並維護 linklist 與分隔鍵
   */
  insertRecord(record) {
    if (!this.firstLeaf) {
      const leaf = new LeafNode([record]);
      this.firstLeaf = leaf;
      this.lastLeaf = leaf;
      this._rebuildIndexLayers();
      return record;
    }

    const targetLeaf = this._locateLeaf(record);
    let insertIdx = targetLeaf.records.findIndex((rec) => this.comparator(record, rec) < 0);
    if (insertIdx === -1) insertIdx = targetLeaf.records.length;

    targetLeaf.records.splice(insertIdx, 0, record);

    const maxLeafCapacity = this._getEffectiveLeafCapacity();
    if (targetLeaf.records.length > maxLeafCapacity) {
      this._splitLeaf(targetLeaf);
    }

    this._rebuildIndexLayers();
    return record;
  }

  /**
   * 編輯更新（不依賴鍵值搜尋，以紀錄本身定位）：
   * 1. 先將 newRecord 插入到新位置
   * 2. 使用 oldRecord 的值從相等鍵群最左側葉節點開始定位舊位置後刪除
   * 3. 維護上下葉節點雙向 linklist 與同節點 k 個分隔鍵 + (k + 1) 個子節點指標
   */
  updateByRecord(oldRecord, newRecord) {
    if (!oldRecord || !newRecord) return null;

    // 1. 先插入新位置
    this.insertRecord(newRecord);

    // 2. 定位舊紀錄並刪除（排除剛插入的 newRecord）
    this._removeFound(this._findRecord(oldRecord, newRecord));

    return newRecord;
  }

  /**
   * 原地替換（排序鍵未改變時使用）：位置不變，只把舊物件指標換成新物件
   */
  replaceRecord(oldRecord, newRecord) {
    const found = this._findRecord(oldRecord);
    if (!found) return false;
    found.leaf.records[found.idx] = newRecord;
    return true;
  }

  /**
   * 刪除（不依賴鍵值搜尋，以紀錄本身定位）：
   * 根據 targetRecord 的值從相等鍵群最左側葉節點開始定位並刪除，維護上下 linklist 與分隔鍵
   */
  deleteByRecord(targetRecord) {
    if (!targetRecord || !this.firstLeaf) return false;
    return this._removeFound(this._findRecord(targetRecord));
  }

  /**
   * 搜尋：不干涉任何特定欄位
   * - 透過 Root IndexNode -> Internal IndexNode -> LeafNode 的分隔鍵與子節點指標定位相等鍵群最左側葉節點
   * - 找到第一筆 >= target 的最小紀錄；若全部小於 target 則環繞回最左側第一筆最小紀錄
   */
  search(query) {
    if (!this.firstLeaf) {
      return {
        match: null,
        leaf: null,
        records: [],
        wrapped: false,
      };
    }

    const target = query || {};
    let leaf = this._locateLeaf(target, true);

    while (leaf) {
      for (const rec of leaf.records) {
        if (this.comparator(rec, target) >= 0) {
          return {
            match: rec,
            leaf,
            records: leaf.records,
            wrapped: false,
          };
        }
      }
      leaf = leaf.next;
    }

    return {
      match: this.firstLeaf.firstRecord,
      leaf: this.firstLeaf,
      records: this.firstLeaf.records,
      wrapped: true,
    };
  }

  /**
   * 利用同節點內的 k 個分隔鍵（keys）與 k + 1 個子節點指標（children）向下定位 LeafNode
   * - leftmost = false：新增用，走到相等鍵群最右側葉節點
   * - leftmost = true ：查找用，走到相等鍵群最左側可能所在的葉節點
   */
  _locateLeaf(targetRecord, leftmost = false) {
    if (!this.root || !this.firstLeaf) return this.firstLeaf;

    // Level 0：Root IndexNode (isRoot = true)
    const internalIdx = this.root.chooseChildIndex(targetRecord, this.comparator, leftmost);
    const internalNode = this.root.children[internalIdx];
    if (!internalNode) return this.firstLeaf;

    // Level 1：Internal IndexNode (isRoot = false)
    const leafIdx = internalNode.chooseChildIndex(targetRecord, this.comparator, leftmost);
    return internalNode.children[leafIdx] || this.firstLeaf;
  }

  /**
   * 定位某筆紀錄所在的葉節點與索引：
   * 從相等鍵群最左側葉節點開始，沿 next 往右掃描相等鍵，直到用注入的 identify 找到同一筆
   * 或遇到比目標大的紀錄為止。exclude：要略過的紀錄（更新時排除剛插入的新物件）
   */
  _findRecord(targetRecord, exclude = null) {
    if (!targetRecord || !this.firstLeaf) return null;

    let leaf = this._locateLeaf(targetRecord, true);
    while (leaf) {
      for (let idx = 0; idx < leaf.records.length; idx++) {
        const rec = leaf.records[idx];
        const c = this.comparator(rec, targetRecord);
        if (c > 0) return null;
        if (c === 0 && rec !== exclude && this.identify(rec, targetRecord)) {
          return { leaf, idx };
        }
      }
      leaf = leaf.next;
    }
    return null;
  }

  _removeFound(found) {
    if (!found) return false;
    const { leaf, idx } = found;
    leaf.records.splice(idx, 1);
    if (leaf.records.length === 0) {
      this._detachLeaf(leaf);
    }
    this._rebuildIndexLayers();
    return true;
  }

  _splitLeaf(leaf) {
    const mid = Math.ceil(leaf.records.length / 2);
    const rightLeaf = new LeafNode(leaf.records.splice(mid));

    const originalNext = leaf.next;
    rightLeaf.prev = leaf;
    rightLeaf.next = originalNext;
    leaf.next = rightLeaf;

    if (originalNext) {
      originalNext.prev = rightLeaf;
    } else {
      this.lastLeaf = rightLeaf;
    }
  }

  _detachLeaf(leaf) {
    const prevLeaf = leaf.prev;
    const nextLeaf = leaf.next;

    if (prevLeaf) {
      prevLeaf.next = nextLeaf;
    } else {
      this.firstLeaf = nextLeaf;
    }

    if (nextLeaf) {
      nextLeaf.prev = prevLeaf;
    } else {
      this.lastLeaf = prevLeaf;
    }

    leaf.prev = null;
    leaf.next = null;
  }

  /**
   * 重建索引層：
   * - 每個 Internal IndexNode（isRoot = false）容納最多 maxChildren = 5 個 LeafNode，並維護 k（最多 4）個分隔鍵
   * - Root IndexNode（isRoot = true）容納最多 maxChildren = 5 個 Internal IndexNode，並維護 k（最多 4）個分隔鍵
   */
  _rebuildIndexLayers() {
    if (!this.firstLeaf) {
      this.root = null;
      this.lastLeaf = null;
      return;
    }

    this._relinkLeafChain();

    let leaves = [];
    let currLeaf = this.firstLeaf;
    while (currLeaf) {
      leaves.push(currLeaf);
      currLeaf = currLeaf.next;
    }

    // 樹高固定為 2，最多只能索引 maxChildren² 個葉節點；
    // 葉節點切割後只有半滿，數量可能超過上限 → 重新平均分配，確保每個葉節點都掛得上索引
    const maxLeaves = this.maxChildren * this.maxChildren;
    if (leaves.length > maxLeaves) {
      leaves = this._redistributeLeaves(leaves, maxLeaves);
    }

    const internals = [];
    for (let i = 0; i < leaves.length; i += this.maxChildren) {
      const internal = new IndexNode({
        isRoot: false,
        maxChildren: this.maxChildren,
        maxKeys: this.maxKeys,
      });
      internal.children = leaves.slice(i, i + this.maxChildren);
      internal.syncSeparators();
      internals.push(internal);
    }

    for (let i = 0; i < internals.length; i++) {
      internals[i].prev = i > 0 ? internals[i - 1] : null;
      internals[i].next = i < internals.length - 1 ? internals[i + 1] : null;
    }

    const rootNode = new IndexNode({
      isRoot: true,
      maxChildren: this.maxChildren,
      maxKeys: this.maxKeys,
    });
    rootNode.children = internals.slice(0, this.maxChildren);
    rootNode.syncSeparators();
    this.root = rootNode;
  }

  /**
   * 將所有紀錄依原順序平均分配到不超過 maxLeaves 個葉節點，並重建雙向 linklist
   */
  _redistributeLeaves(leaves, maxLeaves) {
    const records = [];
    for (const leaf of leaves) records.push(...leaf.records);

    const capacity = Math.max(this.defaultLeafCapacity, Math.ceil(records.length / maxLeaves));
    const newLeaves = [];
    for (let i = 0; i < records.length; i += capacity) {
      newLeaves.push(new LeafNode(records.slice(i, i + capacity)));
    }
    for (let i = 0; i < newLeaves.length; i++) {
      newLeaves[i].prev = i > 0 ? newLeaves[i - 1] : null;
      newLeaves[i].next = i < newLeaves.length - 1 ? newLeaves[i + 1] : null;
    }
    this.firstLeaf = newLeaves[0];
    this.lastLeaf = newLeaves[newLeaves.length - 1];
    return newLeaves;
  }

  _relinkLeafChain() {
    let curr = this.firstLeaf;
    let prevNode = null;
    let lastNode = null;

    while (curr) {
      curr.prev = prevNode;
      if (prevNode) {
        prevNode.next = curr;
      }
      prevNode = curr;
      lastNode = curr;
      curr = curr.next;
    }

    this.lastLeaf = lastNode;
    if (!this.firstLeaf) {
      this.lastLeaf = null;
      this.root = null;
    }
  }

  _getEffectiveLeafCapacity() {
    let total = 0;
    let leaf = this.firstLeaf;
    while (leaf) {
      total += leaf.records.length;
      leaf = leaf.next;
    }
    const maxLeaves = this.maxChildren * this.maxChildren;
    return Math.max(this.defaultLeafCapacity, Math.ceil(total / maxLeaves));
  }
}
