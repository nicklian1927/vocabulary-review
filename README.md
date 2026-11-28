# 單字複習階層與權重機制（JavaScript）

依《單字複習階層與權重機制 規格書 v2》實作的純 JavaScript（ES modules），沒有使用者介面，不依賴任何框架，也不讀取任何檔案。

**管轄範圍**只有學習紀錄（word_key、score、freq_times、tier…）與策略。以下都由介面或流程端處理：

- 讀取策略檔，建立時以 `strategies` 傳入
- 單字的詳細內容：出題只回傳 `word_key`，由介面自行查詢單字內容
- 保存學習紀錄：用 `getLearningState()` 取出，下次用 `loadLearningState(state)` 放回
- 呼叫時機：例如切換學習資源時，先呼叫 `init()` 重設紀錄，再視需要載入新的紀錄

完整的架構圖、流程圖與使用方式見 [docs/GUIDE.md](docs/GUIDE.md)。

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
  state/learningState.js        空白學習紀錄與欄位補齊
  util/time.js                  帶時區的 ISO 8601 時間
public/                         範例靜態檔：單字來源、三個策略檔（由流程端讀取）
tests/                          BDD 情境 1～27 與演算法單元測試
```

## 對外操作

```js
const app = new VocabularyReview({ strategies: [forgettingCurve, newWordSprint, randomTier] });
app.init();                        // 或 app.loadLearningState(saved)
app.addWords(['ideal', 'zebra']);
const q = app.nextQuestion();      // { kind: 'QUESTION', word_key, tier_plan, tier_actual }
app.settle({ word_key: q.word_key, tier_plan: q.tier_plan, result: 'CORRECT' });
const saved = app.getLearningState();
```

| 方法 | 用途 | 規格書 |
| --- | --- | --- |
| `new VocabularyReview({ strategies, ... })` | 傳入策略設定並驗證；必須包含 FORGETTING_CURVE，id 不可重複 | 3.5 |
| `init()` | 把記憶體中的學習紀錄重設為空白紀錄 | |
| `loadLearningState(state)` | 載入一份學習紀錄取代目前的紀錄；格式不正確時拋錯並保留原資料 | |
| `getLearningState()` | 目前的學習紀錄 JSON（副本） | |
| `listStrategies()` | 可選的學習策略 `{ strategy_id, strategy_name, scheduler }[]`，不需要先 init | R-13 |
| `requestStrategySwitch(strategyId)` | 切換策略（配額策略下一輪生效，涉及 RANDOM_TIER 立即生效） | R-13、R-14 |
| `addWords(wordKeys)` | 加入新字的紀錄，回傳實際新增的 word_key | R-03、R-04 |
| `nextQuestion()` | 依策略取出下一個要複習的字，回傳 Question 或 `{ kind: 'NO_WORD' }` | 5.2 |
| `settle({ word_key, tier_plan, result })` | 作答結果 CORRECT / NEUTRAL / WRONG：重新計分、累計次數、調整 Tier 與排序、扣本輪配額 | 5.3 |
| `search(index, query)` | 依索引策略與條件查詢，回傳 word_key[] | R-64 |

其他選項：`clock`、`random`、`processor`（R-72，收到學習紀錄、回傳學習紀錄）、`createIndexRegistry`、`fallback`。

## 測試

```bash
npm install
npm test     # 38 個測試
```

## 實作時補充的細節

- **索引節點存放整筆 WordRecord**：規格寫「節點只存 word_key」。因為紀錄不可變（R-66），直接存紀錄本身效果相同，`remove(舊資料)` 也不必再回 words 查值。
- **`updateWord` 會檢查舊資料**：傳入的 old 與目前紀錄不同時拋出錯誤，避免用過期資料更新而讓索引錯亂。
- **`DecaySweeper` 只更新分數或 Tier 有變的字**：扣 0 分的字（例如已經 0 分）不經過仲介層，結果相同。
- **載入時補齊缺少的欄位**（`normalizeState`）：舊資料或手動編輯過的紀錄缺少欄位也能使用；indexes 與 words 不一致時自動重新排序。傳入與取出的紀錄都是副本。
- **紀錄中的策略不存在時**：改用計分策略並重新開始一輪，不會載入失敗。
- **分數區間有縫隙時**（例如 19.5 分），歸到下限不超過該分數的最高 Tier。
- **`last_decay_sweep_at` 以執行環境的時區寫入**，例如 `2026-11-28T03:15:00+08:00`。
- `tier_freq_times` 是必要索引（選字與遞補使用），自訂 `createIndexRegistry` 時必須包含。
- 資料處理步驟（R-72）目前是不做任何事的預設實作，可用 `processor` 選項替換。
# vocabulary-review
