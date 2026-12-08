// ============================================================
// 單字檔解析（同 vocabulary-studio 的 parseVocabulary）
//   → { title, description, items: { [word_key]: { word, ipa, word_class, related_words, collocations, short_sentences } } }
// 單字檔格式見 vocabulary-studio/README.md
// ============================================================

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

/** 單字聽寫頁面的內容設定 */
export const dictationContent = {
  // localStorage 主題：studio:vocabulary-dictation:*（上線後不要更改）
  id: 'vocabulary-dictation',
  theme: 'vocabulary',
  title: '單字聽寫 Studio',
  documentTitle: '單字聽寫 Studio — 聽發音、輸入單字',
  labels: { topic: '單字', file: '單字檔' },
  speechLang: 'en-US',
  parse: parseVocabulary,
};
