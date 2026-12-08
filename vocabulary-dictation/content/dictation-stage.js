// ============================================================
// 輸入學習模式（單字聽寫）：接手共用框架的題目區（view.stage，見 studio-shared/README.md）
//
//   聽單字發音 → 輸入單字 → 檢查
//     - 答對：翻開卡片確認，自動換下一張
//     - 輸入錯誤：可以再試，但本輪這個字算答錯，本輪稍後會再測一次
//     - 翻卡：看答案，同樣算答錯、本輪稍後再測一次
//   一輪結束 → 總整理；下一輪答錯的字多出現幾次，直到某一輪全部答對
//
// 輪次與結果存在 localStorage：studio:<主題>:dictation:<檔名>（每個單字檔 / 分區各一份）
// ============================================================
import { getItem, removeItem, setItem, storageKey, STORAGE_KINDS } from '../../studio-shared/core/storage.js';
import { escapeHtml, onTapInsideCard } from '../../studio-shared/ui/dom.js';
import {
  advance,
  createDictation,
  currentKey,
  isCorrectAnswer,
  isUsableState,
  markMiss,
  markPass,
  nextRound,
  nextWeights,
  progress,
} from '../core/dictation-round.js';

const KIND = STORAGE_KINDS.dictation;
const MODE_PREF = 'dictation-mode';
const AUTO_NEXT_MS = 800;

const percent = (n, total) => (total ? Math.round((n / total) * 100) : 0);

/**
 * @param {{ defaults: object, setStatus: Function, speak: Function, stopSpeaking: Function }} ctx
 */
