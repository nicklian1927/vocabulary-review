# 單字複習階層與權重機制（JavaScript）

依《單字複習階層與權重機制 規格書 v2》實作的純 JavaScript（ES modules），沒有使用者介面，不依賴任何框架。瀏覽器可直接以 `<script type="module">` 載入；外部資源（localStorage、檔案讀取、時間、亂數、下載）都能注入替換。

## 目錄

```
src/
  index.js                      匯出所有模組
  VocabularyReview.js           對外入口，組裝所有模組（規格書 4.3、5.1）
  typedefs.js                   資料結構與可抽換介面的 JSDoc 說明
  types.js                      常數與小工具（TIERS、tierKey…）
  service/WordSelectionService.js  出題與結算的協調者（5.2、5.3）
  strategy/schedulers.js        出題排程：平滑加權輪詢、RANDOM_TIER（R-10～R-13、6.1）
  strategy/ScoringPolicy.js     計分：權重、區間、收回扣分（R-01、R-02、R-40、R-52）
  strategy/StrategyManager.js   策略組裝與切換（R-13～R-16、5.8）
  strategy/config.js            策略檔驗證（3.5）
  selection/selection.js        遞補與選字（R-20～R-22、R-30～R-32、6.2、6.3）
  domain/TierDomain.js          新字載入、計分、跨 Tier 搬移（R-03、R-40～R-42、R-16）
  domain/FrequencyDomain.js     freq_min / freq_max 維護（R-32～R-35）
  domain/DecaySweeper.js        每 24 小時全體收回（R-50～R-53、6.5）
  data/AvlTree.js               自平衡二元樹（3.6）
  data/indexes.js               三個索引策略與 IndexRegistry（3.4、6.4）
  data/WordDataAccess.js        資料調用層與仲介層 IndexMediator（R-61～R-67、4.5）
  state/learningState.js        localStorage、相對路徑檔案、載入順序、清除、匯出（R-70～R-76）
  util/time.js                  帶時區的 ISO 8601 時間
public/                         網站根目錄要放的靜態檔：單字來源、三個策略檔、learning_state/ 初始樣板
tests/                          BDD 情境 1～27 與演算法單元測試
```

## 對外操作

`VocabularyReview` 提供以下方法，呼叫的時機與方式由網站自行決定：

| 方法 | 用途 | 規格書 |
| --- | --- | --- |
| `init(vocabularySource)` | 依 localStorage → `learning_state/{key}` → 初始樣板的順序載入 | R-70～R-74 |
| `addWords(wordKeys)` | 加入新字，回傳實際新增的 word_key | R-03、R-04 |
| `nextQuestion()` | 出題，回傳 Question 或 `{ kind: 'NO_WORD' }` | 5.2 |
| `settle({ word_key, tier_plan, result })` | 結算作答，result 為 CORRECT / WRONG / NEUTRAL | 5.3 |
| `requestStrategySwitch(strategyId)` | 切換策略 | R-13、R-14 |
| `clearLearningState(key?)` | 只清除指定 key，清的是目前的 key 時會重新載入 | R-75 |
| `exportLearningState(key?)` | 下載學習紀錄，檔名 = key | R-76 |
| `search(index, query)` | 依索引策略與條件查詢，回傳 word_key[] | R-64 |

`init` 之後可讀取 `key`、`loadSource`、`vocabulary`、`activeStrategyId`，以及 `snapshot()`（目前 learning_state 的副本）。

## 測試

```bash
npm install
npm test     # 35 個測試
```

## 實作時補充的細節

- **索引節點存放整筆 WordRecord**：規格寫「節點只存 word_key」。因為紀錄不可變（R-66），直接存紀錄本身效果相同，`remove(舊資料)` 也不必再回 words 查值。
- **`updateWord` 會檢查舊資料**：傳入的 old 與目前紀錄不同時拋出錯誤，避免用過期資料更新而讓索引錯亂。
- **`DecaySweeper` 只更新分數或 Tier 有變的字**：扣 0 分的字（例如已經 0 分）不經過仲介層，結果相同。
- **載入時補齊缺少的欄位**（`normalizeState`）：舊資料或手動編輯過的檔案缺少欄位也能使用；indexes 與 words 不一致時自動重新排序。
- **分數區間有縫隙時**（例如 19.5 分），歸到下限不超過該分數的最高 Tier。
- **`last_decay_sweep_at` 以執行環境的時區寫入**，例如 `2026-11-28T03:15:00+08:00`。
- `tier_freq_times` 是必要索引（選字與遞補使用），自訂 `createIndexRegistry` 時必須包含。
- 資料處理步驟（R-72）目前是不做任何事的預設實作，可用 `processor` 選項替換。
# vocabulary-review
