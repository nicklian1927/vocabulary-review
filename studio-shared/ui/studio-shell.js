// ============================================================
// 學習頁面的共用框架（所有學習頁面共用的版面與流程）
//
//   頁首工具列：統計、重新讀取紀錄、預載全部（離線用）、清除全部紀錄、下載學習紀錄
//   設定列：    內容檔選單、學習紀錄來源、學習策略、排序策略、內容模組的開關、學習紀錄 JSON
//   統計面板：  每個 Tier 的數量、狀態訊息
//   題目區：    卡片外框（Tier、本輪進度）、滑動、作答按鈕、鍵盤
//               （內容模組設定 customActions 時，作答按鈕與滑動由內容模組自己處理，透過 ctx.answer() 交回結果）
//   分區：      內容模組的 parse() 回傳 sections 時（例如多益的 Part 1～4），顯示分區選單，每個分區各自一份學習紀錄
//   自訂題目區：內容模組的 view.stage.active() 為 true 時（例如單字聽寫），題目區整個交給內容模組，
//               不使用學習策略出題，只沿用檔案 / 分區選單、離線保存與清除紀錄
//
// 學習內容（單字、文法…）由「內容模組」提供：解析內容檔、卡片內容、內容專屬的開關與按鍵。
// 內容模組的介面見 studio-shared/README.md。
// ============================================================
import { downloadJson, extractFileName } from '../core/fetch.js';
import { loadContentFile, loadContentTitle } from '../core/content-loader.js';
import { looksLikeLearningState } from '../../src/index.js';
import { recordStorageKey, storageKeyFor } from '../core/learning-record.js';
import { preloadAllForOffline } from '../core/offline-preload.js';
import { configureStorage, migrateLegacyKeys, namespacePrefix } from '../core/storage.js';
import { ReviewSession, TIERS } from '../core/review-session.js';
import {
  buildRecordFilePath,
  loadFileList,
  loadSiteSettings,
  loadStrategyConfigs,
} from '../core/site-config.js';
import { escapeHtml, onTapInsideCard } from './dom.js';
import { attachSwipe } from './swipe.js';
import { speakText, stopSpeaking } from './tts.js';

const RESULT_LABELS = { CORRECT: '答對', NEUTRAL: '持平', WRONG: '答錯' };
const SOURCE_LABELS = {
  localStorage: '已載入瀏覽器保存的紀錄',
  file: '已從 learning_state 檔載入',
  template: '已從初始樣板建立',
};

