// 資料結構：AVL 平衡樹（規格書 3.6）
import { AvlTree } from '../../../src/tree/index.js';
test('AVL 樹：隨機插入與刪除後仍與排序結果一致', () => {
  let seed = 42;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const tree = new AvlTree((a, b) => a - b);
  const set = new Set();
  for (let i = 0; i < 2000; i++) {
    const v = Math.floor(rnd() * 500);
    if (rnd() < 0.6) {
      tree.insert(v);
      set.add(v);
    } else {
      expect(tree.remove(v)).toBe(set.delete(v));
    }
  }
  expect(tree.toArray()).toEqual([...set].sort((a, b) => a - b));
  expect(tree.size()).toBe(set.size);
  expect([...tree.iterateFrom((v) => v >= 250)]).toEqual(
    [...set].filter((v) => v >= 250).sort((a, b) => a - b),
  );
});
