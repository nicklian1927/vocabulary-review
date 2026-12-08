# studio-shared：學習頁面共用框架

所有學習頁面共用的版面、流程與樣式。學習頁面只需要提供「內容模組」與自己的主題。共用框架有兩種：

| 框架 | 用途 | 目前的頁面 |
| --- | --- | --- |
| `ui/studio-shell.js` → `createStudio()` | **作答型**：出題、作答、學習紀錄、學習策略 | `vocabulary-studio/`（單字）、`vocabulary-dictation/`（單字聽寫）、`toeic-studio/`（多益聽力） |
| `ui/reader-shell.js` → `createReaderStudio()` | **閱讀型**：不作答、沒有學習紀錄，只有內容與離線保存 | `article-studio/`（英文文章） |

```
studio-shared/
  core/                     與畫面無關的流程
    storage.js              依學習主題分類的 localStorage（studio:<主題>:record|offline:…）、清除目前主題
    fetch.js                讀取 JSON、離線快取（studio:<主題>:offline:<網址>）、下載
    site-config.js          頁面 config.json、manifest 檔案清單、策略檔、學習紀錄檔路徑
    content-loader.js       讀取內容檔並交給內容模組的 parse()（同一檔案只下載一次）
    learning-record.js      學習紀錄的 localStorage 保存 / 載入 / 匯出 / 清除
    offline-preload.js      預載全部（離線用）
    review-session.js       ReviewSession：包裝學習策略函式庫（出題、作答、輪次、策略切換、保存）
  ui/
    studio-shell.js         createStudio()：作答型（頁首工具列、設定列、統計、卡片外框、作答按鈕、滑動、鍵盤）
    reader-shell.js         createReaderStudio()：閱讀型（離線保存本篇 / 全部、清除、檔案選單、朗讀語音）
    speech-sequence.js      依序朗讀（全文、題組、選項）、停止、標示朗讀中的項目
    swipe.js / tts.js / dom.js（含 clickableWordsHtml：單字可點擊發音）
  styles/
    studio.css              入口（依序引入下面四個檔案）
    tokens.css              設計 token（顏色、圓角、寬度…），所有共用樣式只用這些變數
    base.css                reset、頁面、按鈕
    layout.css              頁首、面板、設定列、題目區
    components.css          選單、徽章、統計、卡片外框、清單項目（item-card）、空狀態、JSON 預覽
```

## 新增一個學習頁面

```
grammar-studio/
  index.html            引用 ../studio-shared/styles/studio.css、自己的 theme.css 與內容樣式
  main.js               createStudio({ content: grammarContent, root })
  content/grammar.js    內容模組
  styles/theme.css      [data-theme="grammar"] { --accent: …; } 覆寫需要的 token
  styles/grammar-card.css
  config.json / template.json / 策略檔
```

```js
// main.js
import { createStudio } from '../studio-shared/ui/studio-shell.js';
import { grammarContent } from './content/grammar.js';
createStudio({ content: grammarContent, root: document.getElementById('app') });
```

共用框架負責：內容檔清單與下拉選單、分區選單、學習紀錄（localStorage → learning_state 檔 → 樣板）、學習策略 / 排序策略、本輪進度、Tier 統計、下載 / 重新讀取 / 清除全部、離線保存（本檔 / 全部）、卡片外框與滑動、作答按鈕、←/A 不熟悉、→/D 熟悉。

## 內容模組介面

```js
export const grammarContent = {
  id: 'grammar',                       // 也是 localStorage 的主題：studio:grammar:*（上線後不要更改）
  theme: 'grammar',                    // <body data-theme="…">，對應 theme.css 的選擇器
  title: '文法複習 Studio',            // 頁首標題
  documentTitle: '文法複習 Studio',    // 瀏覽器分頁標題（可省略）
  labels: { topic: '文法', item: '句型', file: '文法檔' }, // 畫面文字用的名稱；topic 用於「清除全部文法紀錄」
  speechLang: 'en-US',                 // 發音語言（可省略）

  /**
   * 解析內容檔：items 的 key 就是學習紀錄的 word_key。
   * sections（可省略）：把檔案分成幾個練習分區（例如多益的 Part 1～4），框架會顯示分區選單，
   * 每個分區各自一份學習紀錄（localStorage：<檔名>__<分區 id>、紀錄檔：<檔名>__<分區 id>_learning_state.json）
   */
  parse(json) { return { title, description, items: { [key]: entry }, sections: [{ id, label, itemKeys }] }; },

  /** 狀態訊息中顯示的名稱（可省略，預設用 key） */
  itemText(entry, key) { return entry?.title || key; },

  /**
   * 建立畫面：ctx = { defaults, setStatus, speak(text, rate, { onEnd }), stopSpeaking(), answer(result), rerender() }
   *   defaults：config.json 的 defaults（內容自己的預設開關）
   *   answer(result)：customActions 時用它交回作答結果（'CORRECT' | 'NEUTRAL' | 'WRONG'）
   *   rerender()：內容狀態改變後呼叫，重畫卡片與開關按鈕
   */
  createView(ctx) {
    return {
      toolbarButtons: [{ render: () => ({ label, active }), onClick: () => '狀態訊息（可省略）' }],
      resetForQuestion() {},                       // 換題時重設單題狀態
      renderCard(entry, key) { return '<div>…</div>'; }, // 卡片內容（外框、Tier、本輪進度由框架提供）
      bindCard(cardEl, entry, key) {},             // 綁定卡片內的事件（點擊請用 dom.js 的 onTapInsideCard，避免觸發滑動）
      knownResult() { return 'CORRECT'; },         // 「熟悉」的結果，可依狀態改為 'NEUTRAL'（可省略）
      knownLabel() { return '熟悉（滑右） ➡️'; },   // 可省略
      onKey(e, entry, key) { return false; },      // 內容自己的按鍵；處理了回傳 true（可省略）
      swipeIgnoreSelector: '.speak-word',          // 這些元素上按下不觸發滑動（可省略）
      customActions: false, // true：不顯示滑動 / 熟悉 / 不熟悉，作答由卡片內容自己處理並呼叫 ctx.answer()（例：多益）
      // 自訂題目區（可省略，例：vocabulary-dictation 的輸入學習模式）：active() 為 true 時題目區整個交給內容模組，
      // 不使用學習策略出題、不顯示 Tier / 滑動 / 作答按鈕，框架的按鍵也交給 stage.onKey（焦點在輸入框時不會呼叫）
      stage: {
        active() { return false; },
        render(arenaEl, scope) {},  // scope = { key, path, section, title, items, itemKeys }；key 是檔名（+分區），可當 localStorage 名稱
        onKey(e) {},
        onStorageCleared() {},      // 「清除全部紀錄」之後，清掉記憶體中的資料
      },
    };
  },
};
```

