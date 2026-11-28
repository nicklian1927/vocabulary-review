/**
 * B+ Tree 套件隔離單元測試入口：
 * 只用泛型資料（id / value / tag），完全不依賴 WordRecord / WordIndexBPlusSystem，
 * 用來證明 src/tree/b-plus-tree/ 真正不認識任何物件型別
 *
 *   node tests/tree/b-plus-tree/run.js
 *   node tests/tree/b-plus-tree/run.js --failed   只列出失敗案例
 */
import { report } from '../../shared/runner.js';
import structureSuite from './structure.js';
import safetySuite from './safety.js';

const onlyFailed = process.argv.slice(2).includes('--failed');
const F = { strategy: { name: 'b-plus-tree', desc: '套件隔離單元測試，泛型資料' } };

structureSuite(F);
safetySuite(F);

process.exitCode = report({ onlyFailed }) ? 0 : 1;
