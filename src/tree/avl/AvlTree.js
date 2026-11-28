// ============================================================
// 自平衡二元搜尋樹（AVL）— 索引的底層結構（規格書 3.6）
// 比較函式必須讓每個值有唯一位置（索引的最後一個鍵一律是 word_key）。
// ============================================================
const height = (n) => (n ? n.height : 0);
const update = (n) => {
  n.height = 1 + Math.max(height(n.left), height(n.right));
};
function rotateRight(y) {
  const x = y.left;
  y.left = x.right;
  x.right = y;
  update(y);
  update(x);
  return x;
}
function rotateLeft(x) {
  const y = x.right;
  x.right = y.left;
  y.left = x;
  update(x);
  update(y);
  return y;
}
function balance(n) {
  update(n);
  const bf = height(n.left) - height(n.right);
  if (bf > 1) {
    if (height(n.left.left) < height(n.left.right)) n.left = rotateLeft(n.left);
    return rotateRight(n);
  }
  if (bf < -1) {
    if (height(n.right.right) < height(n.right.left)) n.right = rotateRight(n.right);
    return rotateLeft(n);
  }
  return n;
}
export class AvlTree {
  compare;
  root = null;
  count = 0;
  constructor(compare) {
    this.compare = compare;
  }
  size() {
    return this.count;
  }
  insert(value) {
    let inserted = false;
    const go = (n) => {
      if (!n) {
        inserted = true;
        return { value, left: null, right: null, height: 1 };
      }
      const c = this.compare(value, n.value);
      if (c < 0) n.left = go(n.left);
      else if (c > 0) n.right = go(n.right);
      else {
        n.value = value; // 相同排序鍵：覆寫
        return n;
      }
      return balance(n);
    };
    this.root = go(this.root);
    if (inserted) this.count++;
  }
  /** 以排序鍵定位並移除；找不到時回傳 false。 */
  remove(value) {
    let removed = false;
    const removeMin = (n) => {
      if (!n.left) return [n.right, n.value];
      const [left, min] = removeMin(n.left);
      n.left = left;
      return [balance(n), min];
    };
    const go = (n) => {
      if (!n) return null;
      const c = this.compare(value, n.value);
      if (c < 0) n.left = go(n.left);
      else if (c > 0) n.right = go(n.right);
      else {
        removed = true;
        if (!n.left) return n.right;
        if (!n.right) return n.left;
        const [right, min] = removeMin(n.right);
        n.value = min;
        n.right = right;
      }
      return balance(n);
    };
    this.root = go(this.root);
    if (removed) this.count--;
    return removed;
  }
  /** 由已排序（且不重複）的陣列直接建樹，O(n)。 */
  buildFromSorted(sorted) {
    const build = (lo, hi) => {
      if (lo > hi) return null;
      const mid = (lo + hi) >> 1;
      const n = { value: sorted[mid], left: build(lo, mid - 1), right: build(mid + 1, hi), height: 1 };
      update(n);
      return n;
    };
    this.root = build(0, sorted.length - 1);
    this.count = sorted.length;
  }
  /**
   * 中序走訪，從第一個使 `atOrAfter(value)` 為 true 的節點開始。
   * `atOrAfter` 必須對排序單調（前面為 false、後面為 true）。
   */
  *iterateFrom(atOrAfter = () => true) {
    const stack = [];
    let n = this.root;
    while (n) {
      if (atOrAfter(n.value)) {
        stack.push(n);
        n = n.left;
      } else {
        n = n.right;
      }
    }
    while (stack.length) {
      const top = stack.pop();
      yield top.value;
      let r = top.right;
      while (r) {
        stack.push(r);
        r = r.left;
      }
    }
  }
  toArray() {
    return [...this.iterateFrom()];
  }
}
