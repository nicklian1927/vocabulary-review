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
  constants.js                  常數與小工具（TIERS、tierKey…）
  record.js                     WordRecord 共用工具（isSameRecord）
  service/WordSelectionService.js  出題與結算的協調者（5.2、5.3）
  learning-strategy/schedulers.js     出題排程：平滑加權輪詢、RANDOM_TIER（R-10～R-13、6.1）
  learning-strategy/ScoringPolicy.js  計分：權重、區間、收回扣分（R-01、R-02、R-40、R-52）
  learning-strategy/StrategyManager.js 策略組裝與切換（R-13～R-16、5.8）
  learning-strategy/config.js         學習策略檔驗證（3.5）
  selection/selection.js        遞補與選字（R-20～R-22、R-30～R-32、6.2、6.3）
  domain/TierDomain.js          新字載入、計分、跨 Tier 搬移（R-03、R-40～R-42、R-16）
  domain/FrequencyDomain.js     freq_min / freq_max 維護（R-32～R-35）
  domain/DecaySweeper.js        每 24 小時全體收回（R-50～R-53、6.5）
  data/WordDataAccess.js        資料調用層，索引交給排序策略維護（R-61～R-67、4.5）
  sort-strategy/                排序策略（VocabularyReview 可選擇的項目）
    index.js                    清單：AVL_TREE、B_PLUS_TREE
    AvlIndexEngine.js           AVL_TREE：AVL 單字索引＋仲介層 IndexMediator
    BPlusTreeIndexEngine.js     B_PLUS_TREE：以 B+ Tree 單字索引提供三個索引
  word-index/                   單字索引：依欄位排序單字、範圍查詢（入口 index.js）
    avl/AvlWordIndex.js         三個 AVL 單字索引與 IndexRegistry（3.4、6.4）
    b-plus-tree/                WordIndexBPlusSystem：主資料＋四棵 B+ Tree（見該資料夾的 README）
  tree/                         資料結構：通用，不認識單字（入口 index.js）
    avl/AvlTree.js              自平衡二元樹（3.6）
    b-plus-tree/                B+ Tree（見該資料夾的 README）
  state/learningState.js        空白學習紀錄與欄位補齊
  util/time.js                  帶時區的 ISO 8601 時間
public/                         範例靜態檔：單字來源、三個策略檔（由流程端讀取）
tests/
  review/                       主程式測試（vitest）：BDD 情境、學習紀錄、排序策略、演算法單元測試
  tree/avl/                     AVL 樹測試（vitest）
  tree/b-plus-tree/             B+ Tree 隔離測試
  word-index/avl/               AVL 單字索引測試，規格書情境 24～27（vitest）
  word-index/b-plus-tree/       B+ Tree 單字索引測試（含 smoke.js 基本測試）
  shared/runner.js              B+ Tree 兩組測試共用的執行器

