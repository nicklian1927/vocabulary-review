// ============================================================
// 單字表複習 Studio：介面操作（卡片、滑動、發音、遮罩）＋ 學習策略函式庫（出題、計分、Tier）
//
// 流程
//   載入單字資料：loadVocabulary()            單字內容只由介面使用
//   載入學習紀錄：app.init() → loadLearningRecord() → app.loadLearningState() → app.addWords()
//   取得題目：    app.nextQuestion()          用 question.record.word_key 找出單字內容
//   作答：        app.settle()                滑右 CORRECT、看過中文再滑右 NEUTRAL、滑左 WRONG、換一題 NEUTRAL
//   紀錄學習紀錄：每次改變後 saveLearningRecord(key, app.getLearningState())
//   匯出學習紀錄：exportLearningRecord(key)  從 localStorage 取出，顯示或下載
// ============================================================
import { VocabularyReview } from '../../src/index.js';
import { speakText } from './tts.js';
import { preloadAllForOffline } from './offline-preload.js';
import {
  buildReviewFilePath,
  downloadJson,
  extractFileName,
  loadSiteSettings,
  loadStrategyConfigs,
  loadVocabulary,
  loadVocabFileList,
  loadVocabularyTitle,
} from './vocab-loader.js';
import {
  clearAllLearningRecords,
  clearLearningRecord,
  exportLearningRecord,
  loadLearningRecord,
  saveLearningRecord,
  storageKeyFor,
} from './learning-record.js';

const TIERS = [1, 2, 3, 4, 5];
const RESULT_LABELS = { CORRECT: '答對', NEUTRAL: '持平', WRONG: '答錯' };
const SOURCE_LABELS = {
  localStorage: '已載入瀏覽器保存的紀錄',
  review: '已從 learning_state 檔載入',
  template: '已從初始樣板建立',
};

/** @type {VocabularyReview | null} */
let app = null;
let loadToken = 0;

const state = {
  settings: null,
  strategyConfigs: [],
  availableVocabFiles: [],
  vocabTitles: {}, // { [vocabPath]: title }，下拉選單顯示用
  vocabPath: '',
  reviewPath: '',
  recordKey: '',
  recordStatusText: '尚未載入',
  recordReady: false,
  vocabulary: null, // { title, description, words: { [word_key]: entry } }
  question: null, // app.nextQuestion() 的結果
  newEventCount: 0,

  // 預設開關（從 config.json 的 defaults 載入）
  hideCollocationAndSentenceByDefault: false,
  hideChineseByDefault: false,

  // 單題目前顯示狀態
  showChinese: true,
  peekedCurrentWord: false,
  revealedCollocationIndices: new Set(),
  revealedSentenceIndices: new Set(),

  metaExpanded: false,
  showCollocations: true,
  showSentences: true,
};

const els = {
  vocabFileSelect: document.getElementById('vocabFileSelect'),
  reviewPathCode: document.getElementById('reviewPathCode'),
  reviewAutoStatus: document.getElementById('reviewAutoStatus'),
  unsavedRecordBadge: document.getElementById('unsavedRecordBadge'),
  learningStrategySelect: document.getElementById('learningStrategySelect'),
  sortStrategySelect: document.getElementById('sortStrategySelect'),
  strategyNote: document.getElementById('strategyNote'),
  toggleMetaPanelBtn: document.getElementById('toggleMetaPanelBtn'),
  metaCollapsibleBody: document.getElementById('metaCollapsibleBody'),
  downloadProgressBtn: document.getElementById('downloadProgressBtn'),
  reloadRecordBtn: document.getElementById('reloadRecordBtn'),
  clearAllRecordsBtn: document.getElementById('clearAllRecordsBtn'),
  preloadOfflineBtn: document.getElementById('preloadOfflineBtn'),
  toggleHideDetailsBtn: document.getElementById('toggleHideDetailsBtn'),
  toggleImmersionBtn: document.getElementById('toggleImmersionBtn'),
  toggleLogViewBtn: document.getElementById('toggleLogViewBtn'),
  statsStrip: document.getElementById('statsStrip'),
  statusToast: document.getElementById('statusToast'),
  stageArena: document.getElementById('stageArena'),
  logPanel: document.getElementById('logPanel'),
  logPreview: document.getElementById('logPreview'),
};

function setStatus(msg, isError = false) {
  els.statusToast.textContent = msg;
  els.statusToast.classList.toggle('error', isError);
  if (isError) {
    // 錯誤一定要看得到：自動展開狀態列所在的面板
    state.metaExpanded = true;
    syncMetaPanel();
  }
}

// ============================================================
// 學習紀錄：保存、載入、匯出
// ============================================================

