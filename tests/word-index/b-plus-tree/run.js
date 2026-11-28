/**
 * word-index 索引測試入口
 *
 *   node tests/word-index/b-plus-tree/run.js                  全部排序策略
 *   node tests/word-index/b-plus-tree/run.js tierScore        只跑指定策略（可多個：tierScore freqTimes）
 *   node tests/word-index/b-plus-tree/run.js --failed         只列出失敗案例
 *
 * 結構
 *   fixtures/             各排序策略的驗收資料：策略定義、輸入資料、預期結果（調整測試資料只需改這裡）
 *   system/               系統行為測試：只透過對外 API（insert / update / delete / search / toKeyArray）
 *   indexes/b-plus-tree/  B+ Tree 索引結構：轉接器 + 結構專屬測試
 *   framework/            共用工具：參考模型、驗收檢查、執行器與報表
 *   smoke.js              原始基本測試（以獨立策略「smoke」執行一次）
 *
 * 執行方式：每個排序策略 × (系統行為測試 + 索引結構測試)
 */
import fixtures from './fixtures/index.js';
import { report, test } from '../../shared/runner.js';
import { useIndex } from './framework/harness.js';

import constructSuite from './system/construct.js';
import insertSuite from './system/insert.js';
import updateSuite from './system/update.js';
import deleteSuite from './system/delete.js';
import searchSuite from './system/search.js';
import fuzzSuite from './system/fuzz.js';

import bPlusTree from './indexes/b-plus-tree/index.js';
import { runTests as runSmoke } from './smoke.js';

const SYSTEM_SUITES = [constructSuite, insertSuite, updateSuite, deleteSuite, searchSuite, fuzzSuite];
const INDEX = bPlusTree;

const args = process.argv.slice(2);
const onlyFailed = args.includes('--failed');
const only = args.filter((a) => !a.startsWith('--'));

const selected = only.length ? fixtures.filter((F) => only.includes(F.strategy.name)) : fixtures;
if (selected.length === 0) {
  console.error(`找不到策略：${only.join(', ')}；可用：${fixtures.map((F) => F.strategy.name).join(', ')}`);
  process.exit(1);
}

useIndex(INDEX.adapter);
if (only.length === 0) {
  // 原始基本測試：輸出很多 PASS 訊息，執行時先靜音，失敗時由 runner 回報錯誤
  const SMOKE = { strategy: { name: 'smoke', desc: '原始基本測試' } };
  test(SMOKE, '基本測試', 'smoke.js', () => {
    const log = console.log;
    console.log = () => {};
    try {
      runSmoke();
    } finally {
      console.log = log;
    }
  });
}
for (const F of selected) {
  for (const suite of SYSTEM_SUITES) suite(F);
  for (const suite of INDEX.suites) suite(F);
}

process.exitCode = report({ onlyFailed }) ? 0 : 1;