src/ 下的 tree/ 與 word-index/ 以第二層資料夾區分策略（avl/、b-plus-tree/）；
兩種策略共用的檔案放在該類型的 shared/（目前沒有），全專案共用的放在 src/ 第一層（例如 record.js）。
```

## 對外操作

```js
const app = new VocabularyReview({ strategies: [forgettingCurve, newWordSprint, randomTier] });
app.init();                        // 或 app.loadLearningState(saved)
app.addWords(['ideal', 'zebra']);
const q = app.nextQuestion();      // { kind: 'QUESTION', record, tier_plan, tier_actual }
app.settle({ record: q.record, tier_plan: q.tier_plan, result: 'CORRECT' });
const saved = app.getLearningState();
```

| 方法 | 用途 | 規格書 |
| --- | --- | --- |
| `new VocabularyReview({ strategies, ... })` | 傳入策略設定並驗證；必須包含 FORGETTING_CURVE，id 不可重複 | 3.5 |
| `init()` | 把記憶體中的學習紀錄重設為空白紀錄 | |
| `loadLearningState(state)` | 載入一份學習紀錄取代目前的紀錄；格式不正確時拋錯並保留原資料 | |
| `getLearningState()` | 目前的學習紀錄 JSON（副本） | |
| `listStrategies()` | 可選的學習策略 `{ strategy_id, strategy_name, scheduler }[]`，不需要先 init | R-13 |
| `requestStrategySwitch(strategyId)` | 切換策略（本輪還沒作答或涉及 RANDOM_TIER 立即生效；配額策略之間且本輪已開始作答則下一輪生效） | R-13、R-14 |
| `listSortStrategies()` | 可選的排序策略 `{ sort_strategy_id, sort_strategy_name, description }[]`，不需要先 init | |
| `activeSortStrategyId` | 目前使用的排序策略 | |
| `switchSortStrategy(sortStrategyId)` | 切換排序策略，立即生效；學習紀錄保留，索引依新策略重建 | |
| `addWords(wordKeys)` | 加入新字的紀錄，回傳實際新增的 word_key | R-03、R-04 |
| `nextQuestion()` | 依策略取出下一個要複習的字，回傳 Question 或 `{ kind: 'NO_WORD' }` | 5.2 |
| `settle({ record, tier_plan, result })` | 作答結果 CORRECT / NEUTRAL / WRONG：重新計分、累計次數、調整 Tier 與排序、扣本輪配額。record 是出題時拿到的 WordRecord，與目前紀錄不一致時拋錯 | 5.3 |
| `search(index, query)` | 依索引策略與條件查詢，回傳 word_key[] | R-64 |

其他選項：`sortStrategyId`（預設 AVL_TREE）、`sortStrategies`（自訂排序策略清單）、`clock`、`random`、`processor`（R-72，收到學習紀錄、回傳學習紀錄）、`fallback`。

### 排序策略

學習策略決定「從哪個 Tier 取字、怎麼計分」，排序策略決定「同一個 Tier 裡的字怎麼排」，兩者一起決定下一個字。

| 排序策略 | 底層 | 同分時的順序 |
| --- | --- | --- |
| `AVL_TREE`（預設） | `word-index/avl/` + `tree/avl/` | 依 freq_times、word_key，順序唯一 |
| `B_PLUS_TREE` | `word-index/b-plus-tree/` + `tree/b-plus-tree/` | 依加入（或移入）的先後；排序欄位沒變的更新留在原位 |

兩者查詢到的字相同，只有同分的字順序可能不同，所以可能挑到不同的字。排序策略是物件的設定，不寫進學習紀錄，`init()` 也不會重設；介面要記住使用者的選擇時自行保存。切換時新策略能接受目前的順序就沿用（AVL → B+ Tree 時同分的字維持原順序），否則重新排序。

## 測試

```bash
npm install
npm test                  # 全部：vitest 68 個＋b-plus-tree＋word-index
npm run test:review       # 只跑 vitest（策略與學習紀錄）
npm run test:b-plus-tree  # 只跑 B+ Tree 套件測試
npm run test:word-index   # 只跑 word-index 測試
npm run format            # 用 Prettier 統一程式碼風格（設定在 .prettierrc.json）
npm run format:check      # 只檢查不修改
```

## 實作時補充的細節

- **索引節點存放整筆 WordRecord**：規格寫「節點只存 word_key」。因為紀錄不可變（R-66），直接存紀錄本身效果相同，`remove(舊資料)` 也不必再回 words 查值。
- **`updateWord` 會檢查舊資料**：傳入的 old 與目前紀錄不同時拋出錯誤，避免用過期資料更新而讓索引錯亂。
- **`DecaySweeper` 只更新分數或 Tier 有變的字**：扣 0 分的字（例如已經 0 分）不經過仲介層，結果相同。
- **載入時補齊缺少的欄位**（`normalizeState`）：舊資料或手動編輯過的紀錄缺少欄位也能使用；學習紀錄不保存索引，每次載入都依 words 重新排序。傳入與取出的紀錄都是副本。
- **紀錄中的策略不存在時**：改用計分策略並重新開始一輪，不會載入失敗。
- **分數區間有縫隙時**（例如 19.5 分），歸到下限不超過該分數的最高 Tier。
- **`last_decay_sweep_at` 以執行環境的時區寫入**，例如 `2026-11-28T03:15:00+08:00`。
- `tier_freq_times` 是必要索引（選字與遞補使用），自訂排序策略時必須提供。
- B_PLUS_TREE 的 `tier_score_freq_times` 使用 word-index 的 `tierScoreFreqTimesTree`（tier → score → freq_times），排序欄位與 AVL 相同。
- 資料處理步驟（R-72）目前是不做任何事的預設實作，可用 `processor` 選項替換。
# vocabulary-review
