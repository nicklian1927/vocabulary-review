// ============================================================
// 單字聽寫頁面的框架（沒有學習策略、沒有 Tier：每個單字隨機輪詢）
//
//   頁首工具列：重新讀取紀錄、離線保存本檔、預載全部（離線用）、清除全部單字紀錄
//   設定列：    單字檔選單（已離線保存的標 ✓）、紀錄位置、內容開關（中文提示）
//   題目區：    content/dictation-stage.js
//
// 共用 studio-shared 的 core（設定、檔案清單、內容讀取、離線快取、依主題分類的 localStorage）與 styles。
// ============================================================
import { extractFileName, fetchJsonAndCache, isOfflineCached } from '../../studio-shared/core/fetch.js';
import { loadContentFile, loadContentTitle } from '../../studio-shared/core/content-loader.js';
import { loadFileList, loadSiteSettings } from '../../studio-shared/core/site-config.js';
import { clearNamespace, configureStorage, namespacePrefix, storageKey } from '../../studio-shared/core/storage.js';
import { escapeHtml } from '../../studio-shared/ui/dom.js';
import { speakText, stopSpeaking } from '../../studio-shared/ui/tts.js';
import { createDictationStage, DICTATION_KIND } from '../content/dictation-stage.js';

const CONCURRENCY = 4;

function frameHtml(content, labels) {
  const { file, topic } = labels;
  return `
  <div class="container">
    <header class="header">
      <h1>${escapeHtml(content.title)}</h1>
      <div class="toolbar">
        <button data-el="reloadBtn" type="button" title="重新讀取${escapeHtml(file)}與瀏覽器中保存的聽寫紀錄（不會清除紀錄）">🔄 重新讀取紀錄</button>
        <button data-el="cacheCurrentBtn" type="button" title="把目前這個${escapeHtml(file)}存進瀏覽器 localStorage，之後沒有網路也能使用">💾 離線保存本檔</button>
        <button data-el="cacheAllBtn" type="button" title="把所有${escapeHtml(file)}存進瀏覽器 localStorage，之後沒有網路也能使用">📥 預載全部（離線用）</button>
        <button data-el="clearAllBtn" type="button" title="只清除這個頁面在 localStorage 的資料（studio:${escapeHtml(content.id)}:*）：所有聽寫紀錄與離線快取">🗑 清除全部${escapeHtml(topic)}紀錄</button>
      </div>
    </header>

    <section class="panel">
      <div class="compact-bar">
        <div class="file-pill-line">
          <label for="dictFileSelect" class="field-label">${escapeHtml(file)}：</label>
          <select id="dictFileSelect" data-el="fileSelect" class="studio-select" aria-label="選擇${escapeHtml(file)}"></select>
          <span data-el="offlineBadge" class="pill-badge muted">未離線保存</span>
          <code data-el="recordKeyCode"></code>
        </div>
        <div class="toolbar">
          <span data-el="contentToolbar" class="toolbar"></span>
        </div>
      </div>
      <div data-el="statusToast" class="status-toast"></div>
    </section>

    <main data-el="stageArena" class="stage-arena"></main>
  </div>`;
}

/**
 * @param {object} options
 * @param {object} options.content content/vocabulary.js 的 dictationContent
 * @param {HTMLElement} [options.root]
 * @param {string} [options.configUrl]
 */
