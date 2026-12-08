# vocabulary-dictation（單字聽寫 Studio）

複製自 [`vocabulary-studio`](../vocabulary-studio/README.md)，使用同一份單字檔來源，另加 **⌨️ 輸入學習模式**（單字聽寫）。原本的單字卡複習（滑動、學習策略、Tier）照舊保留，可用工具列按鈕切換。

```
vocabulary-dictation/
  index.html                 掛載點：共用樣式 + 單字主題 + 單字卡片樣式 + 聽寫卡片樣式
  main.js                    createStudio({ content: vocabularyContent })
  content/vocabulary.js      單字內容模組（同 vocabulary-studio），加上 stage 與聽寫的工具列按鈕
  content/dictation-stage.js 輸入學習模式的畫面：卡牌、輸入、翻卡、總整理（共用框架的 view.stage）
  core/dictation-round.js    輪次機制（純函式，測試：tests/dictation/）
  styles/dictation.css       聽寫卡片的樣式
  config.json / template.json / FORGETTING_CURVE.json / NEW_WORD_SPRINT.json / RANDOM_TIER.json
```

## 輸入學習模式

| 步驟 | 做法 |
| --- | --- |
| 出題 | 卡片正面只有「?」，自動播放單字發音；🔊 / ↑ 重聽，🐢 / ↓ 慢速 |
| 作答 | 輸入聽到的單字，Enter 檢查（不分大小寫，忽略標點與多餘空白，連字號視同空白） |
| 答對 | 卡片翻開顯示單字、音標、中文，0.8 秒後自動換下一張（Enter 立即換） |
| 輸入錯誤 | 卡片晃動、重播慢速發音，可以再試；**本輪這個字算答錯** |
| 翻卡 | 聽不懂時按「🃏 翻卡」看答案，**算答錯** |
| 重新測試 | 答錯的字（輸錯或翻卡，同一張卡只算一次）會排回本輪稍後（中間至少隔 2 張）再測一次 |
| 輪詢 | 每一輪每個單字至少出現一次，順序隨機，盡量不讓同一個字連續出現 |
| 總整理 | 一輪測完顯示：單字數、測驗張數、答對 / 答錯、正確率、答錯清單（錯幾次、下一輪出現幾次）、答對清單、各輪紀錄 |
| 下一輪 | 「▶ 繼續下一輪」：上一輪答錯的字出現 1 + 錯誤次數（最多 3 次），答對的 1 次 |
| 完成 | 某一輪每個字都一次答對 → 🎉 全部正確 |
| ↺ 重新測試 | 清除這個單字檔（分區）的聽寫紀錄，從第 1 輪開始 |
| 💡 聽寫中文提示 | 開啟時卡片正面顯示中文（同音字時有幫助） |

聽寫紀錄存在 `studio:vocabulary-dictation:dictation:<單字檔名>`，每個單字檔各一份，重新整理頁面會接著上次的進度；單字檔的單字有增減時自動從第 1 輪重新開始。聽寫結果不會改變學習紀錄（Tier）。

`config.json` 的 `defaults`：`dictationMode`（預設開啟輸入學習模式；使用者切換後記在 `pref:dictation-mode`）、`dictationMeaningHint`（預設顯示中文提示）。

## 和 vocabulary-studio 共用 / 不共用的部分

- 單字檔來源、學習策略、樣板相同。
- localStorage 主題是獨立的 `vocabulary-dictation`（`studio:vocabulary-dictation:*`）：學習紀錄、離線快取、聽寫紀錄都和 vocabulary-studio 分開，「🗑 清除全部單字紀錄」只清這個頁面的資料（含聽寫紀錄）。
- 工具列的 🔄 重新讀取紀錄、💾 離線保存本檔、📥 預載全部、🗑 清除全部單字紀錄 照舊可用；重新讀取紀錄只影響學習紀錄，不影響聽寫紀錄。

## 開啟方式（開發）

介面以相對路徑載入函式庫（`../src`）與共用框架（`../studio-shared`），所以要從**專案根目錄**啟動 HTTP 伺服器：

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/vocabulary-dictation/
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
| 預載全部（離線用） | 把 `config.json`、策略檔、樣板、`manifest.json` 與所有單字檔存進 localStorage 的離線快取（key = `studio:vocabulary-dictation:offline:<網址>`）；每個單字檔的 `learning_state/<檔名>_learning_state.json` 直接存成學習紀錄（瀏覽器已有紀錄的不覆蓋）。之後讀取時網路失敗會自動改用快取 |
| 清除全部單字紀錄 | 只清除這個頁面的 localStorage（`studio:vocabulary-dictation:*`：所有單字檔的學習紀錄、聽寫紀錄與離線快取），其他學習主題不受影響；再重新載入目前單字檔的紀錄 |
| 重新讀取紀錄 | 移除 localStorage 中這個單字檔的紀錄，重新走一次載入流程 |

localStorage 的 key 是 `studio:vocabulary-dictation:record:<單字檔名（省略副檔名）>`，每個單字檔的紀錄各自獨立。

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
