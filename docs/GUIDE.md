# vocab-review-js 架構與使用指南

## 概覽

vocab-review-js 是單字複習的策略引擎：收到作答結果後，依策略調整單字紀錄，並決定下一個要複習的 word_key。它是純 JavaScript（ES modules），沒有介面，也不讀寫任何檔案或儲存空間。

| 範圍 | 負責的事 |
| --- | --- |
| 函式庫（策略與學習紀錄） | 出題順序、計分、freq_times 累計、Tier 升降、索引排序、每輪配額、每 24 小時的時間扣分 |
| 介面 / 流程端 | 讀取策略檔與單字檔、顯示單字內容、判斷答對 / 持平 / 答錯、保存與載入學習紀錄、決定何時呼叫哪個 method |

函式庫只持有學習紀錄（word_key、score、freq_times、tier）。單字的詳細內容不在管轄範圍內：出題只回傳 word_key，由介面自行查詢。

## 快速開始

流程端先讀取策略檔傳進來，接著重複「出題 → 作答 → 結算」。學習紀錄要保存時，自己取出 JSON。

```js
import { VocabularyReview } from './src/index.js';

// 1. 流程端讀策略檔（函式庫不讀檔）
const files = ['strategy_forgetting_curve.json', 'strategy_new_word_sprint.json', 'strategy_random_tier.json'];
const strategies = await Promise.all(files.map((f) => fetch(f).then((r) => r.json())));
const app = new VocabularyReview({ strategies });

// 2. 初始化紀錄：空白開始，或載入之前保存的紀錄
const saved = loadFromSomewhere();   // 流程端自己決定存在哪裡
if (saved) app.loadLearningState(saved); else app.init();

// 3. 加入要學的字（只需要 word_key）
app.addWords(['ideal', 'zebra']);

// 4. 出題 → 介面顯示單字內容 → 結算
const q = app.nextQuestion();
if (q.kind === 'QUESTION') {
  const content = vocabulary.words[q.record.word_key];   // 介面自己查
  const result = await askUser(content);                 // 'CORRECT' | 'NEUTRAL' | 'WRONG'
  app.settle({ record: q.record, tier_plan: q.tier_plan, result }); // 原樣帶回出題時的紀錄
}

// 5. 保存紀錄
saveToSomewhere(app.getLearningState());
```

`settle` 一定要帶回出題時的 `tier_plan`：本輪配額扣的是計畫的 Tier，不是遞補後的 Tier。

## 對外 API

所有 method 都是同步的。除了 `listStrategies()`，其他 method 都要先呼叫 `init()` 或 `loadLearningState()`，否則會拋出「尚未初始化」。

| method | 用途 | 回傳 |
| --- | --- | --- |
| `new VocabularyReview({ strategies, ... })` | 傳入策略設定並驗證：必須包含 FORGETTING_CURVE，id 不可重複，配額加總要等於 cycle.size | 物件 |
| `init()` | 把記憶體中的學習紀錄重設為空白紀錄 | — |
| `loadLearningState(state)` | 載入一份紀錄取代目前的紀錄；格式不對時拋錯，並保留原本的資料 | — |
| `getLearningState()` | 取出目前的學習紀錄 | LearningState JSON（副本） |
| `listStrategies()` | 可選的學習策略 | `{ strategy_id, strategy_name, scheduler }[]` |
| `activeStrategyId` | 目前使用中的策略（getter） | string |
| `requestStrategySwitch(id)` | 切換策略；配額策略之間下一輪生效，涉及 RANDOM_TIER 時立即生效 | — |
| `listSortStrategies()` | 可選的排序策略，不需要先 init | `{ sort_strategy_id, sort_strategy_name, description }[]` |
| `activeSortStrategyId` | 目前使用的排序策略（getter） | string |
| `switchSortStrategy(id)` | 切換排序策略，立即生效；學習紀錄保留，索引依新策略重建 | — |
| `addWords(wordKeys)` | 加入新字的紀錄；已存在的字略過 | 實際新增的 word_key[] |
| `nextQuestion()` | 依策略取出下一個要複習的字 | `{ kind: 'QUESTION', record, tier_plan, tier_actual }` 或 `{ kind: 'NO_WORD' }`；record 是完整的 WordRecord（不可變） |
| `settle({ record, tier_plan, result })` | 作答結果 CORRECT / NEUTRAL / WRONG，依策略調整紀錄。record 與目前紀錄不一致（已過期）時拋錯，不會更新 | — |
| `search(index, query)` | 依索引與條件查詢，給介面或除錯使用；條件說明見「查詢 search()」 | word_key[]（依排序由左到右） |

