/** 0. 建構：初始排序、空資料、fromKeyArray 往返（只透過系統對外 API） */
import { test } from '../../../shared/runner.js';
import { setup, checkAll, expectOrder, fail } from '../framework/harness.js';

export default function constructSuite(F) {
  const S = F.strategy;

  test(F, '建構', '初始資料排序（含相等鍵、跨葉節點）', () => {
    const { sys, model } = setup(S, F.base);
    expectOrder(S, sys, F.baseOrder);
    checkAll(S, sys, model);
  });

  test(F, '建構', '空資料', () => {
    const { sys, model } = setup(S, []);
    checkAll(S, sys, model);
    const q = Object.fromEntries(S.sortFields.map((f) => [f, 0]));
    if (sys.search(S.tree, q).match !== null) fail('空樹搜尋應回傳 null');
  });

  test(F, '建構', 'fromKeyArray / toKeyArray 往返一致', () => {
    const { sys, model } = setup(S, F.base);
    sys.fromKeyArray(S.tree, sys.toKeyArray(S.tree));
    checkAll(S, sys, model);
  });
}