/** 把目前的學習紀錄存進 localStorage（key = 單字檔名） */
function persist() {
  if (!app || !state.recordReady) return;
  try {
    saveLearningRecord(state.recordKey, app.getLearningState());
  } catch (err) {
    setStatus(err.message, true);
  }
}

/** 讀取學習紀錄並交給函式庫；完成後加入單字檔中的新字並出題 */
async function loadRecordIntoApp(token) {
  app.init(); // 先清空記憶體中的紀錄，避免沿用到上一個單字檔
  state.recordReady = false;
  state.question = null;
  const { key, state: record, source } = await loadLearningRecord({
    vocabPath: state.vocabPath,
    reviewPath: state.reviewPath,
    templatePath: state.settings.templatePath,
  });
  if (token !== loadToken) return null; // 期間又切換了單字檔
  app.loadLearningState(record);
  state.recordKey = key;
  state.recordReady = true;
  const added = app.addWords(Object.keys(state.vocabulary.words));
  persist();
  state.recordStatusText = SOURCE_LABELS[source];
  nextQuestion();
  return { source, added };
}

/** 載入單字檔與它的學習紀錄（啟動、切換單字檔時使用） */
async function openVocabFile(vocabPath) {
  const token = ++loadToken;
  state.vocabPath = vocabPath;
  state.reviewPath = buildReviewFilePath(vocabPath, state.settings.reviewFolder);
  state.recordKey = storageKeyFor(vocabPath);
  state.recordStatusText = '載入中';
  state.recordReady = false;
  state.vocabulary = null;
  state.question = null;
  state.newEventCount = 0;
  app.init();
  renderAll();

  try {
    state.vocabulary = await loadVocabulary(vocabPath);
  } catch (err) {
    if (token !== loadToken) return;
    state.recordStatusText = '單字檔未載入';
    renderAll();
    setStatus(`無法載入 ${vocabPath}（${err.message}）。請確認檔案存在且透過 HTTP 伺服器開啟。`, true);
    return;
  }
  if (token !== loadToken) return;

  try {
    const result = await loadRecordIntoApp(token);
    if (!result) return;
    renderAll();
    const addedNote = result.added.length ? `，新加入 ${result.added.length} 個字` : '';
    state.vocabTitles[vocabPath] = state.vocabulary.title || extractFileName(vocabPath);
    renderVocabFileSelect();
    setStatus(`已載入「${state.vocabTitles[vocabPath]}」；${state.recordStatusText}${addedNote}`);
  } catch (err) {
    if (token !== loadToken) return;
    state.recordStatusText = '學習紀錄未載入';
    renderAll();
    setStatus(err.message, true);
  }
}

/** 重新讀取：移除 localStorage 中這個單字檔的紀錄，重新走一次載入流程 */
async function reloadLearningRecord() {
  if (!state.vocabulary) return;
  const ok = window.confirm(
    `確定要移除瀏覽器中「${state.recordKey}」的學習紀錄，並從 learning_state 檔（或初始樣板）重新讀取嗎？\n尚未下載的作答紀錄會遺失。`,
  );
  if (!ok) return;
  clearLearningRecord(state.recordKey);
  state.newEventCount = 0;
  const token = ++loadToken;
  try {
    const result = await loadRecordIntoApp(token);
    if (!result) return;
    renderAll();
    setStatus(`已重新讀取學習紀錄：${state.recordStatusText}`);
  } catch (err) {
    state.recordStatusText = '學習紀錄未載入';
    renderAll();
    setStatus(err.message, true);
  }
}

/** 清除全部：清空 localStorage 中所有單字檔的學習紀錄，再重新載入目前單字檔的紀錄 */
async function clearAllRecords() {
  const ok = window.confirm(
    '確定要清除瀏覽器中「所有單字檔」的學習紀錄與離線快取嗎？\n尚未下載的作答紀錄都會遺失，目前的單字檔會從 learning_state 檔（或初始樣板）重新讀取。',
  );
  if (!ok) return;
  let count;
  try {
    count = clearAllLearningRecords();
  } catch (err) {
    setStatus(`無法清除 localStorage：${err.message}`, true);
    return;
  }
  state.newEventCount = 0;
  if (!state.vocabulary) {
    renderAll();
    setStatus(`已清除 localStorage 中的 ${count} 筆紀錄`);
    return;
  }
  const token = ++loadToken;
  try {
    const result = await loadRecordIntoApp(token);
    if (!result) return;
    renderAll();
    setStatus(`已清除 localStorage 中的 ${count} 筆紀錄；目前單字檔${state.recordStatusText}`);
  } catch (err) {
    state.recordStatusText = '學習紀錄未載入';
    renderAll();
    setStatus(err.message, true);
  }
}