建立時的其他選項：`sortStrategyId`、`sortStrategies`、`clock`、`random`、`processor`、`fallback`，說明見「排序策略」與「擴充點與測試」。

## 架構

模組由上往下分層，上層呼叫下層。介面或流程端只和 `VocabularyReview` 互動。

```mermaid
flowchart TB
  UI["介面 / 流程端（函式庫之外）<br/>讀策略檔與單字檔、顯示單字、判斷作答結果、保存與載入學習紀錄、決定呼叫時機"]
  Facade["<b>VocabularyReview</b><br/>src/VocabularyReview.js · 對外入口：驗證策略、組裝模組、提供 API"]

  subgraph S1["出題與結算"]
    Service["WordSelectionService<br/>service/ · 出題與結算的協調者"]
    Selection["selection.js<br/>遞補與選字（最少複習優先）"]
    State["learningState.js<br/>state/ · 空白紀錄、補齊欄位"]
  end

  subgraph S2["學習策略（learning-strategy/）"]
    Manager["StrategyManager<br/>策略組裝、切換、開新的一輪"]
    Schedulers["schedulers.js<br/>配額輪詢 / 隨機 Tier"]
    Scoring["ScoringPolicy<br/>權重、Tier 區間、時間扣分"]
  end

  subgraph S3["Domain：調整紀錄（domain/）"]
    Tier["TierDomain<br/>加減分、新字載入、Tier 搬移"]
    Freq["FrequencyDomain<br/>freq_min / freq_max 維護"]
    Decay["DecaySweeper<br/>每 24 小時全體扣分"]
  end

  subgraph S4["資料（data/，所有寫入都經過這層）"]
    DataAccess["WordDataAccess<br/>讀寫紀錄，索引交給排序策略"]
  end

  subgraph S5["排序策略（二選一）"]
    AvlEngine["AVL_TREE · AvlIndexEngine<br/>word-index/avl/ + tree/avl/"]
    BEngine["B_PLUS_TREE · BPlusTreeIndexEngine<br/>word-index/b-plus-tree/ + tree/b-plus-tree/"]
  end

  UI --> Facade --> S1 --> S2 --> S3 --> S4 --> S5
```

對單字紀錄的修改都透過 `WordDataAccess.updateWord(舊資料, 新資料)`，再由目前的排序策略同步三個索引的排序。紀錄不可變，每次修改都產生新的物件。所有檔案都在 `src/` 下，`src/index.js` 匯出全部模組。

