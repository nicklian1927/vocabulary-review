/**
 * B+ Tree 索引結構的測試組合：轉接器 + 結構專屬測試
 */
import adapter from './adapter.js';
import structureSuite from './structure.js';
import safetySuite from './safety.js';

export default {
  adapter,
  suites: [structureSuite, safetySuite],
};