export async function createDictationStudio({ content, root = document.body, configUrl = './config.json' }) {
  const labels = { topic: content.id, file: '檔案', ...content.labels };
  configureStorage(content.id); // localStorage：studio:<content.id>:*
  document.title = content.documentTitle || content.title;
  document.body.dataset.theme = content.theme || content.id;
  root.innerHTML = frameHtml(content, labels);
  const els = Object.fromEntries([...root.querySelectorAll('[data-el]')].map((el) => [el.dataset.el, el]));

  const state = { settings: null, files: [], titles: {}, path: '', data: null };
  let stage = null;
  let loadToken = 0;

  function setStatus(msg, isError = false) {
    els.statusToast.textContent = msg;
    els.statusToast.classList.toggle('error', isError);
  }

  const speak = (text, rate = 1.0) => speakText(text, rate, setStatus, content.speechLang || 'en-US');
  const recordName = (path) => extractFileName(path).replace(/\.json$/i, '');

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
    els.recordKeyCode.textContent = state.path ? `localStorage「${storageKey(DICTATION_KIND, recordName(state.path))}」` : '';
    els.reloadBtn.disabled = !state.path;
  }

  function renderContentToolbar() {
    els.contentToolbar.innerHTML = '';
    for (const btn of stage?.toolbarButtons ?? []) {
      const { label, active } = btn.render();
      const el = document.createElement('button');
      el.type = 'button';
      el.textContent = label;
      el.classList.toggle('active-toggle', !!active);
      el.addEventListener('click', () => {
        const message = btn.onClick();
        renderContentToolbar();
        stage.redraw();
        if (message) setStatus(message);
      });
      els.contentToolbar.appendChild(el);
    }
  }

  function renderEmpty(title, bodyHtml = '') {
    els.stageArena.innerHTML = `<div class="empty-state"><h2>${escapeHtml(title)}</h2>${bodyHtml ? `<p>${bodyHtml}</p>` : ''}</div>`;
  }

  // ---------- 載入 ----------

  /** 載入單字檔與它的聽寫紀錄（啟動、切換檔案、重新讀取） */
  async function openFile(path) {
    const token = ++loadToken;
    stage.reset();
    state.path = path;
    state.data = null;
    renderFileSelect();
    renderEmpty('載入中…');
    try {
      const data = await loadContentFile(path, content.parse);
      if (token !== loadToken) return;
      state.data = data;
      state.titles[path] = data.title || extractFileName(path);
      renderFileSelect();
      const message = stage.open(els.stageArena, {
        key: recordName(path),
        title: state.titles[path],
        items: data.items,
        itemKeys: Object.keys(data.items),
      });
      setStatus(`已載入「${state.titles[path]}」（${Object.keys(data.items).length} 個單字）；${message}`);
    } catch (err) {
      if (token !== loadToken) return;
      renderEmpty(
        `無法載入${labels.file}`,
        `系統會讀取 <code>${escapeHtml(path)}</code>。離線時只能開啟已離線保存的${escapeHtml(labels.file)}。`,
      );
      setStatus(err.message, true);
    }
  }

  // ---------- 離線保存 ----------

  async function cacheUrls(urls, onProgress) {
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

  async function runCaching(button, getUrls, describe) {
    if (!state.settings) return;
    button.disabled = true;
    try {
      const urls = [state.settings.configUrl, state.settings.manifestUrl, ...(await getUrls())];
      const failures = await cacheUrls(urls, (done, total) => setStatus(`離線保存中…（${done} / ${total}）`));
      renderFileSelect();
      if (failures.length) setStatus(`離線保存完成，但有 ${failures.length} 個檔案失敗：${failures.join('、')}`, true);
      else setStatus(describe());
    } catch (err) {
      setStatus(`離線保存失敗：${err.message}`, true);
    } finally {
      button.disabled = false;
    }
  }

  // ---------- 事件 ----------

  els.fileSelect.addEventListener('change', (e) => {
    const chosen = e.target.value;
    if (chosen && chosen !== state.path) openFile(chosen);
  });

  els.reloadBtn.addEventListener('click', () => {
    if (state.path) openFile(state.path);
  });

  els.cacheCurrentBtn.addEventListener('click', () => {
    if (!state.path) return;
    runCaching(
      els.cacheCurrentBtn,
      async () => [state.path],
      () => `已離線保存「${state.titles[state.path] || extractFileName(state.path)}」，沒有網路也能使用`,
    );
  });

  els.cacheAllBtn.addEventListener('click', () => {
    runCaching(
      els.cacheAllBtn,
      async () => {
        state.files = await loadFileList(state.settings); // 清單可能有新檔案
        return state.files;
      },
      () => `已離線保存全部 ${state.files.length} 個${labels.file}，沒有網路也能使用`,
    );
  });

  els.clearAllBtn.addEventListener('click', async () => {
    const ok = window.confirm(
      `確定要清除瀏覽器中這個頁面的所有資料嗎？（${namespacePrefix()}*）\n所有${labels.file}的聽寫紀錄、累計成績與離線快取都會刪除，其他學習頁面不受影響。`,
    );
    if (!ok) return;
    let count;
    try {
      stage.reset();
      count = clearNamespace();
    } catch (err) {
      setStatus(`無法清除 localStorage：${err.message}`, true);
      return;
    }
    if (state.path) await openFile(state.path);
    setStatus(`已清除這個頁面在 localStorage 的 ${count} 筆資料；目前${labels.file}從第 1 輪開始`);
  });

  document.addEventListener('keydown', (e) => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (state.data) stage?.onKey(e);
  });

  window.addEventListener('pagehide', stopSpeaking);

  // ---------- 啟動 ----------

  renderEmpty('載入中…');
  try {
    state.settings = await loadSiteSettings(configUrl);
  } catch (err) {
    setStatus(`讀取網站設定失敗：${err.message}`, true);
    return;
  }
  stage = createDictationStage({ defaults: state.settings.defaults, setStatus, speak, stopSpeaking });
  renderContentToolbar();

  try {
    state.files = await loadFileList(state.settings);
  } catch (err) {
    renderEmpty(`找不到${labels.file}清單`);
    setStatus(`${err.message}。離線時請先在有網路時按「預載全部」。`, true);
    return;
  }
  // 下拉選單顯示單字檔的 title：背景讀取（已讀過的不會重新下載）
  Promise.all(
    state.files.map(async (path) => {
      state.titles[path] = await loadContentTitle(path, content.parse);
      renderFileSelect();
    }),
  );
  await openFile(state.files[0]);
}
