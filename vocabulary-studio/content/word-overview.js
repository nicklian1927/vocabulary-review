// ============================================================
// 單字總覽：彈出視窗，一次列出目前單字檔的所有單字
//   每個單字只顯示三件事（避免資訊太多）：單字 → 常見組合字 → 中文意思
//   - 點單字發音
//   - 「🙈 隱藏中文」可以自我測驗；Esc、✕ 或點視窗外關閉
// ============================================================
import { escapeHtml } from '../../studio-shared/ui/dom.js';

/** 每個單字最多顯示幾個組合字（其餘以 +n 表示） */
const MAX_COLLOCATIONS = 3;

function wordHtml(entry, key, index) {
  const word = entry.word || key;
  const phrases = entry.collocations.map((c) => c.phrase);
  const shown = phrases.slice(0, MAX_COLLOCATIONS);
  const more = phrases.length - shown.length;
  const meaning = entry.word_class
    .map((c) => c.meaning_zh)
    .filter(Boolean)
    .join('；');
  return `
    <li class="ov-item">
      <div class="ov-head">
        <span class="ov-index">${index + 1}</span>
        <button class="ov-word" type="button" data-ov-say="${escapeHtml(word)}" title="點擊發音">${escapeHtml(word)}</button>
      </div>
      ${
        shown.length
          ? `<div class="ov-phrases">${shown
              .map((p) => `<span class="ov-phrase">${escapeHtml(p)}</span>`)
              .join('')}${more > 0 ? `<span class="ov-more">+${more}</span>` : ''}</div>`
          : ''
      }
      <div class="ov-zh">${escapeHtml(meaning || '—')}</div>
    </li>`;
}

/**
 * 開啟單字總覽。
 * @param {{ title: string, items: Record<string, any>, itemKeys: string[] }} data ctx.getData() 的結果
 * @param {{ speak: (text: string, rate?: number) => void, hideChinese?: boolean }} options
 */
export function openWordOverview(data, { speak, hideChinese = false }) {
  document.querySelector('dialog.word-overview')?.remove();
  const keys = data.itemKeys.filter((k) => data.items[k]);

  const dialog = document.createElement('dialog');
  dialog.className = 'word-overview';
  dialog.setAttribute('aria-label', '單字總覽');
  dialog.innerHTML = `
    <div class="ov-panel">
      <header class="ov-header">
        <div class="ov-title">
          <strong>${escapeHtml(data.title)}</strong>
          <span class="ov-count">${keys.length} 個單字</span>
        </div>
        <button class="ov-toggle" type="button" data-ov-zh></button>
        <button class="ov-close" type="button" data-ov-close aria-label="關閉">✕</button>
      </header>
      <ol class="ov-list">${keys.map((k, i) => wordHtml(data.items[k], k, i)).join('')}</ol>
    </div>`;

  let zhHidden = hideChinese;
  const toggle = dialog.querySelector('[data-ov-zh]');
  const syncZh = () => {
    dialog.classList.toggle('zh-hidden', zhHidden);
    toggle.textContent = zhHidden ? '👁 顯示中文' : '🙈 隱藏中文';
  };
  syncZh();

  toggle.addEventListener('click', () => {
    zhHidden = !zhHidden;
    syncZh();
  });
  dialog.querySelector('[data-ov-close]').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (e) => {
    const say = e.target.closest('[data-ov-say]');
    if (say) speak(say.dataset.ovSay, 0.95);
    else if (e.target === dialog) dialog.close(); // 點視窗外（背景）關閉
  });
  // 隱藏中文時，點中文那一行可以單獨看答案
  dialog.addEventListener('click', (e) => {
    const zh = e.target.closest('.ov-zh');
    if (zh && zhHidden) zh.classList.toggle('peek');
  });
  dialog.addEventListener('close', () => dialog.remove());

  document.body.appendChild(dialog);
  dialog.showModal();
  dialog.querySelector('.ov-list').scrollTop = 0;
}