```
src/
  index.js                         匯出所有模組
  VocabularyReview.js              對外入口
  typedefs.js                      資料結構與可抽換介面的 JSDoc
  constants.js                     常數與小工具（TIERS、tierKey…）
  record.js                        WordRecord 共用工具（isSameRecord）
  service/WordSelectionService.js  出題與結算的協調者
  learning-strategy/schedulers.js  出題排程：配額輪詢、RANDOM_TIER
  learning-strategy/ScoringPolicy.js 計分：權重、區間、時間扣分
  learning-strategy/StrategyManager.js 策略組裝與切換
  learning-strategy/config.js      學習策略檔驗證
  selection/selection.js           遞補與選字
  domain/TierDomain.js             新字載入、計分、跨 Tier 搬移
  domain/FrequencyDomain.js        freq_min / freq_max 維護
  domain/DecaySweeper.js           每 24 小時全體扣分
  data/WordDataAccess.js           資料調用層
  sort-strategy/                   排序策略（VocabularyReview 可選擇的項目）
    index.js                       清單：AVL_TREE、B_PLUS_TREE
    AvlIndexEngine.js              AVL_TREE：AVL 單字索引＋仲介層
    BPlusTreeIndexEngine.js        B_PLUS_TREE：以 B+ Tree 單字索引提供三個索引
  word-index/                      單字索引：依欄位排序單字、範圍查詢
    avl/AvlWordIndex.js            三個 AVL 單字索引與 IndexRegistry
    b-plus-tree/                   WordIndexBPlusSystem：主資料＋四棵 B+ Tree
  tree/                            資料結構：通用，不認識單字
    avl/AvlTree.js                 自平衡二元樹
    b-plus-tree/                   B+ Tree（BPlusTree、IndexNode、LeafNode）
  state/learningState.js           空白學習紀錄與欄位補齊
  util/time.js                     帶時區的 ISO 8601 時間
```

## 出題與結算流程

出題時不扣配額，結算時才扣。所以出了題但還沒作答就再次取題，會拿到同一個字。

```mermaid
flowchart TB
  subgraph Q["出題 nextQuestion()"]
    direction TB
    Q1["1. 時間扣分<br/>距上次滿 24 小時：每個字依 Tier 扣分<br/>每天 penalty_per_step，最多 max_penalty"]
    Q2["2. 檢查這一輪<br/>配額用完：有待切換的策略就切換，<br/>否則重新開始一輪"]
    Q3["3. 排程決定 tier_plan<br/>配額輪詢或隨機 Tier<br/>出題時不扣配額"]
    Q4{"4. 遞補得到 tier_actual<br/>從 tier_plan 往下找有字的 Tier"}
    Q5["5. 挑字<br/>該 Tier 中 freq_times 最低的字；<br/>差距過大時只看接近 freq_min 的字"]
    Q6(["回傳 Question<br/>record（完整 WordRecord）、tier_plan、tier_actual"])
    QN(["回傳 NO_WORD"])
    Q1 --> Q2 --> Q3 --> Q4
    Q4 -- 找到 --> Q5 --> Q6
    Q4 -- 全部沒有字 --> QN
  end

  subgraph S["結算 settle()"]
    direction TB
    S1["1. 重新計分<br/>score + 目前 Tier 的權重<br/>限制在 score_bounds 內"]
    S2["2. 累計次數<br/>freq_times + 1<br/>超過 freq_max 時調高 freq_max"]
    S3["3. 判斷 Tier<br/>新分數落在其他 Tier：搬過去，<br/>freq_times 設為新 Tier 的 freq_min − 1"]
    S4["4. 寫入並重新排序<br/>updateWord 依排序策略同步三個索引<br/>舊 Tier 變空時 freq_min / freq_max 歸零"]
    S5["5. 扣配額<br/>扣 tier_plan 的本輪配額<br/>RANDOM_TIER 不扣"]
    S6(["紀錄已更新<br/>需要保存時呼叫 getLearningState()"])
    S1 --> S2 --> S3 --> S4 --> S5 --> S6
  end

  Q6 -. 介面顯示單字、判斷作答結果 .-> S1
  S6 -. 下一題 .-> Q1
```

虛線是介面的工作：顯示單字、判斷結果，再把 record、tier_plan、result 傳給 `settle()`。`settle()` 用 record 比對目前的紀錄，不一致（例如出題後又跨過 24 小時被扣分）就拋錯，不會用過期的資料計分。

## 策略

策略決定兩件事：每題從哪一個 Tier 取字（排程），以及作答後怎麼加減分（計分）。策略檔放在 `public/`，由流程端讀取後傳入。