## 閱讀型內容模組介面（createReaderStudio）

閱讀型頁面不作答、沒有學習紀錄；框架負責檔案清單與選單、離線保存（本篇 / 全部，已保存的在選單標 ✓）、清除該主題的離線資料、朗讀語音選擇（存在 `studio:<id>:pref:voice`）。

```js
export const articleContent = {
  id: 'article', theme: 'article', title: '英文文章閱讀 Studio',
  labels: { topic: '文章', file: '文章' },
  speechLang: 'en-US',
  parse(json) { return { title, ...任何內容需要的資料 }; },
  /** ctx = { defaults, setStatus, speak(text, rate, { onEnd }), stopSpeaking(), rerender() } */
  createView(ctx) {
    return {
      toolbarButtons: [{ render: () => ({ label, active }), onClick: () => '狀態訊息' }], // 可省略
      reset() {},               // 切換檔案時（例如停止朗讀）
      render(data) { return '<div>…</div>'; }, // 必須只有一個根元素
      bind(rootEl, data) {},    // 綁定事件（rootEl 每次 render 都是新的）
      onKey(e, data) { return false; },        // 可省略
    };
  },
};
```

## localStorage 依主題分類

每個內容模組的 `id` 就是 localStorage 的主題，`createStudio()` 啟動時呼叫 `configureStorage(content.id)`：

| key | 內容 |
| --- | --- |
| `studio:<id>:record:<檔名>` | 學習紀錄 |
| `studio:<id>:offline:<網址>` | 離線快取 |
| `studio:<id>:pref:<名稱>` | 偏好設定 |
| `studio:<id>:dictation:<檔名>` | 單字聽寫的輪次與結果（vocabulary-dictation） |

- 「🗑 清除全部<主題>紀錄」只移除 `studio:<id>:*`，其他學習主題與其他資料不受影響（不使用 `localStorage.clear()`）。
- 共用框架的程式一律透過 `core/storage.js` 讀寫 localStorage，不直接使用 `window.localStorage`。
- `id` 決定資料存放的位置，**上線後不要更改**；新主題請用新的 `id`。
- `migrateLegacyStorage: true` 只給單字頁面使用：把分類之前的舊資料搬進 `studio:vocabulary:*`。新主題不需要設定。

## 主題與樣式

- 共用樣式只使用 `tokens.css` 的變數；要改所有頁面的風格，改 `tokens.css`。
- 單一頁面的風格寫在自己的 `styles/theme.css`：`[data-theme="<theme>"] { --accent: …; --tier-badge-bg: …; }`，只影響該頁面。
- 內容專用的樣式（例如單字卡片的 `.word-main`）放在頁面自己的 CSS，顏色也用該頁面 theme.css 定義的變數。
- 卡片內可直接使用共用元件：`.section-block`、`.section-header-row`、`.section-title`、`.item-list`、`.item-card`、`.item-en`、`.item-zh`、`.mini-play`、`.rate-group`、`.speak-word`。

## config.json（每個頁面一份）

| 欄位 | 用途 |
| --- | --- |
| `content` | 內容檔來源：`baseUrl`（或 `folderName`）、`manifestFile`（預設 `manifest.json`）；舊的 `vocab` 也接受 |
| `defaults` | 原樣交給內容模組的 `createView({ defaults })` |
| `learningRecord.folder` | 學習紀錄檔所在的資料夾（相對於內容檔），預設 `learning_state`；舊的 `reviewFolder` 也接受 |
| `learningRecord.templateFile` | 初始學習紀錄樣板，預設 `./template.json` |
| `strategies` | 學習策略：檔案路徑或直接寫設定物件 |
| `sortStrategyId` | 預設排序策略（`AVL_TREE` 或 `B_PLUS_TREE`） |
