# word-index

詞彙索引模組：以一份主資料 `words` 搭配四棵 B+ Tree 索引，依不同排序策略維護詞彙順序，支援新增、編輯、刪除與「找第一筆 ≥ 目標值」的搜尋。

- 編輯時只調整排序有變動的索引，其他索引原地替換
- 排序值相同的紀錄可正確區分，不會誤刪或誤改
- 純 JavaScript（ES Module），無外部相依

---

## 目錄

- [目錄結構](#目錄結構)
- [快速開始](#快速開始)
- [資料模型](#資料模型)
- [索引與排序策略](#索引與排序策略)
- [API](#api)
- [核心行為規則](#核心行為規則)
- [B+ Tree 設計](#b-tree-設計)
- [測試](#測試)
- [擴充指南](#擴充指南)
- [限制與注意事項](#限制與注意事項)
- [修正紀錄](#修正紀錄)

---

## 目錄結構

`src/b-plus-tree/` 是不認識任何物件型別的通用 index 套件；`src/word-index/` 是詞彙資料層，透過注入 `comparator`/`identify`/`toKey` 使用該套件：

```
src/b-plus-tree/                     通用 B+ Tree 索引套件（與物件型別無關）
├── index.js                         套件對外出口
├── BPlusTree.js                     comparator / identify / toKey 皆由呼叫端注入
├── IndexNode.js
├── LeafNode.js
└── comparators/
    └── createCompositeComparator.js 複合排序比較器（依序比對多個欄位）

src/word-index/                      詞彙資料層
├── index.js                         對外出口（請從這裡 import）
├── WordIndexBPlusSystem.js          系統主體：主資料 + 四棵索引，負責把 word_key / 欄位知識注入 BPlusTree
└── WordRecord.js                    詞彙紀錄（不可變，更新時產生新物件）；只在 word-index 內部使用，專案入口 src/index.js 不匯出

tests/b-plus-tree/                   套件隔離單元測試：泛型資料，不依賴 WordRecord/WordIndexBPlusSystem
tests/word-index/                    詞彙資料層測試（見「測試」章節）
```

---

## 快速開始

```js
import { WordIndexBPlusSystem } from "./src/word-index/index.js";

const sys = new WordIndexBPlusSystem({
  words: {
    apple:  { word_key: "apple",  tier: 1, freq_times: 12, score: 80 },
    banana: { word_key: "banana", tier: 2, freq_times: 5,  score: 60 },
    cherry: { word_key: "cherry", tier: 1, freq_times: 30, score: 95 },
  },
});

sys.insert({ word_key: "durian", tier: 2, freq_times: 18, score: 70 });
sys.update("apple", { score: 99 });   // tierScoreTree 需調整，其他兩棵原地替換
sys.update("banana", { tier: 1 });    // tier 系列兩棵需調整，freqTimesTree 原地替換
sys.delete("cherry");                 // → true

sys.toKeyArray("tierFreqTimesTree");  // → ["banana", "apple", "durian"]

sys.search("tierScoreTree", { tier: 2, score: 65 });
// → { match: durian, wrapped: false, leaf, records }

sys.search("freqTimesTree", 999);
// → { match: banana, wrapped: true }   超過最大值，環繞回第一筆
```

---

## 資料模型

`WordRecord`

| 欄位 | 型別 | 說明 |
|---|---|---|
| `word_key` | string | 唯一識別碼 |
| `tier` | number | 階層 |
| `freq_times` | number | 次數 |
| `score` | number | 分數 |

`updateMetrics(patch)` 不修改原物件，而是 **回傳新的 WordRecord**。索引依賴「樹內紀錄的值不會被外部改動」來定位紀錄，詳見[限制與注意事項](#限制與注意事項)。

---

## 索引與排序策略

| 索引 | 別名 | 排序欄位（依序比對） | 不參與排序 |
|---|---|---|---|
| `freqTimesTree` | `freqTimes` | `freq_times` | `tier`、`score` |
| `tierScoreTree` | `tierScore` | `tier` → `score` | `freq_times` |
| `tierFreqTimesTree` | `tierFreqTimes` | `tier` → `freq_times` | `score` |
| `tierScoreFreqTimesTree` | `tierScoreFreqTimes` | `tier` → `score` → `freq_times` | （無，三個欄位都參與） |

複合排序是「先比第一個欄位，相同才比第二個」，**不是把數值相加**。全部由小到大排序。

---

## API

### `new WordIndexBPlusSystem({ words })`

`words` 為 `{ [word_key]: { word_key, tier, freq_times, score } }`，建構時一次建好四棵索引。

### `insert(rawWord) → WordRecord`

新增一筆並插入四棵索引。排序值與既有紀錄相同時，排在相等紀錄之後。
**word_key 已存在時請改用 `update`**（見限制）。

### `update(wordKey, patch) → WordRecord | null`

`patch` 可含 `tier`、`freq_times`、`score` 任意組合。對每棵索引：

- 排序欄位有變 → **調整**：先插入新位置，再定位並刪除舊紀錄
- 排序欄位沒變 → **不調整**：位置不動，原地換成新物件

`wordKey` 不存在時回傳 `null`。

### `delete(wordKey) → boolean`

從四棵索引與主資料刪除。四棵索引都確實刪除才回傳 `true`；`wordKey` 不存在回傳 `false`。

### `search(treeType, query) → { match, wrapped, leaf, records }`

回傳第一筆 **≥ query** 的紀錄（依該索引的排序欄位比較，不看 `word_key`）。

- 排序值相同的多筆，回傳最前面那筆
- 全部都小於 query 時，環繞回第一筆，`wrapped: true`
- 空索引回傳 `match: null`
- `query` 可傳數字，等同 `{ freq_times: 數字 }`，**只適用 `freqTimesTree`**

### `toKeyArray(treeType) → string[]`

由第一個葉節點走到最後，回傳 `word_key` 順序。

### `fromKeyArray(treeType, wordKeys)`

依 `wordKeys` 從主資料取出紀錄，按該索引的排序策略重建索引。

### `rebuildAllFromWords()`

依主資料重建四棵索引。

---

## 核心行為規則

### 相等鍵的順序

排序值相同時，**後插入的排在後面**；建構時保持輸入順序（穩定排序）。編輯後若需調整，視同重新插入，所以會排到相等鍵之後：

```
a2(10) a3(10)  →  update a2 → 99 → 再改回 10  →  a3(10) a2(10)
```

### 定位與刪除流程

編輯與刪除都用「舊紀錄」去索引中找出要移除或替換的那筆：

```
1. 依舊紀錄的排序值，走到相等鍵群「最左側」可能所在的葉節點
2. 沿葉節點鏈往右逐筆比對：
   ├─ 排序值 > 舊紀錄 → 已走過頭，回報找不到，不做任何事
   ├─ 排序值 = 舊紀錄 → 確認是否為同一筆：
   │    ├─ 同一個物件                           → 是
   │    ├─ word_key 相同且所有欄位完全一致       → 是
   │    └─ 其他（word_key 不同、或任一欄位不同） → 跳過
   └─ 排序值 < 舊紀錄 → 繼續往右
3. 更新時會排除剛插入的新紀錄，避免誤刪
```

因此即使 `a5`、`b1` 的 tier、freq_times、score 完全相同，刪除 `b1` 也只會刪到 `b1`。

---

## B+ Tree 設計

| 項目 | 值 |
|---|---|
| 樹高 | 固定 2 層：Root IndexNode → Internal IndexNode → LeafNode |
| 每個 IndexNode | 最多 5 個子節點、4 個分隔鍵 |
| 葉節點數上限 | 5 × 5 = 25 |
| 葉節點容量 | `max(4, ceil(總筆數 / 25))`，隨資料量自動放大 |
| 葉節點鏈結 | `prev` / `next` 雙向串列 |

- **分隔鍵**：`keys[i-1]` = 第 `i` 個子節點的第一筆紀錄
- **定位方向**：新增時遇到相等分隔鍵往右走（插在相等鍵之後）；查找時往左走，再沿鏈結往右掃，避免相等鍵跨越葉節點時漏找
- **切割**：葉節點超過容量時對半切
- **重新分配**：切割後葉節點只有半滿，數量可能超過 25；超過時依原順序平均重新分配，確保每個葉節點都掛得上索引
- **空葉節點**：刪到空時從鏈結移除

---

## 測試

```bash
npm test                             # 套件隔離單元測試 + 詞彙資料層測試
npm run test:b-plus-tree             # 只跑套件隔離單元測試（不依賴 WordRecord/WordIndexBPlusSystem）
npm run test:word-index              # 基本測試 + 全部策略
npm run test:word-index:failed       # 只列出失敗案例
node tests/word-index/run.js tierScore            # 只跑指定策略
node tests/word-index/run.js tierScore freqTimes  # 可指定多個
```

需要 `package.json` 設定 `"type": "module"`。

### 測試結構

```
tests/word-index/
├── run.js                  測試入口（也會執行 smoke.js）
├── smoke.js                基本測試，也可以單獨執行 node tests/word-index/smoke.js
├── fixtures/               各排序策略的驗收資料：策略定義、輸入、預期結果
├── system/                 系統行為測試：只透過對外 API
├── indexes/b-plus-tree/    B+ Tree 專屬：轉接器、結構測試、刪除定位安全性
└── framework/              參考模型、驗收檢查（執行器在 tests/shared/runner.js，與 tests/b-plus-tree/ 共用）
```

每個排序策略都會跑：**系統行為測試 + 索引結構測試**。

### 涵蓋範圍

| 類別 | 內容 |
|---|---|
| 建構 | 初始排序、空資料、`fromKeyArray` / `toKeyArray` 往返 |
| 新增 | 頭、尾、中間、相等鍵、跨葉節點相等鍵、空樹、切割、超過 25 個葉節點 |
| 編輯 | 位置情境（往前、往後、位置不變、跨 tier、頭尾）；tier 升降 × score 加扣 × freq 增減共 27 種組合；連續編輯、改回原值 |
| 刪除 | 頭、尾、中間、相等鍵前後筆、跨葉節點、全部刪光、刪後重新新增 |
| 刪除定位安全性 | 排序值相同但 word_key 不同、word_key 相同但位置不符、過期副本、三欄位完全相同的雙胞胎、相等鍵跨 3 個以上葉節點 |
| 搜尋 | 一般、相等鍵取最前、跨 tier、環繞、數字查詢 |
| 隨機 | 固定種子的新增、編輯、刪除混合操作，每一步都檢查 |

### 驗收方式

- **參考模型**：以陣列模擬同一套規則，索引的 `toKeyArray` 必須與模型完全一致
- **指定順序**：fixture 中手算的預期順序
- **一致性**：排序正確、鍵集合與主資料一致、所有索引同步
- **結構**：葉節點鏈結、無空葉節點、樹內為最新物件、葉節點數不超過上限
- **調整判斷**：監看是否呼叫 `updateByRecord`，驗證「調整 / 不調整」符合策略

---

## 擴充指南

### 新增或調整測試資料

只需修改 `tests/word-index/fixtures/<策略>.js`，不需動測試流程：

```js
updates: [
  //    分組               情境                key   輸入 patch          是否調整  預期順序
  edit("只改 freq_times", "同 tier 內往後移", "a1", { freq_times: 25 }, true,    "a2 a3 a4 a1 a5 ..."),
],
```

手寫的「是否調整」若與策略的排序欄位矛盾，該案例會直接報 `fixture 矛盾`。

### 新增排序策略

1. 在 `WordIndexBPlusSystem` 建立新的 `BPlusTree` 與比較器，並加入 `_getTree`、`update`、`delete`、`rebuildAllFromWords`
2. 在 `tests/word-index/framework/harness.js` 的 `ALL_TREES` 加入新索引名稱
3. 新增 `tests/word-index/fixtures/<策略>.js`（`strategy.sortFields` 填排序欄位）
4. 在 `tests/word-index/fixtures/index.js` 登記

### 新增索引結構

1. 通用套件實作放在 `src/<結構名稱>/`（頂層，與 `src/b-plus-tree/` 同級），只接受注入的 `comparator`/`identify`/`toKey`，不認識任何物件型別
2. 套件自己的隔離單元測試放在 `tests/<結構名稱>/`，用泛型資料驗證，不依賴 `WordRecord`/`WordIndexBPlusSystem`
3. 在 `WordIndexBPlusSystem` 建樹時改用新結構，並補上對應的 `identify`/`toKey`
4. 詞彙資料層的整合測試放在 `tests/word-index/indexes/<結構名稱>/`，至少提供 `adapter.js`：
   - `watchAdjust(tree, onAdjust)`：監看「需調整位置」的操作
   - `invariants(S, sys)`：結構專屬的一致性檢查
5. 在 `run.js` 指定使用的結構，`system/` 的測試可直接共用

---

## 限制與注意事項

1. **不可直接修改紀錄的欄位**
   索引以紀錄的值定位。若直接改物件（例如 `sys.words.apple.score = 1`），樹中位置不會跟著變，之後編輯或刪除會找不到。請一律使用 `update()`。如需強制，可在 `WordRecord` 建構函式最後加上 `Object.freeze(this)`。

2. **`insert` 不檢查 word_key 是否已存在**
   對已存在的 key 呼叫 `insert`，主資料會被覆蓋，但索引中會同時留有新舊兩筆。已存在的 key 請使用 `update()`。

3. **數字查詢只適用 `freqTimesTree`**
   `search(tree, 數字)` 會轉成 `{ freq_times: 數字 }`；對 tier 系列索引請傳完整物件。

4. **每次新增、刪除都會重建索引層**
   索引層會走訪全部葉節點重建，單次操作為 O(n)。適合中小型資料量；資料量大時需改為局部維護分隔鍵。

5. **樹高固定為 2**
   資料量增加時以放大葉節點容量因應，不會長高。資料量很大時，單一葉節點內的線性掃描成本會上升。

---

## 修正紀錄

| 問題 | 影響 | 修正 |
|---|---|---|
| `fromKeyArray` 未串接葉節點 | 第一個葉節點以外的資料遺失 | 建立葉節點後依序串起 `next` |
| 相等鍵跨越葉節點時定位到右側葉節點 | 編輯殘留舊物件或產生重複；刪除失敗；搜尋跳過第一筆 | 查找改從相等鍵群最左側開始，沿鏈結往右掃描 |
| 葉節點超過 25 個 | 超出部分無索引，插入位置錯亂 | 超過上限時平均重新分配 |
| `delete()` 一律回傳 `true` | 刪除失敗無法得知 | 每棵索引都刪除才回傳 `true` |
| 沒有依 tier → score → freq_times 排序的索引 | tier、score 相同時順序只看加入先後 | 新增 `tierScoreFreqTimesTree`；原本三棵保留，新增、編輯、刪除、重建四棵同步（`_allTrees()`） |
| 只比對排序值與 word_key | 過期副本也會被當成同一筆 | 改為比對所有欄位完全一致 |