/** 預載全部（離線用）：所有單字檔與學習紀錄檔存進 localStorage */
async function preloadOffline() {
  if (!state.settings) return;
  els.preloadOfflineBtn.disabled = true;
  state.metaExpanded = true;
  syncMetaPanel();
  try {
    const r = await preloadAllForOffline(state.settings, (done, total) =>
      setStatus(`預載中…（${done} / ${total} 個單字檔）`),
    );
    // 單字檔清單可能有更新
    state.availableVocabFiles = r.files;
    for (const [path, title] of Object.entries(r.titles)) if (title) state.vocabTitles[path] = title;
    renderVocabFileSelect();
    const parts = [
      `已快取 ${r.vocabCached} / ${r.files.length} 個單字檔`,
      `學習紀錄：新讀入 ${r.recordsLoaded} 份、保留瀏覽器既有 ${r.recordsKept} 份、沒有紀錄檔 ${r.recordsMissing} 份（離線時用初始樣板建立）`,
    ];
    if (r.failures.length) {
      setStatus(`預載完成，但有 ${r.failures.length} 個檔案失敗：${r.failures.join('、')}。${parts.join('；')}`, true);
    } else {
      setStatus(`預載完成，可以離線使用。${parts.join('；')}`);
    }
  } catch (err) {
    setStatus(`預載失敗：${err.message}`, true);
  } finally {
    els.preloadOfflineBtn.disabled = false;
  }
}

/** 匯出：從 localStorage 取出目前單字檔的學習紀錄 */
function getExportedRecord() {
  try {
    return exportLearningRecord(state.recordKey);
  } catch (err) {
    setStatus(err.message, true);
    return null;
  }
}

// ============================================================
// 出題與作答
// ============================================================

function resetPerWordRevealState() {
  state.peekedCurrentWord = false;
  state.showChinese = !state.hideChineseByDefault;
  state.revealedCollocationIndices = new Set();
  state.revealedSentenceIndices = new Set();
}

/** 取得下一題（出題可能觸發時間扣分或開始新的一輪，所以也要保存） */
function nextQuestion() {
  if (!state.recordReady) return;
  const q = app.nextQuestion();
  state.question = q.kind === 'QUESTION' ? q : null;
  persist();
  resetPerWordRevealState();
}

/** 作答：CORRECT / NEUTRAL / WRONG */
function answer(result) {
  const q = state.question;
  if (!q) return;
  const entry = state.vocabulary?.words[q.record.word_key];
  const wordText = entry?.word || q.record.word_key;
  try {
    app.settle({ record: q.record, tier_plan: q.tier_plan, result });
  } catch (err) {
    // 例如紀錄已過期：重新出題
    setStatus(`${wordText}：${err.message}`, true);
    nextQuestion();
    renderAll();
    return;
  }
  state.newEventCount += 1;
  persist();
  const after = app.getLearningState().words[q.record.word_key];
  const tierNote =
    after.tier === q.record.tier ? `Tier ${after.tier}` : `Tier ${q.record.tier} → Tier ${after.tier}`;
  nextQuestion();
  renderAll();
  setStatus(`${wordText}：${RESULT_LABELS[result]}（${tierNote}）`);
}

const answerKnown = () => answer(state.peekedCurrentWord ? 'NEUTRAL' : 'CORRECT');
const answerUnknown = () => answer('WRONG');
const answerSkip = () => answer('NEUTRAL');

// ============================================================
// 學習策略與排序策略
// ============================================================

/**
 * 本輪進度：配額策略回傳 { current, size, remaining }（remaining 含目前這一題，答完 remaining 題就結算本輪）；
 * 隨機階層型不分輪次，回傳 null
 */
function cycleProgress() {
  if (!state.recordReady) return null;
  const strategy = app.listStrategies().find((s) => s.strategy_id === app.activeStrategyId);
  if (!strategy || strategy.scheduler === 'RANDOM_TIER') return null;
  const { cycle_size: size, remaining_quotas: quotas } = app.getLearningState().cycle_state;
  const remaining = TIERS.reduce((sum, t) => sum + (quotas[String(t)] ?? 0), 0);
  if (!size || remaining <= 0 || remaining > size) return null;
  return { current: size - remaining + 1, size, remaining };
}

function renderCycleBadge() {
  const p = cycleProgress();
  if (!p) return '<span class="cycle-badge muted">隨機階層型：不分輪次</span>';
  const tail = p.remaining === 1 ? '這題答完就結算本輪' : `還剩 ${p.remaining} 題結算本輪`;
  return `<span class="cycle-badge" title="本輪共 ${p.size} 題">本輪第 ${p.current} / ${p.size} 題・${tail}</span>`;
}

function tierLabel(tier) {
  try {
    const scoringId = app.getLearningState().cycle_state.scoring_strategy_id;
    const cfg = state.strategyConfigs.find((c) => c.strategy_id === scoringId);
    return cfg?.tiers?.[String(tier)]?.label || '';
  } catch {
    return '';
  }
}