function shellHtml(content, labels) {
  const { file, topic } = labels;
  return `
  <div class="container">
    <header class="header">
      <h1>${escapeHtml(content.title)}</h1>
      <div class="toolbar">
        <button data-el="toggleMetaPanelBtn" type="button">▾ 展開/收合統計</button>
        <button data-el="reloadRecordBtn" type="button" title="移除瀏覽器中這個${file}的紀錄，重新從 learning_state 檔或初始樣板讀取">🔄 重新讀取紀錄</button>
        <button data-el="cacheCurrentBtn" type="button" title="把目前這個${file}與它的學習紀錄檔存進瀏覽器 localStorage，之後沒有網路也能使用">💾 離線保存本檔</button>
        <button data-el="preloadOfflineBtn" type="button" title="把所有${file}與學習紀錄檔讀進瀏覽器 localStorage，之後沒有網路也能使用">📥 預載全部（離線用）</button>
        <button data-el="clearAllRecordsBtn" type="button" title="只清除「${escapeHtml(topic)}」主題在 localStorage 的學習紀錄與離線快取（studio:${escapeHtml(content.id)}:*），其他學習主題不受影響">🗑 清除全部${escapeHtml(topic)}紀錄</button>
        <button data-el="downloadRecordBtn" class="primary" type="button">💾 下載學習紀錄 JSON</button>
      </div>
    </header>

    <section class="panel">
      <div class="compact-bar">
        <div class="file-pill-line">
          <label for="studioFileSelect" class="field-label">${escapeHtml(file)}：</label>
          <select id="studioFileSelect" data-el="fileSelect" class="studio-select" aria-label="選擇${escapeHtml(file)}"></select>
          <label for="studioSectionSelect" data-el="sectionLabel" class="field-label" hidden>練習：</label>
          <select id="studioSectionSelect" data-el="sectionSelect" class="studio-select" aria-label="選擇練習分區" hidden></select>
          <span>→</span>
          <code data-el="recordPathCode"></code>
          <span data-el="recordStatus">（載入中）</span>
          <span data-el="unsavedBadge" class="pill-badge unsaved clean">無新紀錄</span>
        </div>
        <div class="strategy-line">
          <label for="studioStrategySelect" class="field-label">學習策略：</label>
          <select id="studioStrategySelect" data-el="strategySelect" class="studio-select" aria-label="選擇學習策略"></select>
          <label for="studioSortSelect" class="field-label">排序策略：</label>
          <select id="studioSortSelect" data-el="sortSelect" class="studio-select" aria-label="選擇排序策略"></select>
          <span data-el="strategyNote" class="strategy-note"></span>
        </div>
        <div class="toolbar">
          <span data-el="contentToolbar" class="toolbar"></span>
          <button data-el="toggleLogViewBtn" type="button">📄 學習紀錄 JSON</button>
        </div>
      </div>

      <div data-el="metaBody" class="collapsible-body collapsed">
        <div data-el="statsStrip" class="stats-strip"></div>
        <div data-el="statusToast" class="status-toast"></div>
      </div>
    </section>

    <main data-el="stageArena" class="stage-arena"></main>

    <section data-el="logPanel" class="panel" hidden>
      <div class="section-title">學習紀錄 JSON（瀏覽器中保存的內容）</div>
      <div data-el="logPreview" class="log-preview"></div>
    </section>
  </div>`;
}

/**
 * 建立學習頁面。
 * @param {object} options
 * @param {object} options.content 內容模組（見 studio-shared/README.md）
 * @param {HTMLElement} [options.root] 掛載位置，預設 document.body
 * @param {string} [options.configUrl] 頁面設定，預設 ./config.json
 */
