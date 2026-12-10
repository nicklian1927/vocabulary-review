# vocabulary_studio

單字複習介面。出題、計分、Tier 由專案的學習策略函式庫（`../src`）負責；版面、學習紀錄、策略、離線等共用流程由 [`../studio-shared`](../studio-shared/README.md) 負責；這個資料夾只放單字專屬的部分：

```
vocabulary-studio/
  index.html                 掛載點：共用樣式 + 單字主題 + 單字卡片樣式
  main.js                    createStudio({ content: vocabularyContent })
  content/vocabulary.js      單字內容模組：解析單字檔、卡片內容、預設隱藏中文 / 搭配與短句、Space / R 按鍵
  content/word-overview.js   單字總覽彈出視窗
  styles/theme.css           單字頁面的主題（[data-theme="vocabulary"] 覆寫共用 token）
  styles/vocabulary-card.css 單字卡片內容的樣式
  styles/word-overview.css   單字總覽彈出視窗的樣式
  config.json / template.json / FORGETTING_CURVE.json / NEW_WORD_SPRINT.json / RANDOM_TIER.json
```

## 開啟方式（開發）

介面以相對路徑載入函式庫（`../src`）與共用框架（`../studio-shared`），所以要從**專案根目錄**啟動 HTTP 伺服器：

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/vocabulary-studio/
```

## 流程

| 流程 | 做法 |
| --- | --- |
| 載入單字資料 | 讀取 `content.baseUrl` 下的 `manifest.json` 取得單字檔清單，再讀取單字檔；格式見下方 |
| 載入學習紀錄 | 依序：localStorage → `learning_state/<檔名>_learning_state.json` → `template.json`；後兩者讀到後先存進 localStorage 再重新讀取；全部失敗時顯示錯誤 |
| 取得題目 | `nextQuestion()`，用 `record.word_key` 到單字檔的 `words.<key>` 取得內容 |
| 作答 | 滑右 = 答對；看過中文再滑右 = 持平；滑左 = 答錯；「換一題」= 持平 |
| 紀錄學習紀錄 | 每次出題、作答、切換策略後存進 localStorage；不保存 `indexes`（載入時由函式庫依 words 重新排序） |
| 本輪進度 | 卡片上方顯示「本輪第 x / N 題・還剩 n 題結算本輪」；隨機階層型不分輪次 |
| 匯出學習紀錄 | 從 localStorage 取出：「📄 學習紀錄 JSON」顯示，「💾 下載學習紀錄 JSON」下載為 `<檔名>_learning_state.json` |
| 離線保存本檔 | 同「預載全部」，但只保存目前的單字檔與它的學習紀錄檔 |
| 預載全部（離線用） | 把 `config.json`、策略檔、樣板、`manifest.json` 與所有單字檔存進 localStorage 的離線快取（key = `studio:vocabulary:offline:<網址>`）；每個單字檔的 `learning_state/<檔名>_learning_state.json` 直接存成學習紀錄（瀏覽器已有紀錄的不覆蓋）。之後讀取時網路失敗會自動改用快取 |
| 清除全部單字紀錄 | 只清除單字主題的 localStorage（`studio:vocabulary:*`：所有單字檔的學習紀錄與離線快取），其他學習主題不受影響；再重新載入目前單字檔的紀錄 |
| 單字總覽 | 「📋 單字總覽」彈出視窗，列出目前單字檔的所有單字（依檔案順序）；每個單字只顯示：單字 → 常見組合字（最多 3 個，其餘顯示 +n）→ 中文意思。點單字發音；「🙈 隱藏中文」可自我測驗，隱藏時點中文那一行可單獨查看；Esc、✕ 或點視窗外關閉 |
| 重新讀取紀錄 | 移除 localStorage 中這個單字檔的紀錄，重新走一次載入流程 |

localStorage 的 key 是 `studio:vocabulary:record:<單字檔名（省略副檔名）>`，例如 `verb-1-100_packs.json` → `studio:vocabulary:record:verb-1-100_packs`，每個單字檔的紀錄各自獨立。分類之前的舊資料（沒有前綴的紀錄、`offline-cache:*`）會在開啟頁面時自動搬進 `studio:vocabulary:*`。

## 單字檔格式

來源：`config.json` 的 `content.baseUrl`（目前為 GitHub `resource-2` 分支的 `new_format/`）。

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
      "related_words": [{ "word": "perfect", "ipa": "[ˈpɝfɪkt]", "pos": "adjective", "meaning_zh": "完美的；最適合的" }],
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
- `related_words`：有內容時顯示「相關單字」，每項顯示單字、音標、詞性與中文（中文跟著「預設隱藏中文」）；可為字串或 `{ word, ipa, pos, meaning_zh }`。同義字的詞性可能和主單字不同，所以詞性一定列出；片語（例如 `hand in...`）沒有音標時只顯示詞性

也接受 `words` 為陣列（每項的 `word_key`，沒有時用單字文字）與舊格式 `packs`。

## 設定（`config.json`）

欄位說明見 [`studio-shared/README.md`](../studio-shared/README.md#configjson每個頁面一份)。單字頁面使用的 `defaults`：

| 欄位 | 用途 |
| --- | --- |
| `hideCollocationAndSentence` | 預設隱藏搭配詞與短句（聽力遮罩模式） |
| `hideChineseByDefault` | 預設隱藏中文 |