function renderStrategySelects() {
  const fill = (select, options, selected) => {
    select.innerHTML = '';
    for (const { value, label } of options) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      if (value === selected) opt.selected = true;
      select.appendChild(opt);
    }
  };
  const activeId = state.recordReady ? app.activeStrategyId : undefined;
  fill(
    els.learningStrategySelect,
    app.listStrategies().map((s) => ({ value: s.strategy_id, label: s.strategy_name })),
    activeId,
  );
  fill(
    els.sortStrategySelect,
    app.listSortStrategies().map((s) => ({ value: s.sort_strategy_id, label: s.sort_strategy_name })),
    app.activeSortStrategyId,
  );
  els.learningStrategySelect.disabled = !state.recordReady;

  let note = '';
  if (state.recordReady) {
    const pendingId = app.getLearningState().cycle_state.pending_strategy_id;
    const pending = pendingId && app.listStrategies().find((s) => s.strategy_id === pendingId);
    if (pending) note = `本輪結束後切換為「${pending.strategy_name}」`;
  }
  els.strategyNote.textContent = note;
}

els.learningStrategySelect.addEventListener('change', (e) => {
  const id = e.target.value;
  if (!state.recordReady) return;
  try {
    app.requestStrategySwitch(id);
  } catch (err) {
    setStatus(err.message, true);
    return;
  }
  const name = app.listStrategies().find((s) => s.strategy_id === id)?.strategy_name || id;
  if (app.activeStrategyId === id) {
    // 立即生效（本輪還沒作答，或涉及隨機階層型）：出題計畫已改變，重新出題
    nextQuestion();
    setStatus(`學習策略已切換為「${name}」`);
  } else {
    persist();
    setStatus(`本輪已開始作答，學習策略將在本輪結束後切換為「${name}」`);
  }
  renderAll();
});

els.sortStrategySelect.addEventListener('change', (e) => {
  const id = e.target.value;
  try {
    app.switchSortStrategy(id);
  } catch (err) {
    setStatus(err.message, true);
    return;
  }
  persist();
  renderAll();
  const name = app.listSortStrategies().find((s) => s.sort_strategy_id === id)?.sort_strategy_name || id;
  setStatus(`排序策略已切換為「${name}」`);
});

// ============================================================
// 畫面
// ============================================================

function syncToolbarButtons() {
  els.toggleHideDetailsBtn.classList.toggle('active-toggle', state.hideCollocationAndSentenceByDefault);
  els.toggleHideDetailsBtn.textContent = state.hideCollocationAndSentenceByDefault
    ? '🙈 預設隱藏搭配與短句：開'
    : '🙈 預設隱藏搭配與短句：關';
  els.toggleImmersionBtn.classList.toggle('active-toggle', state.hideChineseByDefault);
  els.toggleImmersionBtn.textContent = state.hideChineseByDefault ? '🙈 預設隱藏中文：開' : '🙈 預設隱藏中文：關';
}

function syncMetaPanel() {
  els.metaCollapsibleBody.classList.toggle('collapsed', !state.metaExpanded);
  els.toggleMetaPanelBtn.textContent = state.metaExpanded ? '▴ 收合統計' : '▾ 展開/收合統計';
}

function renderVocabFileSelect() {
  const files = Array.from(new Set([state.vocabPath, ...state.availableVocabFiles].filter(Boolean)));
  els.vocabFileSelect.innerHTML = '';
  files.forEach((filePath) => {
    const opt = document.createElement('option');
    opt.value = filePath;
    opt.textContent = state.vocabTitles[filePath] || extractFileName(filePath);
    opt.title = filePath;
    if (filePath === state.vocabPath) opt.selected = true;
    els.vocabFileSelect.appendChild(opt);
  });
}

function renderFileHeaderInfo() {
  renderVocabFileSelect();
  els.reviewPathCode.textContent = state.recordKey
    ? `localStorage「${state.recordKey}」／${state.reviewPath}`
    : state.reviewPath;
  els.reviewAutoStatus.textContent = `（${state.recordStatusText}）`;
  if (state.newEventCount > 0) {
    els.unsavedRecordBadge.className = 'unsaved-badge';
    els.unsavedRecordBadge.textContent = `● 有 ${state.newEventCount} 筆新作答尚未下載（已保存在瀏覽器）`;
  } else {
    els.unsavedRecordBadge.className = 'unsaved-badge clean';
    els.unsavedRecordBadge.textContent = '無新紀錄';
  }
  els.reloadRecordBtn.disabled = !state.vocabulary;
  syncToolbarButtons();
}