| 策略 | scheduler | 每輪配額（Tier 1–5，共 20 題） | 計分 |
| --- | --- | --- | --- |
| FORGETTING_CURVE 標準遺忘曲線型（預設） | QUOTA_ROUND_ROBIN | 7 / 5 / 5 / 2 / 1 | 自己的權重 |
| NEW_WORD_SPRINT 新字衝刺／擴充詞彙型 | QUOTA_ROUND_ROBIN | 5 / 4 / 7 / 3 / 1 | 自己的權重 |
| RANDOM_TIER 隨機階層型 | RANDOM_TIER | 每題隨機 1–5，不扣配額 | 沿用上一個配額策略 |

**策略檔欄位**（配額策略）

- `score_bounds`：分數上下限，例如 0–100
- `new_item_defaults`：新字的起始 Tier 與分數，例如 Tier 3、45 分
- `cycle.size`、`cycle.tier_quotas`：一輪題數與各 Tier 配額，配額加總必須等於 size
- `anti_skew`：防偏移。同一 Tier 的 freq_max − freq_min ≥ `diff_threshold` 時，只從 freq_times ≤ freq_min + `min_plus_offset` 的字裡挑
- `tiers.<1–5>`：每個 Tier 的 `score_range`、作答權重 `weights`（CORRECT / WRONG / NEUTRAL）、時間扣分 `time_decay`（每天扣 `penalty_per_step`，最多 `max_penalty`）

**切換規則**

- 配額策略 → 配額策略：記成 `pending_strategy_id`，等本輪結束才生效
- 涉及 RANDOM_TIER：立即生效
- 切到新的計分策略，且分數區間不同時：全部字依新區間重新判定 Tier
- 紀錄裡的策略 id 不存在：改用計分策略，並重新開始一輪

## 排序策略

學習策略決定「從哪個 Tier 取字、怎麼計分」，排序策略決定「同一個 Tier 裡的字怎麼排」，兩者一起決定下一個字。建立物件時用 `sortStrategyId` 選擇，之後可以用 `switchSortStrategy()` 切換。

```js
const app = new VocabularyReview({ strategies, sortStrategyId: 'B_PLUS_TREE' });
app.listSortStrategies();           // 給畫面列出選項
app.switchSortStrategy('AVL_TREE'); // 使用者選擇後切換，立即生效
```

| 排序策略 | 底層 | 同分時的順序 |
| --- | --- | --- |
| `AVL_TREE`（預設） | `word-index/avl/` + `tree/avl/` | 依 freq_times、word_key，順序唯一 |
| `B_PLUS_TREE` | `word-index/b-plus-tree/` + `tree/b-plus-tree/` | 依加入（或移入）的先後；排序欄位沒變的更新留在原位 |

- 兩者查詢到的字相同，只有同分的字順序不同，所以可能挑到不同的字。例如 bread、apple 同在 Tier 2 且 freq_times 相同：AVL 挑 apple，B+ Tree 挑先加入的 bread
- 切換時學習紀錄保留。新策略能接受目前的順序就沿用（AVL → B+ Tree 時同分的字維持原順序），否則重新排序
- 排序策略是物件的設定，不寫進學習紀錄，`init()` 也不會重設。介面要記住使用者的選擇時自行保存
- B_PLUS_TREE 的三個索引分別使用 word-index 的 `freqTimesTree`、`tierFreqTimesTree`、`tierScoreFreqTimesTree`，排序欄位與 AVL 相同

## 查詢 search()

`search(index, query)` 依指定索引的排序，回傳符合條件的 `word_key` 陣列，由左到右（由小到大）排列。沒有符合的字時回傳空陣列 `[]`。陣列只有 word_key；要看分數或次數，從 `getLearningState().words[word_key]` 取。

### 每個索引能用的條件

條件都是**範圍**形式，`min` 和 `max` 都**包含邊界**；省略就是不限制。

