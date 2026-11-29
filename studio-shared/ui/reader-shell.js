// ============================================================
// 閱讀型頁面的共用框架（不作答、沒有學習紀錄；例如文章閱讀）
//
//   頁首工具列：離線保存本篇、離線保存全部、清除全部<主題>離線資料
//   設定列：    檔案選單（已離線保存的標 ✓）、離線狀態、朗讀語音、內容模組的開關
//   內容區：    由內容模組 render / bind
//
// 與作答型框架（studio-shell.js）共用 core（設定、檔案清單、內容讀取、離線快取、依主題分類的 localStorage）
// 與 styles（tokens / base / layout / components）。內容模組的介面見 studio-shared/README.md。
// ============================================================
import { extractFileName, fetchJsonAndCache, isOfflineCached } from '../core/fetch.js';
import { loadContentFile, loadContentTitle } from '../core/content-loader.js';
import { loadFileList, loadSiteSettings } from '../core/site-config.js';
import {
  clearNamespace,
  configureStorage,
  getItem,
  namespacePrefix,
  setItem,
  STORAGE_KINDS,
} from '../core/storage.js';
import { escapeHtml } from './dom.js';
import { listVoices, onVoicesChanged, speakText, stopSpeaking } from './tts.js';

const CONCURRENCY = 4;

function frameHtml(content, labels) {
  const { file, topic } = labels;
  return `
  <div class="container">
    <header class="header">
      <h1>${escapeHtml(content.title)}</h1>
      <div class="toolbar">
        <button data-el="cacheCurrentBtn" type="button" title="把目前這篇存進瀏覽器 localStorage，離線時也能閱讀">💾 離線保存本篇</button>
        <button data-el="cacheAllBtn" class="primary" type="button" title="把清單中所有${escapeHtml(file)}存進瀏覽器 localStorage">📥 離線保存全部${escapeHtml(file)}</button>
        <button data-el="clearAllBtn" type="button" title="只清除「${escapeHtml(topic)}」主題在 localStorage 的資料（studio:${escapeHtml(content.id)}:*），其他學習主題不受影響">🗑 清除全部${escapeHtml(topic)}離線資料</button>
      </div>
    </header>

    <section class="panel">
      <div class="compact-bar">
        <div class="file-pill-line">
          <label for="readerFileSelect" class="field-label">${escapeHtml(file)}：</label>
          <select id="readerFileSelect" data-el="fileSelect" class="studio-select" aria-label="選擇${escapeHtml(file)}"></select>
          <span data-el="offlineBadge" class="pill-badge muted">未離線保存</span>
        </div>
        <div class="strategy-line">
          <label for="readerVoiceSelect" class="field-label">朗讀語音：</label>
          <select id="readerVoiceSelect" data-el="voiceSelect" class="studio-select" aria-label="選擇朗讀語音"></select>
          <span data-el="contentToolbar" class="toolbar"></span>
        </div>
      </div>
      <div data-el="statusToast" class="status-toast"></div>
    </section>

    <main data-el="stage" class="reader-stage"></main>
  </div>`;
}

/**
 * 建立閱讀型頁面。
 * @param {object} options
 * @param {object} options.content 閱讀型內容模組（見 studio-shared/README.md）
 * @param {HTMLElement} [options.root]
 * @param {string} [options.configUrl]
 */