/** 每個 Tier 有多少個字 */
function renderStats() {
  if (!state.recordReady) {
    els.statsStrip.innerHTML = '';
    return;
  }
  const counts = TIERS.map((t) => app.search('tier_freq_times', { tier: t }).length);
  const total = counts.reduce((a, b) => a + b, 0);
  const items = [
    { label: '全部', value: total },
    ...TIERS.map((t, i) => ({ label: `Tier ${t} ${tierLabel(t)}`.trim(), value: counts[i] })),
  ];
  els.statsStrip.innerHTML = items
    .map((it) => `<div class="stat-mini">${escapeHtml(it.label)}<strong>${it.value}</strong></div>`)
    .join('');
}

function cleanWordForSpeech(token) {
  return String(token || '')
    .replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '')
    .trim();
}

function renderClickableWordsHtml(text) {
  const raw = String(text || '');
  const tokens = raw.split(/(\s+|[.,!?;:"“”()\[\]—–-]+)/);
  return tokens
    .map((tok) => {
      if (!tok) return '';
      const spokenWord = cleanWordForSpeech(tok);
      if (!spokenWord || !/[A-Za-z0-9]/.test(spokenWord)) {
        return escapeHtml(tok);
      }
      return `<span class="speak-word" data-word="${escapeAttribute(spokenWord)}" title="點擊發音：${escapeAttribute(spokenWord)}">${escapeHtml(tok)}</span>`;
    })
    .join('');
}

function renderEmptyState(title, body) {
  els.stageArena.innerHTML = `
    <div class="empty-state">
      <h2>${escapeHtml(title)}</h2>
      <p>${body}</p>
    </div>
  `;
}

function renderCardArena() {
  if (!state.vocabulary || !state.recordReady) {
    renderEmptyState(
      state.recordStatusText === '載入中' ? '載入中…' : '尚未載入單字資料',
      `系統會讀取 <code>${escapeHtml(state.vocabPath)}</code>，學習紀錄依序從瀏覽器、<code>${escapeHtml(
        state.reviewPath,
      )}</code>、初始樣板取得。<br/>請確認檔案存在並透過 HTTP 伺服器開啟。`,
    );
    return;
  }
  const q = state.question;
  if (!q) {
    renderEmptyState('目前沒有可以出題的字', '這個單字檔還沒有任何單字加入學習紀錄。');
    return;
  }

  const record = q.record;
  const currentWord = state.vocabulary.words[record.word_key] || {
    word_key: record.word_key,
    word: record.word_key,
    ipa: '',
    word_class: [],
    related_words: [],
    collocations: [],
    short_sentences: [],
    missing: true,
  };
  const label = tierLabel(record.tier);
  const zhHiddenClass = state.showChinese ? '' : 'hidden';
  const meaningsHtml = currentWord.missing
    ? '（單字檔中沒有這個字的內容）'
    : currentWord.word_class.length
      ? currentWord.word_class
          .map(
            (c) =>
              `<div>${c.pos ? `<span class="word-pos">${escapeHtml(c.pos)}</span> ` : ''}${escapeHtml(
                c.meaning_zh || '（未提供中文釋義）',
              )}</div>`,
          )
          .join('')
      : '（此 JSON 未提供中文釋義）';

  const collocationsHtml = currentWord.collocations.length
    ? currentWord.collocations
        .map((c, idx) => {
          const isMasked =
            state.hideCollocationAndSentenceByDefault && !state.revealedCollocationIndices.has(idx);
          return `
        <div class="item-card collocation-card ${isMasked ? 'is-masked' : ''}">
          <div class="item-copy">
            ${
              isMasked
                ? `<div class="masked-field-box">
                   <span class="masked-hint">👂 聽力練習模式：已隱藏搭配詞</span>
                   <button class="reveal-chip-btn" type="button" data-reveal-type="collocation" data-reveal-idx="${idx}" title="點擊顯示此搭配詞">👁 顯示文字</button>
                 </div>`
                : `<div class="item-en">${renderClickableWordsHtml(c.phrase)}</div>
                 <div class="item-zh ${zhHiddenClass}">${escapeHtml(c.meaning_zh || '（無中文解釋）')}</div>`
            }
          </div>
          <div class="card-controls">
            <button class="mini-play" type="button" data-speak="${escapeAttribute(c.phrase)}" data-rate="0.95">🔊</button>
          </div>
        </div>
      `;
        })
        .join('')
    : `<div class="item-zh">尚無組合單字</div>`;

  const sentencesHtml = currentWord.short_sentences.length
    ? currentWord.short_sentences
        .map((s, idx) => {
          const isMasked =
            state.hideCollocationAndSentenceByDefault && !state.revealedSentenceIndices.has(idx);
          return `
        <div class="item-card sentence-card ${isMasked ? 'is-masked' : ''}">
          <div class="item-copy">
            ${
              isMasked
                ? `<div class="masked-field-box">
                   <span class="masked-hint">👂 聽力練習模式：已隱藏短句</span>
                   <button class="reveal-chip-btn" type="button" data-reveal-type="sentence" data-reveal-idx="${idx}" title="點擊顯示此短句">👁 顯示文字</button>
                 </div>`
                : `<div class="item-en">${renderClickableWordsHtml(s.en)}</div>
                 <div class="item-zh ${zhHiddenClass}">${escapeHtml(s.zh || '（無中文翻譯）')}</div>`
            }
          </div>
          <div class="card-controls">
            <div class="rate-group" role="group" aria-label="短句播放倍速">
              <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="1.0" title="正常速度 (1x)">1x</button>
              <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="0.75" title="0.75 倍速">0.75x</button>
              <button class="mini-play" type="button" data-speak="${escapeAttribute(s.en)}" data-rate="0.5" title="0.5 倍速">0.5x</button>
            </div>
          </div>
        </div>
      `;
        })
        .join('')
    : `<div class="item-zh">尚無短句</div>`;

  els.stageArena.innerHTML = `
    <div class="swipe-hint-row">
      <span>⬅️ 滑左 / A / ←：不熟悉</span>
      <span>滑右 / D / →：熟悉 ➡️</span>
    </div>

    <div id="flashcard" class="flashcard">
      <div class="card-top">
        <span class="stage-badge">Tier ${record.tier}${label ? `・${escapeHtml(label)}` : ''}</span>
        ${renderCycleBadge()}
      </div>

      <div class="word-row">
        <span class="word-main">${escapeHtml(currentWord.word)}</span>
        ${currentWord.ipa ? `<span class="word-ipa">${escapeHtml(currentWord.ipa)}</span>` : ''}
        ${currentWord.word_class
          .filter((c) => c.pos)
          .map((c) => `<span class="word-pos">${escapeHtml(c.pos)}</span>`)
          .join('')}
      </div>

      <div class="audio-row">
        <button id="playWordBtn" type="button">🔊 單字發音 (R)</button>
        <button id="playSlowBtn" type="button">🐢 慢速</button>
        <button id="toggleChineseCardBtn" type="button">
          ${state.showChinese ? '🙈 隱藏中文 (Space)' : '👁️ 顯示中文 (Space)'}
        </button>
      </div>

      <div class="chinese-box">
        ${
          state.showChinese
            ? `<div>
               <div class="meaning-zh">${meaningsHtml}</div>
               <div class="sub-zh">${state.peekedCurrentWord ? '👀 已看中文：本次滑右視為持平。' : ''}</div>
             </div>`
            : `<div class="chinese-hidden-placeholder">
               <span>中文已隱藏，先以英文理解與發音。</span>
               <button id="inlineRevealBtn" type="button">顯示中文</button>
             </div>`
        }
      </div>

      ${
        currentWord.related_words.length
          ? `<div class="section-block">
        <div class="section-header-row">
          <span class="section-title">相關單字 (${currentWord.related_words.length})</span>
        </div>
        <div class="item-list">${currentWord.related_words
          .map(
            (r) => `
          <div class="item-card">
            <div class="item-copy">
              <div class="item-en">${renderClickableWordsHtml(r.word)}</div>
              ${r.meaning_zh ? `<div class="item-zh ${zhHiddenClass}">${escapeHtml(r.meaning_zh)}</div>` : ''}
            </div>
            <div class="card-controls">
              <button class="mini-play" type="button" data-speak="${escapeAttribute(r.word)}" data-rate="0.95">🔊</button>
            </div>
          </div>`,
          )
          .join('')}</div>
      </div>`
          : ''
      }

      <div class="section-block">
        <div class="section-header-row">
          <span class="section-title">常用組合單字 (${currentWord.collocations.length})</span>
          <button id="toggleCollocationsBtn" class="mini-play" type="button">
            ${state.showCollocations ? '隱藏' : '展開'}
          </button>
        </div>
        <div class="detail-body ${state.showCollocations ? '' : 'collapsed'}">
          <div class="item-list">${collocationsHtml}</div>
        </div>
      </div>

      <div class="section-block">
        <div class="section-header-row">
          <span class="section-title">短句 (${currentWord.short_sentences.length})</span>
          <button id="toggleSentencesBtn" class="mini-play" type="button">
            ${state.showSentences ? '隱藏' : '展開'}
          </button>
        </div>
        <div class="detail-body ${state.showSentences ? '' : 'collapsed'}">
          <div class="item-list">${sentencesHtml}</div>
        </div>
      </div>
    </div>

    <div class="action-bar">
      <button id="unknownBtn" class="bad-btn" type="button">⬅️ 不熟悉（滑左）</button>
      <button id="skipBtn" type="button" title="視為持平並換下一題">🎲 換一題</button>
      <button id="knownBtn" class="good-btn" type="button">
        ${state.peekedCurrentWord ? '👀 熟悉（持平） ➡️' : '熟悉（滑右） ➡️'}
      </button>
    </div>
  `;

  bindCardInteractions(currentWord);
}

function revealOrToggleChinese() {
  if (!state.showChinese) {
    state.showChinese = true;
    state.peekedCurrentWord = true;
  } else {
    state.showChinese = false;
  }
  renderCardArena();
}

function bindCardInteractions(currentWord) {
  const card = document.getElementById('flashcard');

  document.getElementById('playWordBtn')?.addEventListener('click', () => speakText(currentWord.word, 1.0, setStatus));
  document.getElementById('playSlowBtn')?.addEventListener('click', () => speakText(currentWord.word, 0.72, setStatus));
  document.getElementById('toggleChineseCardBtn')?.addEventListener('click', revealOrToggleChinese);
  document.getElementById('inlineRevealBtn')?.addEventListener('click', revealOrToggleChinese);
  document.getElementById('toggleCollocationsBtn')?.addEventListener('click', () => {
    state.showCollocations = !state.showCollocations;
    renderCardArena();
  });
  document.getElementById('toggleSentencesBtn')?.addEventListener('click', () => {
    state.showSentences = !state.showSentences;
    renderCardArena();
  });

  // 僅點擊專屬小標籤按鈕才解除該項遮罩，整張卡片其餘區域點擊無效，避免點擊聽力播放按鈕時誤觸
  card.querySelectorAll('.reveal-chip-btn').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const type = btn.getAttribute('data-reveal-type');
      const idx = Number(btn.getAttribute('data-reveal-idx'));
      if (Number.isNaN(idx)) return;
      if (type === 'collocation') state.revealedCollocationIndices.add(idx);
      else if (type === 'sentence') state.revealedSentenceIndices.add(idx);
      renderCardArena();
    });
  });

  card.querySelectorAll('.speak-word').forEach((wordEl) => {
    wordEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    wordEl.addEventListener('click', (e) => {
      e.stopPropagation();
      const targetWord = wordEl.getAttribute('data-word');
      if (!targetWord) return;
      card.querySelectorAll('.speak-word.is-speaking-word').forEach((el) => {
        el.classList.remove('is-speaking-word');
      });
      wordEl.classList.add('is-speaking-word');
      window.setTimeout(() => wordEl.classList.remove('is-speaking-word'), 650);
      speakText(targetWord, 1.0, setStatus);
      setStatus(`單字發音：${targetWord}`);
    });
  });

  card.querySelectorAll('[data-speak]').forEach((btn) => {
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const text = btn.getAttribute('data-speak');
      const rate = Number(btn.getAttribute('data-rate') || 1.0);
      const group = btn.closest('.rate-group');
      if (group) {
        group.querySelectorAll('[data-speak]').forEach((b) => b.classList.remove('is-active'));
        btn.classList.add('is-active');
      }
      speakText(text, rate, setStatus);
      if (rate !== 1.0) setStatus(`短句播放中（${rate}x）：${text}`);
    });
  });

  document.getElementById('unknownBtn')?.addEventListener('click', answerUnknown);
  document.getElementById('knownBtn')?.addEventListener('click', answerKnown);
  document.getElementById('skipBtn')?.addEventListener('click', answerSkip);

  let startX = 0;
  let currentX = 0;
  let isPointerDown = false;
  const threshold = 90;

  const onStart = (clientX) => {
    isPointerDown = true;
    startX = clientX;
    currentX = 0;
    card.classList.add('dragging');
  };
  const onMove = (clientX) => {
    if (!isPointerDown) return;
    currentX = clientX - startX;
    const rot = currentX * 0.04;
    card.style.transform = `translateX(${currentX}px) rotate(${rot}deg)`;
    card.classList.toggle('tilt-left', currentX < -25);
    card.classList.toggle('tilt-right', currentX > 25);
  };
  const onEnd = () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    card.classList.remove('dragging', 'tilt-left', 'tilt-right');
    card.style.transform = '';
    if (currentX > threshold) answerKnown();
    else if (currentX < -threshold) answerUnknown();
    currentX = 0;
  };

  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest('.speak-word')) return;
    card.setPointerCapture(e.pointerId);
    onStart(e.clientX);
  });
  card.addEventListener('pointermove', (e) => onMove(e.clientX));
  card.addEventListener('pointerup', onEnd);
  card.addEventListener('pointercancel', onEnd);
}