| index | 排序 | 必填 | 範圍條件 | 共通 |
| --- | --- | --- | --- | --- |
| `freq_times` | freq_times | — | `minFreq`、`maxFreq` | `limit` |
| `tier_freq_times` | tier → freq_times | `tier` | `minFreq`、`maxFreq` | `limit` |
| `tier_score_freq_times` | tier → score → freq_times | `tier` | `minScore`、`maxScore` | `limit` |

- **不設 `limit`**：回傳範圍內的**所有**字
- **設了 `limit: N`**：從最左邊開始，只回傳前 N 筆；範圍內不足 N 筆就全部回傳；`limit: 0` 回傳 `[]`
- 每個索引只能用自己的範圍條件：`tier_freq_times` 不能篩分數，`tier_score_freq_times` 不能篩次數
- 認不得的條件目前會被**忽略**，不會報錯。例如寫成 `{ tier: 2, freq_times: 10 }`，`freq_times` 會被忽略，回傳 Tier 2 的全部字

### 範例

```js
// Tier 2 的全部字，依 freq_times 由少到多
app.search('tier_freq_times', { tier: 2 });

// Tier 2 中 freq_times 剛好是 10 的所有字（min = max）
app.search('tier_freq_times', { tier: 2, minFreq: 10, maxFreq: 10 });

// 同上，只取最左邊一筆
app.search('tier_freq_times', { tier: 2, minFreq: 10, maxFreq: 10, limit: 1 });

// Tier 2 中分數 ≤ 30 的所有字，依 score → freq_times 排列
app.search('tier_score_freq_times', { tier: 2, maxScore: 30 });

// Tier 2 中分數在 20～30 之間的前 3 筆
app.search('tier_score_freq_times', { tier: 2, minScore: 20, maxScore: 30, limit: 3 });

// 全部字中複習次數 ≤ 5 的字（不分 Tier）
app.search('freq_times', { maxFreq: 5 });
```

### 搜尋怎麼進行

搜尋不會從頭掃到尾：先沿著樹往下找到範圍的**起點**，再往右一筆一筆取，超出範圍或取滿 `limit` 就停。

```mermaid
flowchart LR
  A["組出起點<br/>例：tier 2、freq_times ≥ minFreq"] --> B["沿樹往下定位<br/>第一筆 ≥ 起點的紀錄"]
  B --> C{"這筆還在範圍內？<br/>tier 相同、≤ max"}
  C -- 是 --> D["放進結果"]
  D --> E{"取滿 limit？"}
  E -- 否 --> F["往右取下一筆"] --> C
  E -- 是 --> G(["回傳結果"])
  C -- 否 --> G
```

| 步驟 | AVL_TREE | B_PLUS_TREE |
| --- | --- | --- |
| 定位起點 | 從根節點往下，找到第一個符合「≥ 起點」的節點 | Root → Internal → Leaf，用分隔鍵走到相等鍵群最左側的葉節點，再找第一筆 ≥ 起點 |
| 往右取下一筆 | 中序走訪（左 → 中 → 右） | 在葉節點內往右，到底就沿 `next` 走到下一個葉節點 |
| 全部都比起點小 | 沒有起點，回傳 `[]` | `search` 會環繞回第一筆（`wrapped: true`），這裡視為沒有結果，回傳 `[]` |

### 同分時誰在左邊

範圍內排序欄位全部相同的字，左右順序由排序策略決定，所以 `limit: 1` 在兩種排序策略下可能取到不同的字：

- **AVL_TREE**：再比 word_key，字元碼小的在左
- **B_PLUS_TREE**：先加入（或先移入這個位置）的在左

## 學習紀錄

學習紀錄只存在記憶體。傳入和取出的都是副本，流程端修改它不會影響內部資料。

