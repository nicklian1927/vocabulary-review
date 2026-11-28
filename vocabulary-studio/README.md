# vocabulary_studio

單字複習介面。出題、計分、Tier 由專案的學習策略函式庫（`../src`）負責，介面負責單字內容、操作與學習紀錄的保存。

## 開啟方式（開發）

介面以相對路徑載入函式庫（`../../src/index.js`），所以要從**專案根目錄**啟動 HTTP 伺服器：

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/vocabulary-studio/
```

## 流程

| 流程 | 做法 |
| --- | --- |
| 載入單字資料 | 依 `config.json` 取得單字檔清單，讀取單字檔；格式見下方 |
| 載入學習紀錄 | 依序：localStorage → `review/<檔名>_review.json` → `template.json`；後兩者讀到後先存進 localStorage 再重新讀取；全部失敗時顯示錯誤 |
| 取得題目 | `nextQuestion()`，用 `record.word_key` 到單字檔的 `words.<key>` 取得內容 |
| 作答 | 滑右 = 答對；看過中文再滑右 = 持平；滑左 = 答錯；「換一題」= 持平 |
| 紀錄學習紀錄 | 每次出題、作答、切換策略後存進 localStorage |
| 匯出學習紀錄 | 從 localStorage 取出：「📄 學習紀錄 JSON」顯示，「💾 下載學習紀錄 JSON」下載為 `<檔名>_review.json` |
| 重新讀取紀錄 | 移除 localStorage 中這個單字檔的紀錄，重新走一次載入流程 |

localStorage 的 key 是單字檔名（省略副檔名），例如 `verb-1-100_packs.json` → `verb-1-100_packs`，每個單字檔的紀錄各自獨立。

## 單字檔格式

```json
{
  "title": "xx",
  "description": "xx",
  "words": {
    "ideal": {
      "word": "${words.key}",
      "ipa": "[aɪˈdiəl]",
      "word_class": [{ "pos": "adjective", "meaning_zh": "理想的，完美的" }],
      "collocations": [{ "phrase": "...", "meaning_zh": "..." }],
      "short_sentences": [{ "en": "...", "zh": "..." }]
    }
  }
}
```

`words` 的 key 就是學習紀錄的 `word_key`。`word` 未提供或寫成 `${words.key}` 時，以 key 作為單字。
舊格式（`packs`、`words` 陣列）仍可讀取，會攤平成一份清單，以單字文字作為 key。

## 設定（`config.json`）

| 欄位 | 用途 |
| --- | --- |
| `vocab` | 單字檔來源：`baseUrl`、`manifestFile`、`files` |
| `defaults` | 預設隱藏搭配與短句、預設隱藏中文 |
| `learningRecord.reviewFolder` | review 檔所在的資料夾名稱（相對於單字檔），預設 `review` |
| `learningRecord.templateFile` | 初始學習紀錄樣板，預設 `./template.json` |
| `strategies` | 學習策略：檔案路徑或直接寫設定物件 |
| `sortStrategyId` | 預設排序策略（`AVL_TREE` 或 `B_PLUS_TREE`） |
