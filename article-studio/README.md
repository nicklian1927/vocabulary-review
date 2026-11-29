# article-studio：英文文章閱讀

專門練習閱讀的頁面：分段朗讀、斷句精讀、連音筆記。**不作答、沒有學習紀錄**，只把文章存進 localStorage 方便離線閱讀。使用共用框架的閱讀型版本（[`studio-shared`](../studio-shared/README.md) 的 `createReaderStudio`）。

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/article-studio/
```

```
article-studio/
  index.html             共用樣式 + 文章主題 + 文章閱讀樣式
  main.js                createReaderStudio({ content: articleContent })
  content/article.js     文章內容模組：解析、全文 / 分段 / 單句朗讀、斷句精讀、連音筆記、按鍵
  styles/theme.css       [data-theme="article"]：暖色系、閱讀用襯線字體
  styles/article.css     文章與斷句精讀的版面
  config.json
```

## 功能

| 功能 | 做法 |
| --- | --- |
| 全文朗讀 | 原速 1.0x / 慢速 0.75x / 超慢 0.5x，一句一句唸，朗讀中的句子會標示並同步到斷句精讀；⏹ 停止或 Esc |
| 分段朗讀 | 每段左側的「▶ 段號」只唸這一段 |
| 斷句精讀 | 點擊句子（或 ← / →）切換；顯示中文翻譯、三種速度朗讀本句（Space = 原速）、連音與吞音筆記（🔊 原速 / 🐢 0.6x 反覆聽） |
| 單字發音 | 點擊文章中任何單字 |
| 全文翻譯 | 「🌐 全文翻譯」開關，預設值為 `config.json` 的 `defaults.showTranslation` |
| 朗讀語音 | 從瀏覽器的英文語音中選擇，選擇會保存 |
| 💾 離線保存本篇 | 目前這篇 + `config.json` + `manifest.json` 存進 localStorage |
| 📥 離線保存全部文章 | 重新讀取清單後，所有文章 + 設定 + 清單存進 localStorage |
| 🗑 清除全部文章離線資料 | 只清除 `studio:article:*`，單字等其他學習主題不受影響 |

讀取一律先讀網路，失敗（離線）時改用 localStorage 中保存的內容。已離線保存的文章在選單前面標 ✓。

## localStorage

| key | 內容 |
| --- | --- |
| `studio:article:offline:<網址>` | 離線保存的文章、設定、清單 |
| `studio:article:pref:voice` | 選擇的朗讀語音 |

## 文章檔格式

來源：`config.json` 的 `content.baseUrl`（目前為 GitHub `english-trainer` 的 `resource` 分支 `articles_json/`），清單來自同一處的 `manifest.json`（檔名陣列）。

```json
{
  "title": "Planning the Annual Company Conference",
  "zhTitle": "籌劃年度公司研討會",
  "sentences": [
    {
      "paragraph": 1,
      "en": "Our team decided to organize an annual conference ...",
      "zh": "我們的團隊決定在中央車站附近便利的場地舉辦一場年度研討會。",
      "notes": [
        { "orig": "decided to", "speakText": "decided to", "phonetic": "di-sy-did-tuh", "desc": "decided 字尾 /d/ 與 to 弱讀 ..." }
      ]
    }
  ]
}
```

也接受只有 `content`（純文字、以換行分段）的文章：自動斷句，沒有中文與筆記。
