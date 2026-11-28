/** 3. 刪除：fixture 指定的刪除對象 + 通用情境（只透過系統對外 API） */
import { test } from '../../../shared/runner.js';
import { setup, checkAll, doUpdate, changesSort, fail } from '../framework/harness.js';

export default function deleteSuite(F) {
  const S = F.strategy;

  for (const [name, key] of F.deletes) {
    test(F, '刪除', `${name}（${key}）`, () => {
      const { sys, model } = setup(S, F.base);
      if (sys.delete(key) !== true) fail('應回傳 true');
      model.delete(key);
      checkAll(S, sys, model);
    });
  }

  test(F, '刪除', '全部刪光', () => {
    const { sys, model } = setup(S, F.base);
    for (const k of F.baseOrder) {
      sys.delete(k);
      model.delete(k);
      checkAll(S, sys, model);
    }
  });

  test(F, '刪除', '不存在的 key 回傳 false', () => {
    const { sys, model } = setup(S, F.base);
    if (sys.delete('zzz') !== false) fail('應回傳 false');
    checkAll(S, sys, model);
  });

  test(F, '刪除', '刪除後再新增同 key', () => {
    const { sys, model } = setup(S, F.base);
    const key = F.baseOrder[6];
    sys.delete(key);
    model.delete(key);
    const w = { word_key: key, tier: 3, freq_times: 1, score: 1 };
    sys.insert(w);
    model.insert(w);
    checkAll(S, sys, model);
  });

  test(F, '刪除', '編輯後再刪除', () => {
    const { sys, model } = setup(S, F.base);
    const rec = F.base[0];
    const patch = { tier: 3, freq_times: 9, score: 9 };
    doUpdate(S, sys, model, rec.word_key, patch, changesSort(S, rec, patch));
    sys.delete(rec.word_key);
    model.delete(rec.word_key);
    checkAll(S, sys, model);
  });
}
