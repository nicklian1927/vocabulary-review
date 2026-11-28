import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { WordIndexBPlusSystem } from '../../../src/word-index/index.js';

/** 原始基本測試：run.js 會執行；也可以單獨執行 node tests/word-index/b-plus-tree/smoke.js */
export function runTests() {
  console.log('=== 1. 初始化與雙欄位複合排序測試（tier 優先，再比 score，不相加） ===');
  const sys = new WordIndexBPlusSystem({
    words: {
      k1: { word_key: 'k1', freq_times: 2, score: 10, tier: 1 },
      k2: { word_key: 'k2', freq_times: 4, score: 5, tier: 1 },
      k3: { word_key: 'k3', freq_times: 6, score: 21, tier: 2 },
      k4: { word_key: 'k4', freq_times: 1, score: 23, tier: 2 },
      k5: { word_key: 'k5', freq_times: 9, score: 25, tier: 2 },
    },
  });

  const expectedTierScoreOrder = ['k2', 'k1', 'k3', 'k4', 'k5'];
  const actualTierScoreOrder = sys.toKeyArray('tierScoreTree');
  assert.deepEqual(
    actualTierScoreOrder,
    expectedTierScoreOrder,
    `tierScoreTree 排序不符：預期 ${expectedTierScoreOrder}，實際 ${actualTierScoreOrder}`,
  );
  console.log('PASS tierScoreTree 排序:', actualTierScoreOrder);

  console.log('=== 2. 搜尋測試（依目標參數找第一筆 >= 條件的最小紀錄，不干涉 word_key，超過最大值環繞） ===');
  const freqSearch1 = sys.search('freqTimesTree', 5);
  assert.equal(freqSearch1.wrapped, false);
  assert.equal(freqSearch1.match.word_key, 'k3');

  const freqSearchWrap = sys.search('freqTimesTree', 999);
  assert.equal(freqSearchWrap.wrapped, true);
  assert.equal(freqSearchWrap.match.word_key, 'k4');

  const tierScoreSearch = sys.search('tierScoreTree', { tier: 2, score: 22 });
  assert.equal(tierScoreSearch.wrapped, false);
  assert.equal(tierScoreSearch.match.word_key, 'k4');
  console.log('PASS 搜尋與環繞邏輯');

  console.log('=== 3. 新增、葉節點切割與 LeafNode 雙向鏈結串列（prev / next）測試 ===');
  for (let i = 1; i <= 12; i++) {
    sys.insert({
      word_key: `extra_${i}`,
      freq_times: i * 10,
      score: i,
      tier: i <= 6 ? 1 : 3,
    });
  }

  let leaf = sys.freqTimesTree.firstLeaf;
  let prevLeaf = null;
  let leafCount = 0;
  while (leaf) {
    assert.equal(leaf.prev, prevLeaf, 'LeafNode.prev 指標不一致');
    if (prevLeaf) {
      assert.equal(prevLeaf.next, leaf, 'LeafNode.next 指標不一致');
    }
    prevLeaf = leaf;
    leaf = leaf.next;
    leafCount += 1;
  }
  assert.equal(prevLeaf, sys.freqTimesTree.lastLeaf, 'lastLeaf 指標不一致');
  assert.ok(leafCount > 1, '新增多筆資料後應有發生葉節點切割');
  console.log(`PASS LeafNode 雙向鏈結驗證（共 ${leafCount} 個葉節點）`);

  console.log('=== 4. 依排序差異局部更新測試（僅改 freq_times 不應重排 tierScoreTree） ===');
  const beforeTierScore = [...sys.toKeyArray('tierScoreTree')];
  sys.update('k2', { freq_times: 55 });
  const afterTierScore = sys.toKeyArray('tierScoreTree');
  assert.deepEqual(afterTierScore, beforeTierScore, '僅修改 freq_times 時，tierScoreTree 排序順序不應改變');
  assert.equal(sys.words.k2.freq_times, 55);
  assert.equal(sys.words.k2.tier, 1);
  assert.equal(sys.words.k2.score, 5);
  console.log('PASS 局部更新邏輯');

  console.log('=== 5. 修改（先插新位置再刪舊位置）與刪除（依指標位置刪除）測試 ===');
  sys.update('k5', { tier: 1, score: 0 });
  const afterMove = sys.toKeyArray('tierScoreTree');
  assert.equal(afterMove[0], 'k5', '更新後 k5 應排在 tierScoreTree 第一位');

  const deleted = sys.delete('k5');
  assert.equal(deleted, true);
  assert.equal(sys.words.k5, undefined);
  assert.ok(!sys.toKeyArray('tierScoreTree').includes('k5'), '刪除後 k5 不應再出現於 tierScoreTree');
  assert.ok(!sys.toKeyArray('freqTimesTree').includes('k5'), '刪除後 k5 不應再出現於 freqTimesTree');
  assert.ok(!sys.toKeyArray('tierFreqTimesTree').includes('k5'), '刪除後 k5 不應再出現於 tierFreqTimesTree');
  console.log('PASS 修改與刪除同步驗證');

  console.log('=== 6. fromKeyArray / toKeyArray 轉換測試 ===');
  const keysSnapshot = sys.toKeyArray('tierFreqTimesTree');
  sys.tierFreqTimesTree.fromKeyArray(keysSnapshot, sys.words);
  assert.deepEqual(sys.toKeyArray('tierFreqTimesTree'), keysSnapshot);
  console.log('PASS fromKeyArray / toKeyArray 一致性驗證');

  console.log('\nALL TESTS PASSED!');
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) runTests();
