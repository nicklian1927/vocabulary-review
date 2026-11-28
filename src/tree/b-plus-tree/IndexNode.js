/**
 * IndexNode（統一的索引層節點，合併 Root 與 Internal）：
 * - isRoot：true 表示根節點層（子節點為 Internal IndexNode），false 表示內部節點層（子節點為 LeafNode）
 * - keys：k 個分隔鍵（separator records，最多 maxKeys = 4 個），將子樹劃分為 k + 1 個區間
 * - children：k + 1 個子節點指標（最多 maxChildren = 5 個）
 *   * children[0] 管理 < keys[0] 的區間
 *   * children[i]（1 <= i < k）管理 keys[i - 1] ~ < keys[i] 的區間
 *   * children[k] 管理 >= keys[k - 1] 的區間
 * - prev / next：同層索引節點前後雙向指標
 */
export class IndexNode {
  constructor({ isRoot = false, maxChildren = 5, maxKeys = 4 } = {}) {
    this.isRoot = isRoot;
    this.maxChildren = maxChildren;
    this.maxKeys = maxKeys;
    this.keys = [];
    this.children = [];
    this.parent = null;
    this.prev = null;
    this.next = null;
  }

  get firstRecord() {
    const firstChild = this.children[0];
    return firstChild ? firstChild.firstRecord : null;
  }

  /**
   * 根據 comparator 找出 targetRecord 應走的子節點索引（0 ~ children.length - 1）
   * - leftmost = false（新增用）：target >= 分隔鍵就往右 → 走到相等鍵群「最右側」葉節點，新紀錄插在相等鍵之後
   * - leftmost = true（查找用）：target > 分隔鍵才往右 → 走到相等鍵群「最左側」可能所在的葉節點，
   *   之後再沿 next 往右掃描，避免相等鍵跨越葉節點時漏找
   */
  chooseChildIndex(targetRecord, comparator, leftmost = false) {
    let i = 0;
    while (i < this.keys.length) {
      const c = comparator(targetRecord, this.keys[i]);
      if (leftmost ? c <= 0 : c < 0) break;
      i += 1;
    }
    return Math.min(i, Math.max(0, this.children.length - 1));
  }

  /**
   * 依 children 同步重建 k 個分隔鍵（keys[i - 1] = children[i].firstRecord）
   */
  syncSeparators() {
    const separators = [];
    for (let i = 1; i < this.children.length; i++) {
      const sep = this.children[i].firstRecord;
      if (sep) {
        separators.push(sep);
      }
    }
    this.keys = separators.slice(0, this.maxKeys);

    for (const child of this.children) {
      child.parent = this;
    }
  }
}