export async function createStudio({ content, root = document.body, configUrl = './config.json' }) {
  const labels = { topic: content.id, item: '項目', file: '檔案', ...content.labels };
  // localStorage 依主題分類（studio:<content.id>:…），必須在讀取任何資料前設定
  configureStorage(content.id);
  const migrated = content.migrateLegacyStorage ? migrateLegacyKeys(looksLikeLearningState) : 0;
  document.title = content.documentTitle || content.title;
  document.body.dataset.theme = content.theme || content.id;
  root.innerHTML = shellHtml(content, labels);
  const els = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((el) => [el.dataset.el, el]));

  /** @type {ReviewSession | null} */
  let session = null;
  /** 內容模組的畫面狀態與行為（content.createView 的結果） */
  let view = null;
  let loadToken = 0;

  const state = {
    settings: null,
    files: [],
    titles: {}, // { [path]: title }，下拉選單顯示用
    path: '',
    section: '', // 目前的分區 id（內容沒有分區時為空字串）
    preferredSection: '', // 使用者選過的分區：切換檔案時沿用
    recordPath: '',
    recordStatusText: '尚未載入',
    data: null, // content.parse() 的結果：{ title, description, items }
    metaExpanded: false,
  };

  // ---------- 狀態訊息 ----------

  function setStatus(msg, isError = false) {
    els.statusToast.textContent = msg;
    els.statusToast.classList.toggle('error', isError);
    if (isError) {
      // 錯誤一定要看得到：自動展開狀態列所在的面板
      state.metaExpanded = true;
      syncMetaPanel();
    }
  }

  const speak = (text, rate = 1.0, { onEnd } = {}) =>
    speakText(text, rate, setStatus, content.speechLang, { onEnd });
  const sections = () => (Array.isArray(state.data?.sections) ? state.data.sections : []);
  /** 目前分區要練習的項目（沒有分區時為全部） */
  const currentItemKeys = () =>
    sections().find((s) => s.id === state.section)?.itemKeys ?? Object.keys(state.data.items);
  const ready = () => !!session?.ready;
  const currentEntry = () => {
    const q = session?.question;
    if (!q) return null;
    const key = q.record.word_key;
    return { key, entry: state.data?.items[key] ?? null };
  };
  const itemText = (key) => content.itemText?.(state.data?.items[key], key) ?? key;
  /** 內容模組接手題目區（view.stage）的時候 */
  const stageActive = () => !!(state.data && view?.stage?.active());
  /** 交給 view.stage 的目前範圍：檔案 + 分區 */
  const stageScope = () => {
    const section = sections().find((s) => s.id === state.section);
    return {
      key: storageKeyFor(state.path, state.section), // 例：verb-1-100、toeic-1__part1
      path: state.path,
      section: state.section,
      title: [state.titles[state.path] || state.data.title || extractFileName(state.path), section?.label]
        .filter(Boolean)
        .join('・'),
      items: state.data.items,
      itemKeys: currentItemKeys().filter((k) => state.data.items[k]),
    };
  };

  // ---------- 載入 ----------

  async function loadRecord(token) {
    state.recordStatusText = '載入中';
    const result = await session.load({
      contentPath: state.path,
      recordPath: state.recordPath,
      templatePath: state.settings.templatePath,
      itemKeys: currentItemKeys(),
      section: state.section,
      isCurrent: () => token === loadToken,
    });
    if (!result) return null;
    view.resetForQuestion();
    state.recordStatusText = SOURCE_LABELS[result.source];
    return result;
  }

  /** 設定目前的分區並清空記憶體中的紀錄（還沒載入） */
  function useSection(section) {
    state.section = section;
    state.recordPath = buildRecordFilePath(state.path, state.settings.recordFolder, section);
    state.recordStatusText = '載入中';
    session.reset(state.path, section);
  }

  /** 載入內容檔與它的學習紀錄（啟動、切換檔案時使用） */
  async function openFile(path) {
    const token = ++loadToken;
    stopSpeaking();
    state.path = path;
    state.data = null;
    useSection('');
    renderAll();

    try {
      state.data = await loadContentFile(path, content.parse);
    } catch (err) {
      if (token !== loadToken) return;
      state.recordStatusText = `${labels.file}未載入`;
      renderAll();
      setStatus(`無法載入 ${path}（${err.message}）。請確認檔案存在且透過 HTTP 伺服器開啟。`, true);
      return;
    }
    if (token !== loadToken) return;
    // 有分區時：沿用目前選的分區（新檔案也有的話），否則用第一個
    const ids = sections().map((s) => s.id);
    useSection(ids.includes(state.preferredSection) ? state.preferredSection : (ids[0] ?? ''));
    state.titles[path] = state.data.title || extractFileName(path);
    await openRecord(token);
  }

  /** 載入目前檔案 + 分區的學習紀錄並出題 */
  async function openRecord(token) {
    try {
      const result = await loadRecord(token);
      if (!result) return;
      renderAll();
      const addedNote = result.added.length ? `，新加入 ${result.added.length} 個${labels.item}` : '';
      const sectionNote = state.section ? `・${sections().find((s) => s.id === state.section)?.label ?? state.section}` : '';
      setStatus(`已載入「${state.titles[state.path]}${sectionNote}」；${state.recordStatusText}${addedNote}`);
    } catch (err) {
      if (token !== loadToken) return;
      state.recordStatusText = '學習紀錄未載入';
      renderAll();
      setStatus(err.message, true);
    }
  }

  /** 重新載入目前檔案的學習紀錄（清除紀錄後使用） */
  async function reloadCurrentRecord(successMessage) {
    const token = ++loadToken;
    try {
      const result = await loadRecord(token);
      if (!result) return;
      renderAll();
      setStatus(successMessage());
    } catch (err) {
      state.recordStatusText = '學習紀錄未載入';
      renderAll();
      setStatus(err.message, true);
    }
  }

  /** 重新讀取：移除 localStorage 中這個檔案的紀錄，重新走一次載入流程 */
  async function reloadLearningRecord() {
    if (!state.data) return;
    const ok = window.confirm(
      `確定要移除瀏覽器中「${recordStorageKey(session.recordKey)}」的學習紀錄，並從 learning_state 檔（或初始樣板）重新讀取嗎？\n尚未下載的作答紀錄會遺失。`,
    );
    if (!ok) return;
    session.clearRecord();
    await reloadCurrentRecord(() => `已重新讀取學習紀錄：${state.recordStatusText}`);
  }

  /** 清除全部：只清除目前主題在 localStorage 的學習紀錄與離線快取，再重新載入目前檔案的紀錄 */
  async function clearAllRecords() {
    const ok = window.confirm(
      `確定要清除瀏覽器中「${labels.topic}」主題的所有學習紀錄與離線快取嗎？（${namespacePrefix()}*）\n其他學習主題不受影響。\n尚未下載的作答紀錄都會遺失，目前的${labels.file}會從 learning_state 檔（或初始樣板）重新讀取。`,
    );
    if (!ok) return;
    let count;
    try {
      count = session.clearAllRecords();
      view.stage?.onStorageCleared?.(); // 自訂題目區在記憶體中的資料也一併清除
    } catch (err) {
      setStatus(`無法清除 localStorage：${err.message}`, true);
      return;
    }
    if (!state.data) {
      renderAll();
      setStatus(`已清除「${labels.topic}」主題在 localStorage 的 ${count} 筆資料`);
      return;
    }
    await reloadCurrentRecord(
      () => `已清除「${labels.topic}」主題在 localStorage 的 ${count} 筆資料；目前${labels.file}${state.recordStatusText}`,
    );
  }

  /**
   * 離線保存：所有內容檔（或 only 指定的一個）與學習紀錄檔存進 localStorage
   * @param {HTMLButtonElement} button
   * @param {string} [only] 只保存這個檔案（「離線保存本檔」）
   */
  async function preloadOffline(button, only) {
    if (!state.settings) return;
    button.disabled = true;
    state.metaExpanded = true;
    syncMetaPanel();
    try {
      const r = await preloadAllForOffline(
        state.settings,
        content.parse,
        (done, total) => setStatus(`離線保存中…（${done} / ${total} 個${labels.file}）`),
        { only },
      );
      state.files = r.files; // 檔案清單可能有更新
      for (const [path, title] of Object.entries(r.titles)) if (title) state.titles[path] = title;
      renderFileSelect();
      const parts = [
        `已快取 ${r.contentCached} / ${r.targets} 個${labels.file}`,
        `學習紀錄：新讀入 ${r.recordsLoaded} 份、保留瀏覽器既有 ${r.recordsKept} 份、沒有紀錄檔 ${r.recordsMissing} 份（離線時用初始樣板建立）`,
      ];
      if (r.failures.length) {
        setStatus(`離線保存完成，但有 ${r.failures.length} 個檔案失敗：${r.failures.join('、')}。${parts.join('；')}`, true);
      } else {
        setStatus(`離線保存完成，可以離線使用。${parts.join('；')}`);
      }
    } catch (err) {
      setStatus(`離線保存失敗：${err.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  function exportedRecord() {
    try {
      return session?.exportRecord() ?? null;
    } catch (err) {
      setStatus(err.message, true);
      return null;
    }
  }

  // ---------- 作答 ----------

  function answer(result) {
    if (!session?.question) return;
    const key = session.question.record.word_key;
    let outcome;
    try {
      outcome = session.answer(result);
    } catch (err) {
      // 例如紀錄已過期：已重新出題
      view.resetForQuestion();
      renderAll();
      setStatus(`${itemText(key)}：${err.message}`, true);
      return;
    }
    view.resetForQuestion();
    renderAll();
    const tierNote =
      outcome.fromTier === outcome.toTier ? `Tier ${outcome.toTier}` : `Tier ${outcome.fromTier} → Tier ${outcome.toTier}`;
    setStatus(`${itemText(key)}：${RESULT_LABELS[result]}（${tierNote}）`);
  }

  const answerKnown = () => answer(view.knownResult?.() ?? 'CORRECT');
  const answerUnknown = () => answer('WRONG');
  const answerSkip = () => answer('NEUTRAL');

  // ---------- 畫面 ----------

  function syncMetaPanel() {
    els.metaBody.classList.toggle('collapsed', !state.metaExpanded);
    els.toggleMetaPanelBtn.textContent = state.metaExpanded ? '▴ 收合統計' : '▾ 展開/收合統計';
  }

  function renderFileSelect() {
    const files = Array.from(new Set([state.path, ...state.files].filter(Boolean)));
    els.fileSelect.innerHTML = '';
    for (const path of files) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = state.titles[path] || extractFileName(path);
      opt.title = path;
      if (path === state.path) opt.selected = true;
      els.fileSelect.appendChild(opt);
    }
  }

  function renderSectionSelect() {
    const list = sections();
    els.sectionSelect.hidden = els.sectionLabel.hidden = list.length === 0;
    els.sectionSelect.innerHTML = '';
    for (const s of list) {
      const opt = document.createElement('option');
      opt.value = s.id;
      opt.textContent = s.label;
      if (s.id === state.section) opt.selected = true;
      els.sectionSelect.appendChild(opt);
    }
  }

  function renderHeaderInfo() {
    renderFileSelect();
    renderSectionSelect();
    els.recordPathCode.textContent = session?.recordKey
      ? `localStorage「${recordStorageKey(session.recordKey)}」／${state.recordPath}`
      : state.recordPath;
    els.recordStatus.textContent = `（${state.recordStatusText}）`;
    const pending = session?.newEventCount ?? 0;
    els.unsavedBadge.classList.toggle('clean', pending === 0);
    els.unsavedBadge.textContent =
      pending > 0 ? `● 有 ${pending} 筆新作答尚未下載（已保存在瀏覽器）` : '無新紀錄';
    els.reloadRecordBtn.disabled = !state.data;
  }

  function renderContentToolbar() {
    els.contentToolbar.innerHTML = '';
    for (const btn of view?.toolbarButtons ?? []) {
      const { label, active } = btn.render();
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.classList.toggle('active-toggle', !!active);
      el.addEventListener('click', () => {
        const message = btn.onClick();
        renderContentToolbar();
        renderCard();
        if (message) setStatus(message);
      });
      els.contentToolbar.appendChild(el);
    }
  }

  function renderStrategySelects() {
    if (!session) return;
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
    fill(
      els.strategySelect,
      session.strategies().map((s) => ({ value: s.strategy_id, label: s.strategy_name })),
      session.activeStrategyId,
    );
    fill(
      els.sortSelect,
      session.sortStrategies().map((s) => ({ value: s.sort_strategy_id, label: s.sort_strategy_name })),
      session.activeSortStrategyId,
    );
    els.strategySelect.disabled = !ready();
    const pending = session.pendingStrategy();
    els.strategyNote.textContent = pending ? `本輪結束後切換為「${pending.strategy_name}」` : '';
  }

  function renderStats() {
    const counts = session?.tierCounts();
    if (!counts) {
      els.statsStrip.innerHTML = '';
      return;
    }
    const items = [
      { label: '全部', value: counts.reduce((a, b) => a + b, 0) },
      ...TIERS.map((t, i) => ({ label: `Tier ${t} ${session.tierLabel(t)}`.trim(), value: counts[i] })),
    ];
    els.statsStrip.innerHTML = items
      .map((it) => `<div class="stat-mini">${escapeHtml(it.label)}<strong>${it.value}</strong></div>`)
      .join('');
  }

  function renderCycleBadge() {
    const p = session.cycleProgress();
    if (!p) return '<span class="pill-badge muted">隨機階層型：不分輪次</span>';
    const tail = p.remaining === 1 ? '這題答完就結算本輪' : `還剩 ${p.remaining} 題結算本輪`;
    return `<span class="pill-badge cycle" title="本輪共 ${p.size} 題">本輪第 ${p.current} / ${p.size} 題・${tail}</span>`;
  }

  function renderEmptyState(title, bodyHtml) {
    els.stageArena.innerHTML = `
      <div class="empty-state">
        <h2>${escapeHtml(title)}</h2>
        <p>${bodyHtml}</p>
      </div>`;
  }

  function renderCard() {
    if (stageActive()) {
      view.stage.render(els.stageArena, stageScope());
      return;
    }
    if (!state.data || !ready()) {
      renderEmptyState(
        state.recordStatusText === '載入中' ? '載入中…' : `尚未載入${labels.file}`,
        `系統會讀取 <code>${escapeHtml(state.path)}</code>，學習紀錄依序從瀏覽器、<code>${escapeHtml(
          state.recordPath,
        )}</code>、初始樣板取得。<br/>請確認檔案存在並透過 HTTP 伺服器開啟。`,
      );
      return;
    }
    const current = currentEntry();
    if (!current) {
      renderEmptyState(`目前沒有可以出題的${labels.item}`, `這個${labels.file}還沒有任何${labels.item}加入學習紀錄。`);
      return;
    }
    const { record } = session.question;
    const tierLabel = session.tierLabel(record.tier);
    const custom = !!view.customActions;
    els.stageArena.innerHTML = `
      ${
        custom
          ? ''
          : `<div class="swipe-hint-row">
        <span>⬅️ 滑左 / A / ←：不熟悉</span>
        <span>滑右 / D / →：熟悉 ➡️</span>
      </div>`
      }

      <div data-card class="flashcard${custom ? ' static' : ''}">
        <div class="card-top">
          <span class="pill-badge tier">Tier ${record.tier}${tierLabel ? `・${escapeHtml(tierLabel)}` : ''}</span>
          ${renderCycleBadge()}
        </div>
        <div data-card-body>${view.renderCard(current.entry, current.key)}</div>
      </div>
      ${custom ? '' : `
      <div class="action-bar">
        <button data-answer="unknown" class="bad-btn" type="button">⬅️ 不熟悉（滑左）</button>
        <button data-answer="skip" type="button" title="視為持平並換下一題">🎲 換一題</button>
        <button data-answer="known" class="good-btn" type="button">${escapeHtml(
          view.knownLabel?.() ?? '熟悉（滑右） ➡️',
        )}</button>
      </div>`}`;

    const card = els.stageArena.querySelector('[data-card]');
    view.bindCard(card, current.entry, current.key);
    if (custom) return; // 作答由內容模組處理（ctx.answer）
    attachSwipe(card, { onLeft: answerUnknown, onRight: answerKnown, ignoreSelector: view.swipeIgnoreSelector ?? 'button' });
    const actions = { unknown: answerUnknown, skip: answerSkip, known: answerKnown };
    els.stageArena.querySelectorAll('[data-answer]').forEach((btn) => {
      onTapInsideCard(btn, () => actions[btn.dataset.answer]());
    });
  }

  function renderLogPreview() {
    if (els.logPanel.hidden) return;
    const record = exportedRecord();
    els.logPreview.textContent = record
      ? JSON.stringify(record, null, 2)
      : `（瀏覽器中還沒有這個${labels.file}的學習紀錄）`;
  }

  function renderAll() {
    renderHeaderInfo();
    renderStrategySelects();
    renderStats();
    renderContentToolbar();
    renderCard();
    renderLogPreview();
  }

  // ---------- 事件 ----------

  els.toggleMetaPanelBtn.addEventListener('click', () => {
    state.metaExpanded = !state.metaExpanded;
    syncMetaPanel();
  });

  els.fileSelect.addEventListener('change', (e) => {
    const chosen = e.target.value;
    if (chosen && chosen !== state.path) openFile(chosen);
  });

  els.sectionSelect.addEventListener('change', async (e) => {
    const id = e.target.value;
    if (!state.data || id === state.section) return;
    const token = ++loadToken;
    stopSpeaking();
    state.preferredSection = id;
    useSection(id);
    renderAll();
    await openRecord(token);
  });

  els.strategySelect.addEventListener('change', (e) => {
    const id = e.target.value;
    if (!ready()) return;
    let outcome;
    try {
      outcome = session.requestStrategySwitch(id);
    } catch (err) {
      setStatus(err.message, true);
      return;
    }
    const name = session.strategyName(id);
    if (outcome === 'immediate') view.resetForQuestion(); // 出題計畫已改變，已重新出題
    renderAll();
    setStatus(
      outcome === 'immediate'
        ? `學習策略已切換為「${name}」`
        : `本輪已開始作答，學習策略將在本輪結束後切換為「${name}」`,
    );
  });

  els.sortSelect.addEventListener('change', (e) => {
    const id = e.target.value;
    try {
      session.switchSortStrategy(id);
    } catch (err) {
      setStatus(err.message, true);
      return;
    }
    renderAll();
    const name = session.sortStrategies().find((s) => s.sort_strategy_id === id)?.sort_strategy_name || id;
    setStatus(`排序策略已切換為「${name}」`);
  });

  els.downloadRecordBtn.addEventListener('click', () => {
    const record = exportedRecord();
    if (!record) {
      setStatus(`瀏覽器中還沒有這個${labels.file}的學習紀錄可以下載`, true);
      return;
    }
    const fileName = extractFileName(state.recordPath);
    downloadJson(fileName, record);
    session.newEventCount = 0;
    renderHeaderInfo();
    setStatus(`已下載學習紀錄：${fileName}（放到 ${state.settings.recordFolder}/ 資料夾即可作為之後的讀取來源）`);
  });

  els.reloadRecordBtn.addEventListener('click', reloadLearningRecord);
  els.clearAllRecordsBtn.addEventListener('click', clearAllRecords);
  els.preloadOfflineBtn.addEventListener('click', () => preloadOffline(els.preloadOfflineBtn));
  els.cacheCurrentBtn.addEventListener('click', () => {
    if (state.path) preloadOffline(els.cacheCurrentBtn, state.path);
  });

  els.toggleLogViewBtn.addEventListener('click', () => {
    els.logPanel.hidden = !els.logPanel.hidden;
    renderLogPreview();
  });

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (stageActive()) {
      view.stage.onKey?.(e);
      return;
    }
    const current = currentEntry();
    if (!current) return;
    if (view.onKey?.(e, current.entry, current.key)) return; // 內容模組自己的按鍵
    if (view.customActions) return;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') answerKnown();
    else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') answerUnknown();
  });

  // ---------- 啟動 ----------

  syncMetaPanel();
  if (migrated) setStatus(`已把舊版的 ${migrated} 筆 localStorage 資料歸類到「${labels.topic}」主題（${namespacePrefix()}*）`);
  try {
    state.settings = await loadSiteSettings(configUrl);
  } catch (err) {
    setStatus(`讀取網站設定失敗：${err.message}`, true);
    return;
  }

  view = content.createView({
    defaults: state.settings.defaults,
    setStatus,
    speak,
    stopSpeaking,
    answer: (result) => answer(result), // customActions 的內容模組用它交回作答結果
    rerender: () => {
      renderContentToolbar();
      renderCard();
    },
  });
  renderContentToolbar();

  try {
    state.files = await loadFileList(state.settings);
  } catch (err) {
    state.recordStatusText = '找不到檔案清單';
    renderAll();
    setStatus(err.message, true);
    return;
  }

  try {
    session = new ReviewSession({
      strategyConfigs: await loadStrategyConfigs(state.settings.strategies),
      sortStrategyId: state.settings.sortStrategyId,
      onSaveError: (msg) => setStatus(msg, true),
    });
  } catch (err) {
    renderAll();
    setStatus(`學習策略設定錯誤：${err.message}`, true);
    return;
  }

  // 下拉選單顯示內容檔的 title：背景讀取所有檔案（已讀過的會重複使用，不會重新下載）
  Promise.all(
    state.files.map(async (path) => {
      state.titles[path] = await loadContentTitle(path, content.parse);
      renderFileSelect();
    }),
  );
  await openFile(state.files[0]);
}
