// ============================================================
// 內容模組：單字（聽寫版，複製自 vocabulary-studio，另加「輸入學習模式」）
//   - 輸入學習模式：見 dictation-stage.js，開啟時接手題目區（view.stage）
//   - parse()：解析單字檔 → { title, description, items: { [word_key]: entry } }
//   - createView()：卡片內容（單字、音標、中文、相關單字、搭配詞、短句）、
//     預設隱藏中文 / 搭配與短句的開關、Space（顯示中文）與 R（發音）按鍵
// 介面說明見 studio-shared/README.md
// ============================================================
import { escapeAttribute, escapeHtml, onTapInsideCard } from '../../studio-shared/ui/dom.js';
import { createDictationStage } from './dictation-stage.js';

const text = (v) => String(v ?? '').trim();

// ---------- 單字檔解析 ----------

/** 把一個單字項目整理成卡片使用的格式 */
function normalizeEntry(key, raw) {
  const classes = Array.isArray(raw.class_type) ? raw.class_type : raw.word_class; // class_type 為目前格式
  const wordClass = Array.isArray(classes)
    ? classes.map((c) => ({ pos: text(c.pos), meaning_zh: text(c.meaning_zh || c.zh) }))
    : raw.pos || raw.meaning_zh || raw.zh
      ? [{ pos: text(raw.pos), meaning_zh: text(raw.meaning_zh || raw.zh) }] // 舊格式：單一詞性
      : [];
  const collocations = (Array.isArray(raw.collocations) ? raw.collocations : [])
    .map((c) =>
      typeof c === 'string'
        ? { phrase: text(c), meaning_zh: '' }
        : { phrase: text(c.phrase || c.en), meaning_zh: text(c.meaning_zh || c.zh) },
    )
    .filter((c) => c.phrase);
  const rawSentences = Array.isArray(raw.short_sentences)
    ? raw.short_sentences
    : Array.isArray(raw.sentences)
      ? raw.sentences
      : [];
  const short_sentences = rawSentences
    .map((s) =>
      typeof s === 'string'
        ? { en: text(s), zh: '' }
        : { en: text(s.en || s.sentence), zh: text(s.zh || s.meaning_zh) },
    )
    .filter((s) => s.en);
  // related_words：可為字串，或 { word / phrase, ipa, pos, meaning_zh / zh }
  //   保留音標與詞性：同義字可能詞性不同（例：形容詞 ideal 與名詞 ideal），需要一起顯示
  const related_words = (Array.isArray(raw.related_words) ? raw.related_words : [])
    .map((r) =>
      typeof r === 'string'
        ? { word: text(r), ipa: '', pos: '', meaning_zh: '' }
        : {
            word: text(r.word || r.phrase || r.en),
            ipa: text(r.ipa || r.phonetic),
            pos: text(r.pos),
            meaning_zh: text(r.meaning_zh || r.zh),
          },
    )
    .filter((r) => r.word);
  return {
    word_key: key,
    // 單字文字：words.<key>.word；未提供或為樣板字串 ${words.key} 時使用 key
    word: raw.word && !/^\$\{.*\}$/.test(text(raw.word)) ? text(raw.word) : key,
    ipa: text(raw.ipa || raw.phonetic),
    word_class: wordClass.filter((c) => c.pos || c.meaning_zh),
    related_words,
    collocations,
    short_sentences,
  };
}

/**
 * 解析單字檔，回傳 { title, description, items: { [word_key]: entry } }。
 * 目前格式：{ title, description, words: { ideal: { word, ipa, class_type, related_words, collocations, short_sentences } } }
 *   words 的 key 就是 word_key（學習紀錄用的 key）。
 * 也接受：words 為陣列（每項的 word_key，沒有時用單字文字）；舊格式 packs、單字陣列。
 */
export function parseVocabulary(json) {
  if (!json || typeof json !== 'object') throw new Error('單字檔的根節點必須是物件或陣列');
  const items = {};
  const addArray = (list) => {
    for (const raw of list) {
      const key = text(raw?.word_key || raw?.word || raw?.term);
      if (key) items[key] = normalizeEntry(key, raw);
    }
  };
  if (json.words && typeof json.words === 'object' && !Array.isArray(json.words)) {
    for (const [key, raw] of Object.entries(json.words)) {
      if (raw && typeof raw === 'object') items[key] = normalizeEntry(key, raw);
    }
  } else if (Array.isArray(json.packs)) {
    for (const p of json.packs) addArray(Array.isArray(p.words) ? p.words : p.vocabulary || []);
  } else if (Array.isArray(json.words) || Array.isArray(json.vocabulary)) {
    addArray(json.words || json.vocabulary);
  } else if (Array.isArray(json)) {
    addArray(json);
  } else {
    throw new Error('找不到 words（物件或陣列）、packs 或單字陣列');
  }
  if (Object.keys(items).length === 0) throw new Error('單字檔中沒有可用的單字');
  return { title: text(json.title), description: text(json.description), items };
}

