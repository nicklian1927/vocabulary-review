/**
 * 產生複合排序比較器：依序比對多個欄位（由小到大，不進行數值相加）
 * @param {Array<(w: object) => number>} getters
 */
export function createCompositeComparator(getters) {
  return (a, b) => {
    for (const getVal of getters) {
      const va = getVal(a);
      const vb = getVal(b);
      if (va !== vb) {
        return va - vb;
      }
    }
    return 0;
  };
}
