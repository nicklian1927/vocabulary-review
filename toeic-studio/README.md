# toeic-studio：多益聽力

分 Part 練習的多益聽力作答頁面，使用共用框架的作答型版本（[`studio-shared`](../studio-shared/README.md) 的 `createStudio`），作答結果交給學習策略函式庫（Tier、遺忘曲線排程）。

```bash
cd vocab-review-js
python3 -m http.server 8000
# 開啟 http://localhost:8000/toeic-studio/
```

```
toeic-studio/
  index.html / main.js      createStudio({ content: toeicContent })
  content/toeic.js          多益內容模組：解析題庫、分 Part、作答流程、批改 / 自評、原文與連音解析
  styles/theme.css          [data-theme="toeic"]：藍綠色系
  styles/toeic.css          作答版面
  config.json / template.json / FORGETTING_CURVE.json / NEW_WORD_SPRINT.json
```

## 練習方式

- **每個 Part 分開練習**：「練習」選單選 Part 1～4，每個 Part 各自一份學習紀錄（Tier、本輪進度、學習策略互不影響）。
- **練習單位**：Part 1 / 2 每題一個單位；Part 3 / 4 一個題組（一段對話 / 獨白 + 3 題）一起練習。例題不列入。

作答與揭曉是分開的：**隨時可以作答**（不需要先揭曉）；**揭曉原文與解析是額外的深度學習**，可以在作答前、後隨時開關（V），不影響作答，也不會中斷朗讀。

| Part | 作答（預設畫面） | 揭曉（深度學習） |
| --- | --- | --- |
| 1 照片 | 選項文字隱藏，只有 A～D；🎧 播放全部選項或 🔊 單聽某個選項 | 選項原文、連音解析（中文可另外顯示） |
| 2 應答 | 題目與選項文字都隱藏（可按「顯示題目文字」）；🎧 播放題目 + 選項 | 題目、選項原文、連音解析（中文可另外顯示） |
| 3 對話 / 4 獨白 | 題目（與選項）顯示，原文隱藏；🎧 播放對話 / 獨白時就可以作答 | 原文逐句（說話者、1.0x / 0.75x / 0.5x）、連音解析（中文可另外顯示） |

### 中文顯示

揭曉的內容以英文為主，**中文預設隱藏**：

- 「🀄 顯示全部中文」：原文、題目、選項的中文一起顯示（再按一次全部隱藏）
- 每一題旁的「🀄 中文」：只顯示這一題（題目與選項）的中文；原文標題旁的按鈕只顯示原文的中文
- 全部顯示時按某一項的「隱藏中文」，只隱藏那一項
- 換下一題後恢復隱藏；連音解析（說明本身是中文）一直顯示

### 批改

- 題組內每題都有 `answer` 與選項 → **自動批改**：每題都選了就顯示對錯（Part 1 / 2 只標示代號，不會因此揭曉選項文字），全對＝答對、部分對＝持平、全錯＝答錯，按「下一題」（Enter）送出；批改後選擇鎖定。還沒選完時可以「🎲 跳過」（持平）。
- 否則 → **直接自評**：「❌ 答錯 / 😐 不確定 / ✅ 答對」一直都在，不需要先揭曉（按鍵 1 / 2 / 3）。
- 目前題庫只有 Part 1 例題有 `answer`、Part 3 / 4 沒有選項，所以大多是自評；題庫補上 `answer` 或 `options` 後會自動改用批改與選項，不需要改程式。

### 按鍵

Space 播放、Esc 停止、A～D 選擇（Part 1 / 2）、Enter 下一題（自動批改後）、1 / 2 / 3 自評答錯 / 不確定 / 答對、V 揭曉 / 收起原文與解析。

## 學習紀錄與離線

| key / 檔案 | 內容 |
| --- | --- |
| `studio:toeic:record:<題庫檔名>__part1` | Part 1 的學習紀錄（Part 2～4 同理） |
| `learning_state/<題庫檔名>__part1_learning_state.json` | 下載的學習紀錄檔，放在題庫旁的 `learning_state/` 即可作為讀取來源 |
| `studio:toeic:offline:<網址>` | 離線快取 |

- 💾 **離線保存本檔**：目前的題庫 + 它 4 個 Part 的學習紀錄檔 + 設定、清單、策略檔、樣板。
- 📥 **預載全部**：所有題庫與學習紀錄檔。
- 🗑 **清除全部多益紀錄**：只清除 `studio:toeic:*`，單字、文章不受影響。

## 題庫格式

來源：`config.json` 的 `content.baseUrl`（GitHub `english-trainer` 的 `resource` 分支 `toeic_json/`），清單來自同一處的 `manifest.json`。

```json
{
  "title": "TOEIC 聽力完整模擬測驗 (Part 1 - Part 4) - Chapter 1",
  "parts": [
    {
      "part_id": "part3",
      "part_title": "Part 3: Conversations (簡短對話)",
      "directions": "...",
      "blocks": [
        {
          "block_id": "p3_q32_34",
          "block_title": "Questions 32 - 34",
          "context_type": "conversation",
          "passage": [{ "speaker": "Woman", "en": "...", "zh": "..." }],
          "questions": [
            {
              "number": 32,
              "prompt": "What does the man ask for?",
              "prompt_zh": "男子索取了什麼？",
              "options": [{ "label": "A", "en": "...", "zh": "..." }],
              "answer": "B",
              "linking_notes": [{ "orig": "...", "speakText": "...", "phonetic": "...", "desc": "..." }]
            }
          ]
        }
      ]
    }
  ]
}
```

- `block_id`：學習紀錄的 key（同一個題庫內不要重複、上線後不要更改）
- `context_type`：`single_question`、`conversation`、`conversation_graphic`、`talk`、`talk_graphic`；`example` 不列入練習
- `answer`：選項的 `label`；沒有或對不上選項時改為自行判斷
