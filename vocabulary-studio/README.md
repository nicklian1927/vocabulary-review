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
| 載入單字資料 | 讀取 `vocab.baseUrl` 下的 `manifest.json` 取得單字檔清單，再讀取單字檔；格式見下方 |
| 載入學習紀錄 | 依序：localStorage → `learning_state/<檔名>_learning_state.json` → `template.json`；後兩者讀到後先存進 localStorage 再重新讀取；全部失敗時顯示錯誤 |
| 取得題目 | `nextQuestion()`，用 `record.word_key` 到單字檔的 `words.<key>` 取得內容 |
| 作答 | 滑右 = 答對；看過中文再滑右 = 持平；滑左 = 答錯；「換一題」= 持平 |
| 紀錄學習紀錄 | 每次出題、作答、切換策略後存進 localStorage；不保存 `indexes`（載入時由函式庫依 words 重新排序） |
| 本輪進度 | 卡片上方顯示「本輪第 x / N 題・還剩 n 題結算本輪」；隨機階層型不分輪次 |
| 匯出學習紀錄 | 從 localStorage 取出：「📄 學習紀錄 JSON」顯示，「💾 下載學習紀錄 JSON」下載為 `<檔名>_learning_state.json` |
| 預載全部（離線用） | 把 `config.json`、策略檔、樣板、`manifest.json` 與所有單字檔存進 localStorage 的離線快取（key = `offline-cache:<網址>`）；每個單字檔的 `learning_state/<檔名>_learning_state.json` 直接存成學習紀錄（瀏覽器已有紀錄的不覆蓋）。之後讀取時網路失敗會自動改用快取 |
| 清除全部紀錄 | 清空 localStorage（所有單字檔的學習紀錄與離線快取），再重新載入目前單字檔的紀錄 |
| 重新讀取紀錄 | 移除 localStorage 中這個單字檔的紀錄，重新走一次載入流程 |

localStorage 的 key 是單字檔名（省略副檔名），例如 `verb-1-100_packs.json` → `verb-1-100_packs`，每個單字檔的紀錄各自獨立。

## 單字檔格式

來源：`config.json` 的 `vocab.baseUrl`（目前為 GitHub `resource-2` 分支的 `new_format/`）。

單字檔清單只從同一個位置的 `manifest.json` 取得，讀不到或清單為空時畫面會顯示錯誤：

```json
{
  "files": [
    "adj-1-100_eng_biz_packs.json",
    "adj-101-200_eng_biz_packs.json"
  ]
}
```

也可以直接寫成陣列 `["a.json", "b.json"]`；每項可以是檔名（相對於 manifest 所在位置）、完整網址，或 `{ "path": "..." }`。

```json
{
  "title": "形容詞 Level 1 第 1 組（頁碼 46-47）",
  "active_pack_id": "adj_level1_sec_01_46_47",
  "description": "",
  "words": {
    "ideal": {
      "word": "ideal",
      "ipa": "[aɪˈdiəl]",
      "class_type": [{ "pos": "adjective", "meaning_zh": "理想的，完美的" }],
      "related_words": [],
      "collocations": [],
      "short_sentences": [{ "en": "The ideal candidate will have a passion for customer service.", "zh": "理想的人選必須對客戶服務滿懷熱忱。" }]
    },
    "annual": {
      "word": "annual",
      "ipa": "[ˈænjuəl]",
      "class_type": [{ "pos": "adjective", "meaning_zh": "每年的，一年一度的" }],
      "related_words": [],
      "collocations": [{ "phrase": "annual leaves", "meaning_zh": "年假" }],
      "short_sentences": [{ "en": "The company charges an annual membership fee of €55.", "zh": "那間公司每年收取 55 歐元的會費。" }]
    }
  }
}
```

- `title`：單字檔下拉選單顯示的名稱
- `words` 的 key（例如 `ideal`）就是學習紀錄的 `word_key`；`nextQuestion()` 回傳的 `record.word_key` 用它從 `words.<key>` 找回單字內容
- `word`：顯示的單字；未提供時用 key
- `class_type`：詞性與中文釋義，可以有多個
- `related_words`：有內容時顯示「相關單字」，可為字串或 `{ word, meaning_zh }`

也接受 `words` 為陣列（每項的 `word_key`，沒有時用單字文字）與舊格式 `packs`。

## 設定（`config.json`）

| 欄位 | 用途 |
| --- | --- |
| `vocab` | 單字檔來源：`baseUrl`、`manifestFile`（預設 `manifest.json`） |
| `defaults` | 預設隱藏搭配與短句、預設隱藏中文 |
| `learningRecord.reviewFolder` | 學習紀錄檔所在的資料夾名稱（相對於單字檔），預設 `learning_state` |
| `learningRecord.templateFile` | 初始學習紀錄樣板，預設 `./template.json` |
| `strategies` | 學習策略：檔案路徑或直接寫設定物件 |
| `sortStrategyId` | 預設排序策略（`AVL_TREE` 或 `B_PLUS_TREE`） |
