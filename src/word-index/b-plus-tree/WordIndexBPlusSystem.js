import { isSameRecord } from '../../record.js';
import { BPlusTree } from '../../tree/b-plus-tree/BPlusTree.js';
import { createCompositeComparator } from './createCompositeComparator.js';
import { WordRecord } from './WordRecord.js';

// 判斷是否為同一筆（注入給 BPlusTree 的 identify）使用全專案共用的 isSameRecord（src/record.js）
const toWordKey = (rec) => rec.word_key;

/**
 * 詞彙索引系統：
 * 整合主資料 words 與 freqTimesTree / tierScoreTree / tierFreqTimesTree / tierScoreFreqTimesTree 四棵 B+ Tree
 */
export class WordIndexBPlusSystem {
  constructor(initialData = { words: {} }) {
    this.words = {};

    // 1. 依 freq_times 排序
    this.freqTimesTree = new BPlusTree({
      name: 'freqTimesTree',
      comparator: createCompositeComparator([(w) => w.freq_times]),
      identify: isSameRecord,
      toKey: toWordKey,
    });

    // 2. 依 tier, score 複合排序（先比 tier，再比 score，不相加）
    this.tierScoreTree = new BPlusTree({
      name: 'tierScoreTree',
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.score]),
      identify: isSameRecord,
      toKey: toWordKey,
    });

    // 3. 依 tier, freq_times 複合排序（先比 tier，再比 freq_times，不相加）
    this.tierFreqTimesTree = new BPlusTree({
      name: 'tierFreqTimesTree',
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.freq_times]),
      identify: isSameRecord,
      toKey: toWordKey,
    });

    // 4. 依 tier, score, freq_times 複合排序（先比 tier，再比 score，最後比 freq_times，不相加）
    this.tierScoreFreqTimesTree = new BPlusTree({
      name: 'tierScoreFreqTimesTree',
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.score, (w) => w.freq_times]),
      identify: isSameRecord,
      toKey: toWordKey,
    });

    const initWords = initialData.words || {};
    for (const key of Object.keys(initWords)) {
      this.words[key] = new WordRecord(initWords[key]);
    }

    this.rebuildAllFromWords();
  }

  /** 所有索引樹；新增、編輯、刪除、重建都會同步處理每一棵 */
  _allTrees() {
    return [this.freqTimesTree, this.tierScoreTree, this.tierFreqTimesTree, this.tierScoreFreqTimesTree];
  }

  _getTree(treeType) {
    const map = {
      freqTimesTree: this.freqTimesTree,
      tierScoreTree: this.tierScoreTree,
      tierFreqTimesTree: this.tierFreqTimesTree,
      tierScoreFreqTimesTree: this.tierScoreFreqTimesTree,
      freqTimes: this.freqTimesTree,
      tierScore: this.tierScoreTree,
      tierFreqTimes: this.tierFreqTimesTree,
      tierScoreFreqTimes: this.tierScoreFreqTimesTree,
    };
    const tree = map[treeType];
    if (!tree) throw new Error(`Unknown tree type: ${treeType}`);
    return tree;
  }

  rebuildAllFromWords() {
    const allKeys = Object.keys(this.words);
    for (const tree of this._allTrees()) tree.fromKeyArray(allKeys, this.words);
  }

  insert(rawWord) {
    const record = new WordRecord(rawWord);
    this.words[record.word_key] = record;

    for (const tree of this._allTrees()) tree.insertRecord(record);

    return record;
  }

  /**
   * 編輯更新（按需調整受影響的 Index，不依賴 wordKey 進樹搜尋）：
   * - 僅當 oldRecord 與 updatedRecord 在該樹的排序比較結果不同時，才更新該棵樹
   * - 更新時：先插新位置，再用舊資料定位刪除，最後維護上下節點雙向 linklist 與分隔鍵
   */
  update(wordKey, patch) {
    const oldRecord = this.words[wordKey];
    if (!oldRecord) return null;

    const updatedRecord = oldRecord.updateMetrics(patch);
    this.words[wordKey] = updatedRecord;

    for (const tree of this._allTrees()) {
      if (tree.comparator(oldRecord, updatedRecord) !== 0) {
        tree.updateByRecord(oldRecord, updatedRecord);
      } else {
        // 排序鍵未改變：位置不變，原地把舊物件指標換成新物件（從相等鍵群最左側開始定位）
        tree.replaceRecord(oldRecord, updatedRecord);
      }
    }

    return updatedRecord;
  }

  /**
   * 刪除（不依賴 wordKey 進樹搜尋）：
   * 根據 targetRecord 指標位置直接定位刪除並維護上下節點雙向 linklist 與分隔鍵
   */
  delete(wordKey) {
    const targetRecord = this.words[wordKey];
    if (!targetRecord) return false;

    const results = this._allTrees().map((tree) => tree.deleteByRecord(targetRecord));

    delete this.words[wordKey];
    // 每棵樹都確實刪除才回傳 true，任一棵沒找到即回報 false
    return results.every(Boolean);
  }

  search(treeType, query) {
    const probe = typeof query === 'number' ? { freq_times: query } : query;
    return this._getTree(treeType).search(probe);
  }

  toKeyArray(treeType) {
    return this._getTree(treeType).toKeyArray();
  }

  fromKeyArray(treeType, wordKeys) {
    const tree = this._getTree(treeType);
    return tree.fromKeyArray(wordKeys, this.words);
  }
}
