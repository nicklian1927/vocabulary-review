# vocabulary-dictation（單字聽寫 Studio）

聽單字發音、輸入單字的卡牌練習。使用和 [`vocabulary-studio`](../vocabulary-studio/README.md) 相同的單字檔，但**沒有學習策略、沒有 Tier**：每一輪所有單字隨機輪詢，每輪有結果，並累計成績；錯過的字會重複出現，直到確實記住。

```
vocabulary-dictation/
  index.html                 掛載點：共用樣式 + 單字主題 + 聽寫卡片樣式
  main.js                    createDictationStudio({ content: dictationContent })
  ui/dictation-shell.js      頁面框架：工具列、單字檔選單、離線保存、清除（不使用 studio-shell 與學習策略）
  content/vocabulary.js      單字檔解析（同 vocabulary-studio）與頁面設定（id、標題）
  content/dictation-stage.js 題目區：卡牌、輸入、翻卡、本輪結果、累計成績
  core/dictation-round.js    輪次機制（純函式，測試：tests/dictation/）
  styles/theme.css           單字頁面的主題（同 vocabulary-studio）
  styles/dictation.css       聽寫卡片、結果、累計成績的樣式
  config.json
```

## 開啟方式（開發）

從**專案根目錄**啟動 HTTP 伺服器：

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/vocabulary-dictation/
```

## 作答

| 步驟 | 做法 |
| --- | --- |
| 出題 | 卡片正面只有「?」，自動播放單字發音；🔊 / ↑ 重聽，🐢 / ↓ 慢速 |
| 作答 | 輸入聽到的單字，Enter 檢查（不分大小寫，忽略標點與多餘空白，連字號視同空白） |
| 答對 | 卡片翻開顯示單字、音標、中文，0.8 秒後自動換下一張（Enter 立即換） |
| 輸入錯誤 | 卡片晃動、重播慢速發音，可以再試；**本輪這個字算答錯** |
| 🃏 翻卡 | 聽不懂時看答案，**算答錯** |
| 本輪重測 | 答錯的字（輸錯或翻卡，同一張卡只算一次）排回本輪稍後（中間至少隔 2 張）再測一次 |
| 💡 中文提示 | 開啟時卡片正面顯示中文（同音字時有幫助）；預設值為 `config.json` 的 `defaults.dictationMeaningHint` |

## 輪次、結果與累計

- **輪詢**：每一輪每個單字至少出現一次，順序隨機，盡量不讓同一個字連續出現。輪次不會結束，可以一直繼續。
- **本輪結果**：單字數、測驗張數、答對 / 答錯、正確率；答錯清單（錯幾次、下一輪出現幾次）、答對清單、複習中清單。
- **累計成績**（📊，作答中可展開；本輪結果頁預設展開）：完成輪數、累計張數、一次答對率、複習中 / 已熟練的字數、每輪正確率，以及每個單字的輪數、張數、答錯輪數、一次答對率、連續答對輪數、狀態（未測 / 全對 / 複習中 / 已熟練），最需要加強的排前面。
- **下一輪的出現次數**（錯過的字重複出現，確保後續學習）：

| 單字狀況 | 下一輪出現 |
| --- | --- |
| 上一輪答錯 | 1 + 本輪錯誤次數（最多 3 次） |
| 曾經答錯、還沒連續 2 輪一次答對（複習中） | 2 次 |
| 其他 | 1 次 |

## 工具列

| 按鈕 | 做法 |
| --- | --- |
| 🔄 重新讀取紀錄 | 重新讀取單字檔與瀏覽器中保存的聽寫紀錄（不清除紀錄） |
| 💾 離線保存本檔 | 把 `config.json`、`manifest.json` 與目前的單字檔存進離線快取 |
| 📥 預載全部（離線用） | 重新讀取 `manifest.json`，把所有單字檔存進離線快取；之後讀取時網路失敗會自動改用快取（選單中已保存的標 ✓） |
| 🗑 清除全部單字紀錄 | 只清除這個頁面的 localStorage（`studio:vocabulary-dictation:*`：所有單字檔的聽寫紀錄、累計成績與離線快取），vocabulary-studio 等其他頁面不受影響 |
| ↺ 重新測試（卡片上） | 只清除目前單字檔的聽寫紀錄與累計成績，從第 1 輪開始 |

## 保存

聽寫紀錄（目前輪次、順序、本輪結果、每輪結果、每個字的累計）存在 `studio:vocabulary-dictation:dictation:<單字檔名（省略副檔名）>`，每個單字檔各一份，重新整理頁面會接著上次的進度。單字檔的單字有增減時，該檔的紀錄自動從第 1 輪重新開始。

單字檔格式與 `config.json` 的 `content` 設定同 [vocabulary-studio](../vocabulary-studio/README.md#單字檔格式)。