function renderLogPreview() {
  if (els.logPanel.style.display === 'none') return;
  const record = state.recordKey ? getExportedRecord() : null;
  els.logPreview.textContent = record
    ? JSON.stringify(record, null, 2)
    : '（瀏覽器中還沒有這個單字檔的學習紀錄）';
}

function renderAll() {
  renderFileHeaderInfo();
  if (app) renderStrategySelects();
  renderStats();
  renderCardArena();
  renderLogPreview();
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttribute(str) {
  return String(str ?? '').replace(/"/g, '&quot;');
}

// ============================================================
// 工具列與鍵盤
// ============================================================

els.toggleMetaPanelBtn.addEventListener('click', () => {
  state.metaExpanded = !state.metaExpanded;
  syncMetaPanel();
});

els.vocabFileSelect.addEventListener('change', (e) => {
  const chosen = e.target.value;
  if (!chosen || chosen === state.vocabPath) return;
  openVocabFile(chosen);
});

els.downloadProgressBtn.addEventListener('click', () => {
  const record = getExportedRecord();
  if (!record) {
    setStatus('瀏覽器中還沒有這個單字檔的學習紀錄可以下載', true);
    return;
  }
  const fileName = extractFileName(state.reviewPath);
  downloadJson(fileName, record);
  state.newEventCount = 0;
  renderFileHeaderInfo();
  setStatus(`已下載學習紀錄：${fileName}（放到 ${state.settings.reviewFolder}/ 資料夾即可作為之後的讀取來源）`);
});

els.reloadRecordBtn.addEventListener('click', reloadLearningRecord);
els.clearAllRecordsBtn.addEventListener('click', clearAllRecords);
els.preloadOfflineBtn.addEventListener('click', preloadOffline);

els.toggleHideDetailsBtn.addEventListener('click', () => {
  state.hideCollocationAndSentenceByDefault = !state.hideCollocationAndSentenceByDefault;
  if (state.hideCollocationAndSentenceByDefault) {
    state.revealedCollocationIndices = new Set();
    state.revealedSentenceIndices = new Set();
  }
  syncToolbarButtons();
  renderCardArena();
  setStatus(
    state.hideCollocationAndSentenceByDefault
      ? '已開啟預設隱藏搭配與短句（聽力遮罩模式）'
      : '已關閉預設隱藏搭配與短句',
  );
});

els.toggleImmersionBtn.addEventListener('click', () => {
  state.hideChineseByDefault = !state.hideChineseByDefault;
  state.showChinese = !state.hideChineseByDefault;
  if (state.showChinese) state.peekedCurrentWord = true;
  syncToolbarButtons();
  renderCardArena();
  setStatus(state.hideChineseByDefault ? '已開啟預設隱藏中文' : '已關閉預設隱藏中文');
});

els.toggleLogViewBtn.addEventListener('click', () => {
  const isHidden = els.logPanel.style.display === 'none';
  els.logPanel.style.display = isHidden ? 'block' : 'none';
  if (isHidden) renderLogPreview();
});

document.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
  if (!state.question) return;
  const currentWord = state.vocabulary?.words[state.question.record.word_key];

  if (e.code === 'Space') {
    e.preventDefault();
    revealOrToggleChinese();
  } else if (e.key === 'r' || e.key === 'R') {
    speakText(currentWord?.word || state.question.record.word_key, 1.0, setStatus);
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    answerKnown();
  } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    answerUnknown();
  }
});