export function createDictationStage({ defaults, setStatus, speak, stopSpeaking }) {
  const ui = {
    enabled: readPref() ?? defaults.dictationMode === true,
    showHint: defaults.dictationMeaningHint === true, // 卡片正面顯示中文提示
  };
  let scope = null; // 共用框架交來的 { key, title, items, itemKeys }
  let state = null; // dictation-round.js 的狀態
  let arena = null;
  let card = freshCard();
  let autoNextTimer = 0;
  let spokenToken = '';

  function freshCard() {
    return { input: '', solved: false, flipped: false, lastWrong: '', shake: false };
  }

  function readPref() {
    const v = getItem('pref', MODE_PREF);
    return v === null ? null : v === '1';
  }

  // ---------- 保存 ----------

  function save() {
    if (!scope || !state) return;
    try {
      setItem(KIND, scope.key, JSON.stringify(state));
    } catch (err) {
      setStatus(`無法寫入 localStorage「${storageKey(KIND, scope.key)}」：${err.message}`, true);
    }
  }

  function loadState() {
    let stored = null;
    try {
      stored = JSON.parse(getItem(KIND, scope.key) ?? 'null');
    } catch {
      stored = null;
    }
    if (isUsableState(stored, scope.itemKeys)) {
      state = stored;
      return;
    }
    if (stored) setStatus('單字檔的單字有變動，聽寫紀錄已重新開始');
    state = createDictation(scope.itemKeys);
    save();
  }

  /** 切換檔案 / 分區時載入那一份聽寫紀錄 */
  function useScope(next) {
    if (scope?.key === next.key && scope.itemKeys.length === next.itemKeys.length && state) {
      scope = next;
      return;
    }
    clearTimeout(autoNextTimer);
    scope = next;
    card = freshCard();
    loadState();
  }

  // ---------- 動作 ----------

  const entryOf = (key) => scope.items[key];
  const wordOf = (key) => entryOf(key)?.word || key;

  function play(rate = 1.0) {
    const key = currentKey(state);
    if (key) speak(wordOf(key), rate);
  }

  function goNext() {
    clearTimeout(autoNextTimer);
    if (!currentKey(state)) return;
    advance(state);
    save();
    card = freshCard();
    draw();
  }

  function check() {
    const key = currentKey(state);
    if (!key) return;
    if (card.solved || card.flipped) {
      goNext();
      return;
    }
    if (!card.input.trim()) {
      play();
      return;
    }
    if (isCorrectAnswer(card.input, wordOf(key))) {
      const hadMiss = state.cardMissed;
      markPass(state);
      save();
      card.solved = true;
      draw();
      if (!hadMiss) autoNextTimer = setTimeout(goNext, AUTO_NEXT_MS);
      return;
    }
    markMiss(state);
    save();
    card.lastWrong = card.input;
    card.shake = true;
    draw();
    play(0.85);
  }

  function flip() {
    if (!currentKey(state) || card.solved || card.flipped) return;
    markMiss(state);
    save();
    card.flipped = true;
    draw();
    play();
  }

  function restart() {
    const ok = window.confirm(`確定要清除「${scope.title}」的聽寫紀錄，從第 1 輪重新測試嗎？`);
    if (!ok) return;
    clearTimeout(autoNextTimer);
    removeItem(KIND, scope.key);
    state = createDictation(scope.itemKeys);
    save();
    card = freshCard();
    spokenToken = '';
    draw();
    setStatus(`已清除聽寫紀錄，「${scope.title}」從第 1 輪重新測試`);
  }

  function startNextRound() {
    nextRound(state);
    save();
    card = freshCard();
    draw();
  }

  // ---------- 畫面 ----------

  function meaningsHtml(entry) {
    const list = entry?.word_class ?? [];
    if (!list.length) return '<div class="dict-muted">（沒有中文釋義）</div>';
    return list
      .map(
        (c) =>
          `<div>${c.pos ? `<span class="word-pos">${escapeHtml(c.pos)}</span> ` : ''}${escapeHtml(c.meaning_zh || '')}</div>`,
      )
      .join('');
  }

  function testingHtml() {
    const key = currentKey(state);
    const entry = entryOf(key);
    const { current, total } = progress(state);
    const open = card.solved || card.flipped;
    const retest = state.cardMissed || (state.stats[key]?.errors > 0 && !open);
    let feedback = '';
    if (card.solved) {
      feedback = state.cardMissed
        ? '<div class="dict-feedback good">✓ 答對了！這個字本輪錯過，稍後會再測一次</div>'
        : '<div class="dict-feedback good">✓ 答對了！</div>';
    } else if (card.flipped) {
      feedback = '<div class="dict-feedback bad">已翻卡：算答錯，本輪稍後會再測一次，下一輪也會多出現</div>';
    } else if (card.lastWrong) {
      feedback = `<div class="dict-feedback bad">✗「${escapeHtml(card.lastWrong)}」不正確，再聽一次試試（本輪算答錯）</div>`;
    }

    return `
      <div class="dict-card ${open ? 'is-open' : ''} ${card.solved ? 'is-solved' : ''} ${card.flipped ? 'is-flipped' : ''} ${card.shake ? 'shake' : ''}">
        <div class="dict-top">
          <span class="pill-badge tier">第 ${state.round} 輪</span>
          <span class="pill-badge cycle" title="答錯的字會排回本輪稍後，總張數會增加">${current} / ${total}</span>
          ${retest ? '<span class="pill-badge unsaved">重新測試</span>' : ''}
          <span class="dict-spacer"></span>
          <button data-dict="restart" type="button" class="dict-ghost" title="清除這個單字檔的聽寫紀錄，從第 1 輪開始">↺ 重新測試</button>
        </div>

        <div class="dict-face">
          ${
            open
              ? `<div class="dict-word">${escapeHtml(wordOf(key))}</div>
                 ${entry?.ipa ? `<div class="word-ipa">${escapeHtml(entry.ipa)}</div>` : ''}
                 <div class="dict-meaning">${meaningsHtml(entry)}</div>`
              : `<div class="dict-mystery">?</div>
                 ${ui.showHint ? `<div class="dict-meaning dict-hint">${meaningsHtml(entry)}</div>` : ''}`
          }
          <div class="dict-audio">
            <button data-dict="play" type="button" class="dict-play" title="再聽一次（↑）">🔊</button>
            <button data-dict="slow" type="button" title="慢速（↓）">🐢 慢速</button>
          </div>
        </div>

        <form data-dict-form class="dict-form" autocomplete="off">
          <input data-dict-input class="dict-input" type="text" inputmode="latin" autocomplete="off" autocorrect="off"
            autocapitalize="off" spellcheck="false" placeholder="${open ? '按 Enter 下一張' : '聽到的單字…'}"
            value="${escapeHtml(card.input)}" aria-label="輸入聽到的單字" />
          <button type="submit" class="${open ? 'good-btn' : 'primary'}">${open ? '下一張 ➡️' : '檢查'}</button>
        </form>

        ${feedback}

        <div class="dict-bottom">
          <span class="dict-muted">Enter 檢查・↑ 重聽・↓ 慢速</span>
          ${open ? '' : '<button data-dict="flip" type="button" class="bad-btn" title="看答案，算答錯">🃏 翻卡（算答錯）</button>'}
        </div>
      </div>`;
  }

  function historyHtml() {
    if (state.history.length < 2) return '';
    return `
      <div class="section-block">
        <div class="section-title">各輪紀錄</div>
        <div class="dict-history">${state.history
          .map(
            (h) => `<div class="stat-mini">第 ${h.round} 輪<strong>${percent(h.correct.length, h.total)}%</strong>
              <span class="dict-muted">（錯 ${h.wrong.length}）</span></div>`,
          )
          .join('')}</div>
      </div>`;
  }

  function summaryHtml() {
    const r = state.history[state.history.length - 1];
    const complete = state.phase === 'complete';
    const weights = complete ? {} : nextWeights(state);
    const wrongHtml = r.wrong
      .map(
        ({ key, errors }) => `
        <div class="item-card">
          <div class="item-copy">
            <div class="related-head">
              <span class="item-en">${escapeHtml(wordOf(key))}</span>
              ${entryOf(key)?.ipa ? `<span class="related-ipa">${escapeHtml(entryOf(key).ipa)}</span>` : ''}
              <span class="pill-badge unsaved">錯 ${errors} 次・下一輪出現 ${weights[key]} 次</span>
            </div>
            <div class="item-zh">${(entryOf(key)?.word_class ?? []).map((c) => escapeHtml(c.meaning_zh)).filter(Boolean).join('；')}</div>
          </div>
          <div class="card-controls">
            <button class="mini-play" type="button" data-say="${escapeHtml(wordOf(key))}">🔊</button>
          </div>
        </div>`,
      )
      .join('');
    const correctHtml = r.correct
      .map((key) => `<button class="dict-chip" type="button" data-say="${escapeHtml(wordOf(key))}">${escapeHtml(wordOf(key))}</button>`)
      .join('');

    return `
      <div class="dict-card dict-summary">
        <div class="dict-top">
          <span class="pill-badge tier">第 ${r.round} 輪總整理</span>
          <span class="dict-spacer"></span>
          <button data-dict="restart" type="button" class="dict-ghost">↺ 重新測試</button>
        </div>
        ${complete ? `<div class="dict-done">🎉 全部正確！第 ${r.round} 輪每個字都一次答對</div>` : ''}
        <div class="stats-strip dict-stats">
          <div class="stat-mini">單字<strong>${r.total}</strong></div>
          <div class="stat-mini">測驗張數<strong>${r.cards}</strong></div>
          <div class="stat-mini">答對<strong class="dict-good">${r.correct.length}</strong></div>
          <div class="stat-mini">答錯<strong class="dict-bad">${r.wrong.length}</strong></div>
          <div class="stat-mini">正確率<strong>${percent(r.correct.length, r.total)}%</strong></div>
        </div>
        ${
          r.wrong.length
            ? `<div class="section-block"><div class="section-title">答錯（${r.wrong.length}）</div><div class="item-list">${wrongHtml}</div></div>`
            : ''
        }
        ${
          r.correct.length
            ? `<div class="section-block"><div class="section-title">答對（${r.correct.length}）</div><div class="dict-chips">${correctHtml}</div></div>`
            : ''
        }
        ${historyHtml()}
        <div class="dict-summary-actions">
          ${
            complete
              ? '<button data-dict="restart" type="button" class="primary">↺ 重新測試</button>'
              : '<button data-dict="next-round" type="button" class="primary">▶ 繼續下一輪（Enter）</button>'
          }
        </div>
      </div>`;
  }

  function bind() {
    const actions = {
      play: () => play(1.0),
      slow: () => play(0.65),
      flip,
      restart,
      'next-round': startNextRound,
    };
    arena.querySelectorAll('[data-dict]').forEach((btn) => onTapInsideCard(btn, () => actions[btn.dataset.dict]?.()));
    arena.querySelectorAll('[data-say]').forEach((btn) => onTapInsideCard(btn, () => speak(btn.dataset.say, 0.95)));

    const input = arena.querySelector('[data-dict-input]');
    const form = arena.querySelector('[data-dict-form]');
    if (!input || !form) return;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      check();
    });
    input.addEventListener('input', () => {
      card.input = input.value;
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        play(1.0);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        play(0.65);
      }
    });
    const cardEl = arena.querySelector('.dict-card');
    cardEl?.addEventListener('animationend', () => cardEl.classList.remove('shake'));
    card.shake = false;
    input.focus({ preventScroll: true });
    if (card.lastWrong && !card.solved && !card.flipped) input.select();
  }

  /** 畫出目前的階段；換到新卡片時自動播放發音 */
  function draw() {
    if (!arena || !scope) return;
    if (!scope.itemKeys.length) {
      arena.innerHTML = '<div class="empty-state"><h2>這個單字檔沒有單字</h2></div>';
      return;
    }
    arena.innerHTML = state.phase === 'testing' ? testingHtml() : summaryHtml();
    bind();
    const token = `${scope.key}:${state.round}:${state.pos}:${state.phase}`;
    if (state.phase === 'testing' && token !== spokenToken) {
      spokenToken = token;
      setTimeout(() => play(1.0), 150);
    }
  }

  return {
    /** 工具列按鈕：切換模式、中文提示 */
    toolbarButtons: [
      {
        render: () => ({ label: `⌨️ 輸入學習模式：${ui.enabled ? '開' : '關'}`, active: ui.enabled }),
        onClick: () => {
          ui.enabled = !ui.enabled;
          clearTimeout(autoNextTimer);
          stopSpeaking();
          spokenToken = '';
          try {
            setItem('pref', MODE_PREF, ui.enabled ? '1' : '0');
          } catch {
            // 偏好設定存不進去不影響使用
          }
          return ui.enabled ? '已切換為輸入學習模式：聽發音、輸入單字' : '已切換回單字卡複習模式';
        },
      },
      {
        render: () => ({ label: `💡 聽寫中文提示：${ui.showHint ? '開' : '關'}`, active: ui.showHint }),
        onClick: () => {
          ui.showHint = !ui.showHint;
          return ui.showHint ? '聽寫卡片會顯示中文提示' : '聽寫卡片不顯示中文提示';
        },
      },
    ],

    /** 共用框架的自訂題目區介面 */
    stage: {
      active: () => ui.enabled,
      render(arenaEl, nextScope) {
        arena = arenaEl;
        useScope(nextScope);
        draw();
      },
      /** 焦點不在輸入框時的按鍵 */
      onKey(e) {
        if (!state) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          if (state.phase === 'summary') startNextRound();
          else if (card.solved || card.flipped) goNext();
          else arena?.querySelector('[data-dict-input]')?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          play(1.0);
        } else if (state.phase === 'testing' && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          arena?.querySelector('[data-dict-input]')?.focus(); // 直接打字就進入輸入框
        }
      },
      /** 「清除全部單字紀錄」之後：記憶體中的聽寫紀錄也重新開始 */
      onStorageCleared() {
        clearTimeout(autoNextTimer);
        scope = null;
        state = null;
        card = freshCard();
        spokenToken = '';
      },
    },
  };
}