```json
{
  "schema_version": 1,
  "cycle_state": {
    "active_strategy_id": "FORGETTING_CURVE",
    "pending_strategy_id": null,
    "scoring_strategy_id": "FORGETTING_CURVE",
    "cycle_size": 20,
    "remaining_quotas": { "1": 7, "2": 5, "3": 5, "4": 2, "5": 1 },
    "last_decay_sweep_at": "2026-11-28T03:15:00+08:00"
  },
  "tiers": {
    "tier-3": { "tier": 3, "freq_min": 0, "freq_max": 1, "words": {} }
  },
  "words": {
    "ideal": { "word_key": "ideal", "tier": 3, "score": 52, "freq_times": 1 }
  },
  "indexes": {
    "freq_times": ["ideal"],
    "tier_freq_times": ["ideal"],
    "tier_score_freq_times": ["ideal"]
  }
}
```

| 欄位 | 意思 |
| --- | --- |
| `cycle_state` | 使用中的策略、等待切換的策略、計分策略、本輪剩餘配額、上次時間扣分的時間 |
| `tiers` | 每個 Tier 的 freq_min / freq_max，給防偏移使用（範例只列出 tier-3，實際會有 tier-1 到 tier-5） |
| `words` | 每個字的 tier、score、freq_times |
| `indexes` | 三個索引的排序結果。載入時若與 words 不一致，會自動重新排序 |

缺少的欄位會在載入時補齊（`normalizeState`）。至少要有 `cycle_state` 和 `tiers`，否則 `loadLearningState` 會拋錯。

**流程端的責任**

- 保存：在適當時機呼叫 `getLearningState()`，存到 localStorage、檔案或後端。函式庫不會自動存檔
- 切換學習資源：先呼叫 `init()` 清空暫存的紀錄，再視需要用 `loadLearningState()` 載入該資源的紀錄，避免共用或誤用
- 出題會改變紀錄：`nextQuestion()` 可能觸發時間扣分、開新的一輪，或調高 freq_min，所以出題後的紀錄也值得保存

## 擴充點與測試

建立 `VocabularyReview` 時，可以用下列選項替換預設實作。介面的型別定義寫在 `src/typedefs.js`。

| 選項 | 預設 | 用途 |
| --- | --- | --- |
| `clock` | 系統時間 | 時間扣分與測試用的假時鐘 |
| `random` | Math.random | RANDOM_TIER 取 Tier |
| `processor` | 不做任何事 | 載入紀錄時的資料處理（R-72）：收到 LearningState，回傳 LearningState |
| `sortStrategyId` | AVL_TREE | 一開始使用的排序策略 |
| `sortStrategies` | AVL_TREE、B_PLUS_TREE | 可選的排序策略；每個提供 `createEngine()` 回傳 IndexEngine，必須包含 `tier_freq_times` 索引 |
| `fallback` | DescendingRestartFallback | 計畫的 Tier 沒有字時，怎麼遞補 |

要新增一種排程方式，在 `StrategyRegistry.registerScheduler()` 註冊新的 scheduler，並實作 `nextTierPlan`、`onAnswered`、`isCycleEnd`、`startNewCycle`。只調整權重或配額的話，新增一個策略檔就好。

**測試**：`npm test` 會跑全部：vitest 68 個，加上 b-plus-tree 與 word-index 自己的測試。

- `tests/review/scenarios.test.js`：規格書的 BDD 情境，以及學習紀錄與策略清單的情境
- `tests/review/units.test.js`：輪詢序列、遞補、策略檔驗證等演算法
- `tests/tree/avl/`、`tests/word-index/avl/`：AVL 樹與 AVL 單字索引（規格書情境 24～27）
- `tests/review/helpers.js`：假時鐘、固定亂數、`makeState()` 組合測試用的紀錄；情境 1～17 會在兩種排序策略下各跑一次
- `tests/tree/b-plus-tree/`、`tests/word-index/b-plus-tree/`：B+ Tree 與 B+ Tree 單字索引的測試，`npm run test:b-plus-tree`、`npm run test:word-index` 可單獨執行；兩者共用 `tests/shared/runner.js`，word-index 的 `smoke.js` 也會一起執行