// ============================================================
// 啟動
// ============================================================

async function start() {
  try {
    state.settings = await loadSiteSettings();
  } catch (err) {
    setStatus(`讀取網站設定失敗：${err.message}`, true);
    return;
  }
  const { defaults } = state.settings;
  state.hideCollocationAndSentenceByDefault = defaults.hideCollocationAndSentence;
  state.hideChineseByDefault = defaults.hideChineseByDefault;
  state.showChinese = !state.hideChineseByDefault;

  try {
    state.availableVocabFiles = await loadVocabFileList(state.settings);
  } catch (err) {
    state.recordStatusText = '找不到單字檔清單';
    renderAll();
    setStatus(err.message, true);
    return;
  }

  try {
    state.strategyConfigs = await loadStrategyConfigs(state.settings.strategies);
    app = new VocabularyReview({
      strategies: state.strategyConfigs,
      ...(state.settings.sortStrategyId ? { sortStrategyId: state.settings.sortStrategyId } : {}),
    });
  } catch (err) {
    renderAll();
    setStatus(`學習策略設定錯誤：${err.message}`, true);
    return;
  }

  // 下拉選單顯示單字檔的 title：背景讀取所有單字檔（已讀過的會重複使用，不會重新下載）
  loadAllVocabTitles();
  await openVocabFile(state.availableVocabFiles[0]);
}

async function loadAllVocabTitles() {
  await Promise.all(
    state.availableVocabFiles.map(async (path) => {
      state.vocabTitles[path] = await loadVocabularyTitle(path);
      renderVocabFileSelect();
    }),
  );
}

syncMetaPanel();
start();