// ---------- 卡片 ----------

function clickableWordsHtml(sentence) {
  return String(sentence || '')
    .split(/(\s+|[.,!?;:"“”()[\]—–-]+)/)
    .map((tok) => {
      if (!tok) return '';
      const spoken = tok.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '').trim();
      if (!spoken || !/[A-Za-z0-9]/.test(spoken)) return escapeHtml(tok);
      return `<span class="speak-word" data-word="${escapeAttribute(spoken)}" title="點擊發音：${escapeAttribute(spoken)}">${escapeHtml(tok)}</span>`;
    })
    .join('');
}

function maskedBox(hint, type, idx, title) {
  return `<div class="masked-field-box">
    <span class="masked-hint">${hint}</span>
    <button class="reveal-chip-btn" type="button" data-reveal-type="${type}" data-reveal-idx="${idx}" title="${title}">👁 顯示文字</button>
  </div>`;
}

function createVocabularyView({ defaults, setStatus, speak, stopSpeaking, rerender }) {
  const dictation = createDictationStage({ defaults, setStatus, speak, stopSpeaking });
  const view = {
    // 預設開關（config.json 的 defaults）
    hideDetailsByDefault: defaults.hideCollocationAndSentence === true,
    hideChineseByDefault: defaults.hideChineseByDefault === true,
    // 單題狀態
    showChinese: true,
    peeked: false, // 看過中文 → 滑右視為持平
    revealedCollocations: new Set(),
    revealedSentences: new Set(),
    // 區塊展開
    showCollocations: true,
    showSentences: true,
  };
  view.showChinese = !view.hideChineseByDefault;

  function toggleChinese() {
    if (!view.showChinese) {
      view.showChinese = true;
      view.peeked = true;
    } else {
      view.showChinese = false;
    }
    rerender();
  }

  return {
    swipeIgnoreSelector: '.speak-word',

    // 輸入學習模式開啟時，題目區由 dictation 接手（共用框架的 view.stage）
    stage: dictation.stage,

    toolbarButtons: [
      ...dictation.toolbarButtons,
      {
        render: () => ({
          label: `🙈 預設隱藏搭配與短句：${view.hideDetailsByDefault ? '開' : '關'}`,
          active: view.hideDetailsByDefault,
        }),
        onClick: () => {
          view.hideDetailsByDefault = !view.hideDetailsByDefault;
          if (view.hideDetailsByDefault) {
            view.revealedCollocations = new Set();
            view.revealedSentences = new Set();
          }
          return view.hideDetailsByDefault ? '已開啟預設隱藏搭配與短句（聽力遮罩模式）' : '已關閉預設隱藏搭配與短句';
        },
      },
      {
        render: () => ({
          label: `🙈 預設隱藏中文：${view.hideChineseByDefault ? '開' : '關'}`,
          active: view.hideChineseByDefault,
        }),
        onClick: () => {
          view.hideChineseByDefault = !view.hideChineseByDefault;
          view.showChinese = !view.hideChineseByDefault;
          if (view.showChinese) view.peeked = true;
          return view.hideChineseByDefault ? '已開啟預設隱藏中文' : '已關閉預設隱藏中文';
        },
      },
    ],

    /** 換題時重設單題狀態 */
    resetForQuestion() {
      view.peeked = false;
      view.showChinese = !view.hideChineseByDefault;
      view.revealedCollocations = new Set();
      view.revealedSentences = new Set();
    },

    /** 看過中文再滑右 = 持平 */
    knownResult: () => (view.peeked ? 'NEUTRAL' : 'CORRECT'),
    knownLabel: () => (view.peeked ? '👀 熟悉（持平） ➡️' : '熟悉（滑右） ➡️'),

    renderCard(entry, key) {
      const w = entry ?? {
        word: key,
        ipa: '',
        word_class: [],
        related_words: [],
        collocations: [],
        short_sentences: [],
        missing: true,
      };
      const zhHidden = view.showChinese ? '' : 'hidden';
      const meaningsHtml = w.missing
        ? '（單字檔中沒有這個字的內容）'
        : w.word_class.length
          ? w.word_class
              .map(
                (c) =>
                  `<div>${c.pos ? `<span class="word-pos">${escapeHtml(c.pos)}</span> ` : ''}${escapeHtml(
                    c.meaning_zh || '（未提供中文釋義）',
                  )}</div>`,
              )
              .join('')
          : '（此 JSON 未提供中文釋義）';

      const collocationsHtml = w.collocations.length
        ? w.collocations
            .map((c, idx) => {
              const masked = view.hideDetailsByDefault && !view.revealedCollocations.has(idx);
              return `
          <div class="item-card collocation-card ${masked ? 'is-masked' : ''}">
            <div class="item-copy">${
              masked
                ? maskedBox('👂 聽力練習模式：已隱藏搭配詞', 'collocation', idx, '點擊顯示此搭配詞')
                : `<div class="item-en">${clickableWordsHtml(c.phrase)}</div>
                   <div class="item-zh ${zhHidden}">${escapeHtml(c.meaning_zh || '（無中文解釋）')}</div>`
            }</div>
            <div class="card-controls">
              <button class="mini-play" type="button" data-speak="${escapeAttribute(c.phrase)}" data-rate="0.95">🔊</button>
            </div>
          </div>`;
            })
            .join('')
        : `<div class="item-zh">尚無組合單字</div>`;

      const sentencesHtml = w.short_sentences.length
        ? w.short_sentences
            .map((s, idx) => {
              const masked = view.hideDetailsByDefault && !view.revealedSentences.has(idx);
              return `
          <div class="item-card sentence-card ${masked ? 'is-masked' : ''}">
            <div class="item-copy">${
              masked
                ? maskedBox('👂 聽力練習模式：已隱藏短句', 'sentence', idx, '點擊顯示此短句')
                : `<div class="item-en">${clickableWordsHtml(s.en)}</div>
                   <div class="item-zh ${zhHidden}">${escapeHtml(s.zh || '（無中文翻譯）')}</div>`
            }</div>
            <div class="card-controls">
              <div class="rate-group" role="group" aria-label="短句播放倍速">
                <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="1.0" title="正常速度 (1x)">1x</button>
                <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="0.75" title="0.75 倍速">0.75x</button>
                <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="0.5" title="0.5 倍速">0.5x</button>
              </div>
            </div>
          </div>`;
            })
            .join('')
        : `<div class="item-zh">尚無短句</div>`;

      const relatedHtml = w.related_words.length
        ? `<div class="section-block">
          <div class="section-header-row">
            <span class="section-title">相關單字 (${w.related_words.length})</span>
          </div>
          <div class="item-list">${w.related_words
            .map(
              (r) => `
            <div class="item-card">
              <div class="item-copy">
                <div class="related-head">
                  <span class="item-en">${clickableWordsHtml(r.word)}</span>
                  ${r.ipa ? `<span class="related-ipa">${escapeHtml(r.ipa)}</span>` : ''}
                  ${r.pos ? `<span class="related-pos">${escapeHtml(r.pos)}</span>` : ''}
                </div>
                ${r.meaning_zh ? `<div class="item-zh ${zhHidden}">${escapeHtml(r.meaning_zh)}</div>` : ''}
              </div>
              <div class="card-controls">
                <button class="mini-play" type="button" data-speak="${escapeAttribute(r.word)}" data-rate="0.95">🔊</button>
              </div>
            </div>`,
            )
            .join('')}</div>
        </div>`
        : '';

      return `
        <div class="word-row">
          <span class="word-main">${escapeHtml(w.word)}</span>
          ${w.ipa ? `<span class="word-ipa">${escapeHtml(w.ipa)}</span>` : ''}
          ${w.word_class
            .filter((c) => c.pos)
            .map((c) => `<span class="word-pos">${escapeHtml(c.pos)}</span>`)
            .join('')}
        </div>

        <div class="audio-row">
          <button data-action="play" type="button">🔊 單字發音 (R)</button>
          <button data-action="play-slow" type="button">🐢 慢速</button>
          <button data-action="toggle-chinese" type="button">${
            view.showChinese ? '🙈 隱藏中文 (Space)' : '👁️ 顯示中文 (Space)'
          }</button>
        </div>

        <div class="chinese-box">${
          view.showChinese
            ? `<div>
                 <div class="meaning-zh">${meaningsHtml}</div>
                 <div class="sub-zh">${view.peeked ? '👀 已看中文：本次滑右視為持平。' : ''}</div>
               </div>`
            : `<div class="chinese-hidden-placeholder">
                 <span>中文已隱藏，先以英文理解與發音。</span>
                 <button data-action="toggle-chinese" type="button">顯示中文</button>
               </div>`
        }</div>

        ${relatedHtml}

        <div class="section-block">
          <div class="section-header-row">
            <span class="section-title">常用組合單字 (${w.collocations.length})</span>
            <button data-action="toggle-collocations" class="mini-play" type="button">${
              view.showCollocations ? '隱藏' : '展開'
            }</button>
          </div>
          <div class="detail-body ${view.showCollocations ? '' : 'collapsed'}">
            <div class="item-list">${collocationsHtml}</div>
          </div>
        </div>

        <div class="section-block">
          <div class="section-header-row">
            <span class="section-title">短句 (${w.short_sentences.length})</span>
            <button data-action="toggle-sentences" class="mini-play" type="button">${
              view.showSentences ? '隱藏' : '展開'
            }</button>
          </div>
          <div class="detail-body ${view.showSentences ? '' : 'collapsed'}">
            <div class="item-list">${sentencesHtml}</div>
          </div>
        </div>`;
    },

    bindCard(card, entry, key) {
      const word = entry?.word || key;
      const actions = {
        play: () => speak(word, 1.0),
        'play-slow': () => speak(word, 0.72),
        'toggle-chinese': toggleChinese,
        'toggle-collocations': () => {
          view.showCollocations = !view.showCollocations;
          rerender();
        },
        'toggle-sentences': () => {
          view.showSentences = !view.showSentences;
          rerender();
        },
      };
      card.querySelectorAll('[data-action]').forEach((btn) => {
        onTapInsideCard(btn, () => actions[btn.dataset.action]?.());
      });

      // 只有點擊專屬的小按鈕才解除該項遮罩，避免點擊聽力播放按鈕時誤觸
      card.querySelectorAll('.reveal-chip-btn').forEach((btn) => {
        onTapInsideCard(btn, () => {
          const idx = Number(btn.dataset.revealIdx);
          if (Number.isNaN(idx)) return;
          if (btn.dataset.revealType === 'collocation') view.revealedCollocations.add(idx);
          else if (btn.dataset.revealType === 'sentence') view.revealedSentences.add(idx);
          rerender();
        });
      });

      card.querySelectorAll('.speak-word').forEach((el) => {
        onTapInsideCard(el, () => {
          const target = el.dataset.word;
          if (!target) return;
          card.querySelectorAll('.speak-word.is-speaking-word').forEach((x) => x.classList.remove('is-speaking-word'));
          el.classList.add('is-speaking-word');
          window.setTimeout(() => el.classList.remove('is-speaking-word'), 650);
          speak(target, 1.0);
          setStatus(`單字發音：${target}`);
        });
      });

      card.querySelectorAll('[data-speak]').forEach((btn) => {
        onTapInsideCard(btn, () => {
          const phrase = btn.dataset.speak;
          const rate = Number(btn.dataset.rate || 1.0);
          const group = btn.closest('.rate-group');
          if (group) {
            group.querySelectorAll('[data-speak]').forEach((b) => b.classList.remove('is-active'));
            btn.classList.add('is-active');
          }
          speak(phrase, rate);
          if (rate !== 1.0) setStatus(`短句播放中（${rate}x）：${phrase}`);
        });
      });
    },

    /** Space：顯示 / 隱藏中文；R：單字發音。處理了就回傳 true */
    onKey(e, entry, key) {
      if (e.code === 'Space') {
        e.preventDefault();
        toggleChinese();
        return true;
      }
      if (e.key === 'r' || e.key === 'R') {
        speak(entry?.word || key, 1.0);
        return true;
      }
      return false;
    },
  };
}

/** 單字內容模組 */
export const vocabularyContent = {
  // 獨立的 localStorage 主題（studio:vocabulary-dictation:*），清除紀錄不影響 vocabulary-studio
  id: 'vocabulary-dictation',
  theme: 'vocabulary',
  title: '單字聽寫 Studio',
  documentTitle: '單字聽寫 Studio — 聽發音、輸入單字',
  labels: { topic: '單字', item: '單字', file: '單字檔' },
  speechLang: 'en-US',
  parse: parseVocabulary,
  itemText: (entry, key) => entry?.word || key,
  createView: createVocabularyView,
};