export async function createReaderStudio({ content, root = document.body, configUrl = './config.json' }) {
  const labels = { topic: content.id, file: '檔案', ...content.labels };
  configureStorage(content.id); // localStorage：studio:<content.id>:*
  document.title = content.documentTitle || content.title;
  document.body.dataset.theme = content.theme || content.id;
  root.innerHTML = frameHtml(content, labels);
  const els = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((el) => [el.dataset.el, el]));
  const speechLang = content.speechLang || 'en-US';

  let view = null;
  let loadToken = 0;
  const state = { settings: null, files: [], titles: {}, path: '', data: null, voiceName: '' };

  function setStatus(msg, isError = false) {
    els.statusToast.textContent = msg;
    els.statusToast.classList.toggle('error', isError);
  }

  // ---------- 朗讀語音 ----------

  try {
    state.voiceName = getItem(STORAGE_KINDS.pref, 'voice') || '';
  } catch {
    state.voiceName = '';
  }

  function voices() {
    return listVoices(speechLang.slice(0, 2));
  }

  function currentVoice() {
    return voices().find((v) => v.name === state.voiceName) ?? null;
  }

  function renderVoiceSelect() {
    const list = voices();
    els.voiceSelect.innerHTML = '';
    const auto = document.createElement('option');
    auto.value = '';
    auto.textContent = list.length ? '系統預設' : '（沒有可用的英文語音）';
    els.voiceSelect.appendChild(auto);
    for (const v of list) {
      const opt = document.createElement('option');
      opt.value = v.name;
      opt.textContent = `${v.name}（${v.lang}）`;
      if (v.name === state.voiceName) opt.selected = true;
      els.voiceSelect.appendChild(opt);
    }
  }

  const speak = (text, rate = 1.0, { onEnd } = {}) =>
    speakText(text, rate, setStatus, speechLang, { voice: currentVoice(), onEnd });

  // ---------- 畫面 ----------

  function renderFileSelect() {
    const files = Array.from(new Set([state.path, ...state.files].filter(Boolean)));
    els.fileSelect.innerHTML = '';
    for (const path of files) {
      const opt = document.createElement('option');
      opt.value = path;
      opt.textContent = `${isOfflineCached(path) ? '✓ ' : ''}${state.titles[path] || extractFileName(path)}`;
      opt.title = path;
      if (path === state.path) opt.selected = true;
      els.fileSelect.appendChild(opt);
    }
    const cached = state.path && isOfflineCached(state.path);
    els.offlineBadge.className = `pill-badge ${cached ? 'cycle' : 'muted'}`;
    els.offlineBadge.textContent = cached ? '✓ 已離線保存' : '未離線保存';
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
        renderStage();
        if (message) setStatus(message);
      });
      els.contentToolbar.appendChild(el);
    }
  }

  function renderStage() {
    if (!state.data) {
      els.stage.innerHTML = `
        <div class="empty-state">
          <h2>${state.path ? '載入中…' : `尚未載入${escapeHtml(labels.file)}`}</h2>
          <p>系統會讀取 <code>${escapeHtml(state.path || state.settings?.manifestUrl || '')}</code>。<br/>
          離線時會改用瀏覽器中已保存的內容。</p>
        </div>`;
      return;
    }
    els.stage.innerHTML = view.render(state.data);
    view.bind(els.stage.firstElementChild, state.data);
  }

  // ---------- 載入 ----------

  async function openFile(path) {
    const token = ++loadToken;
    view?.reset?.();
    state.path = path;
    state.data = null;
    renderFileSelect();
    renderStage();
    try {
      const data = await loadContentFile(path, content.parse);
      if (token !== loadToken) return;
      state.data = data;
      state.titles[path] = data.title || extractFileName(path);
      renderFileSelect();
      renderStage();
      setStatus(`已載入「${state.titles[path]}」${isOfflineCached(path) ? '（已離線保存）' : ''}`);
    } catch (err) {
      if (token !== loadToken) return;
      renderStage();
      setStatus(`${err.message}。離線時只能開啟已離線保存的${labels.file}。`, true);
    }
  }

  // ---------- 離線保存 ----------

  /** 依序存進離線快取，回傳失敗清單 */
  async function cacheUrls(urls, onProgress = () => {}) {
    const failures = [];
    const queue = [...urls];
    let done = 0;
    const worker = async () => {
      while (queue.length) {
        const url = queue.shift();
        try {
          await fetchJsonAndCache(url);
        } catch (err) {
          failures.push(`${extractFileName(url)}（${err.message}）`);
        }
        onProgress(++done, urls.length);
      }
    };
    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
    return failures;
  }

  /** 頁面啟動需要的檔案：設定與清單（離線時才能開啟頁面與選單） */
  const baseUrls = () => [state.settings.configUrl, state.settings.manifestUrl];

  async function runCaching(button, urls, describe) {
    button.disabled = true;
    try {
      const failures = await cacheUrls(urls, (done, total) => setStatus(`離線保存中…（${done} / ${total}）`));
      renderFileSelect();
      if (failures.length) setStatus(`離線保存完成，但有 ${failures.length} 個檔案失敗：${failures.join('、')}`, true);
      else setStatus(describe());
    } finally {
      button.disabled = false;
    }
  }

  els.cacheCurrentBtn.addEventListener('click', () => {
    if (!state.path) return;
    runCaching(
      els.cacheCurrentBtn,
      [...baseUrls(), state.path],
      () => `已離線保存「${state.titles[state.path] || extractFileName(state.path)}」，沒有網路也能閱讀`,
    );
  });

  els.cacheAllBtn.addEventListener('click', async () => {
    // 先重新讀取清單（可能有新文章）
    try {
      state.files = await loadFileList(state.settings);
    } catch (err) {
      setStatus(err.message, true);
      return;
    }
    runCaching(
      els.cacheAllBtn,
      [...baseUrls(), ...state.files],
      () => `已離線保存全部 ${state.files.length} 篇${labels.file}，沒有網路也能閱讀`,
    );
  });

  els.clearAllBtn.addEventListener('click', () => {
    const ok = window.confirm(
      `確定要清除瀏覽器中「${labels.topic}」主題的所有離線資料嗎？（${namespacePrefix()}*）\n其他學習主題不受影響；清除後離線時將無法閱讀。`,
    );
    if (!ok) return;
    const count = clearNamespace();
    state.voiceName = '';
    renderVoiceSelect();
    renderFileSelect();
    setStatus(`已清除「${labels.topic}」主題在 localStorage 的 ${count} 筆資料`);
  });

  // ---------- 事件 ----------

  els.fileSelect.addEventListener('change', (e) => {
    const chosen = e.target.value;
    if (chosen && chosen !== state.path) openFile(chosen);
  });

  els.voiceSelect.addEventListener('change', (e) => {
    state.voiceName = e.target.value;
    try {
      setItem(STORAGE_KINDS.pref, 'voice', state.voiceName);
    } catch {
      // 存不進去也不影響這次使用
    }
    setStatus(state.voiceName ? `朗讀語音：${state.voiceName}` : '朗讀語音：系統預設');
  });

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (state.data) view?.onKey?.(e, state.data);
  });

  window.addEventListener('pagehide', stopSpeaking);

  // ---------- 啟動 ----------

  renderVoiceSelect();
  onVoicesChanged(renderVoiceSelect);
  renderStage();

  state.settings = await loadSiteSettings(configUrl);
  view = content.createView({
    defaults: state.settings.defaults,
    setStatus,
    speak,
    stopSpeaking,
    rerender: () => {
      renderContentToolbar();
      renderStage();
    },
  });
  renderContentToolbar();

  try {
    state.files = await loadFileList(state.settings);
  } catch (err) {
    renderStage();
    setStatus(`${err.message}。離線時請先在有網路時按「離線保存」。`, true);
    return;
  }
  // 下拉選單顯示標題：背景讀取（已離線保存的會從快取取得）
  Promise.all(
    state.files.map(async (path) => {
      state.titles[path] = await loadContentTitle(path, content.parse);
      renderFileSelect();
    }),
  );
  await openFile(state.files[0]);
}
