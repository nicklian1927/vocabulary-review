/** 1. 新增：fixture 指定的插入位置 + 通用情境（空樹、切割、超過 25 個葉節點） */
import { test } from '../../../shared/runner.js';
import { setup, checkAll } from '../framework/harness.js';

export default function insertSuite(F) {
  const S = F.strategy;

  for (const [name, fields] of F.inserts) {
    test(F, '新增', name, () => {
      const { sys, model } = setup(S, F.base);
      const w = { word_key: 'n', ...fields };
      sys.insert(w);
      model.insert(w);
      checkAll(S, sys, model);
    });
  }

  test(F, '新增', '插入空樹', () => {
    const { sys, model } = setup(S, []);
    const w = { word_key: 'n', tier: 1, freq_times: 1, score: 1 };
    sys.insert(w);
    model.insert(w);
    checkAll(S, sys, model);
  });

  test(F, '新增', '連續插入造成葉節點切割', () => {
    const { sys, model } = setup(S, F.base);
    for (let i = 0; i < 8; i++) {
      const w = { word_key: `n${i}`, tier: 1, freq_times: 11 + i, score: 11 + i };
      sys.insert(w);
      model.insert(w);
      checkAll(S, sys, model);
    }
  });

  test(F, '新增', '大量插入（葉節點超過 maxChildren² = 25）', () => {
    const { sys, model } = setup(S, []);
    for (let i = 0; i < 200; i++) {
      const w = { word_key: `n${i}`, tier: (i % 3) + 1, freq_times: (i * 37) % 101, score: (i * 53) % 97 };
      sys.insert(w);
      model.insert(w);
    }
    checkAll(S, sys, model);
  });
}
