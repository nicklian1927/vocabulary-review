/** 4. 搜尋：第一筆 >= 目標的最小紀錄，超過最大值環繞（查詢與預期結果由 fixture 提供） */
import { test } from '../../../shared/runner.js';
import { setup, fail } from '../framework/harness.js';

export default function searchSuite(F) {
  const S = F.strategy;
  for (const [query, key, wrapped] of F.searches) {
    test(F, '搜尋', `${JSON.stringify(query)} → ${key}${wrapped ? '（環繞）' : ''}`, () => {
      const { sys } = setup(S, F.base);
      const r = sys.search(S.tree, query);
      if (r.match?.word_key !== key || r.wrapped !== wrapped) {
        fail(`預期 ${key}/${wrapped}，實際 ${r.match?.word_key}/${r.wrapped}`);
      }
    });
  }
}
