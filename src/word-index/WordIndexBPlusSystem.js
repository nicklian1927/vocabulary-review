import { WordRecord } from "./models/WordRecord.js";
import { BPlusTree, createCompositeComparator } from "../b-plus-tree/index.js";

/**
 * 判斷兩筆詞彙紀錄是否為同一筆（注入給 BPlusTree 的 identify 策略）：
 * - 同一個物件指標 → 是
 * - 否則必須 word_key 相同，且所有欄位（tier、freq_times、score…）完全一致才算是
 *   → 排序值相同但 word_key 不同（例如 a5 / b1）不會誤判
 *   → word_key 相同但任何欄位不一致（例如傳入的是過期副本）也不會誤判
 */
function sameWordRecord(rec, targetRecord) {
  if (rec === targetRecord) return true;
  if (!rec || !targetRecord) return false;
  if (targetRecord.word_key === undefined || rec.word_key !== targetRecord.word_key) return false;

  const recKeys = Object.keys(rec);
  const targetKeys = Object.keys(targetRecord);
  if (recKeys.length !== targetKeys.length) return false;
  return recKeys.every((k) => rec[k] === targetRecord[k]);
}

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
      name: "freqTimesTree",
      comparator: createCompositeComparator([(w) => w.freq_times]),
      identify: sameWordRecord,
      toKey: toWordKey,
    });

    // 2. 依 tier, score 複合排序（先比 tier，再比 score，不相加）
    this.tierScoreTree = new BPlusTree({
      name: "tierScoreTree",
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.score]),
      identify: sameWordRecord,
      toKey: toWordKey,
    });

    // 3. 依 tier, freq_times 複合排序（先比 tier，再比 freq_times，不相加）
    this.tierFreqTimesTree = new BPlusTree({
      name: "tierFreqTimesTree",
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.freq_times]),
      identify: sameWordRecord,
      toKey: toWordKey,
    });

    // 4. 依 tier, score, freq_times 複合排序（先比 tier，再比 score，最後比 freq_times，不相加）
    this.tierScoreFreqTimesTree = new BPlusTree({
      name: "tierScoreFreqTimesTree",
      comparator: createCompositeComparator([(w) => w.tier, (w) => w.score, (w) => w.freq_times]),
      identify: sameWordRecord,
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
    const probe = typeof query === "number" ? { freq_times: query } : query;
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
