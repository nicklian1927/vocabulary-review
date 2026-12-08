// ============================================================
// 單字聽寫的題目區：卡牌、輸入、翻卡、本輪結果、累計成績
//
//   聽單字發音 → 輸入單字 → 檢查
//     - 答對：翻開卡片確認，自動換下一張
//     - 輸入錯誤：可以再試，但本輪這個字算答錯，本輪稍後會再測一次
//     - 翻卡：看答案，同樣算答錯、本輪稍後再測一次
//   一輪結束 → 本輪結果 + 累計成績；下一輪每個字出現 1 + 累計錯誤次數（錯誤只累積不減少）
//
// 紀錄存在 localStorage：studio:<主題>:dictation:<檔名>（每個單字檔一份）
// ============================================================
import { getItem, removeItem, setItem, storageKey } from '../../studio-shared/core/storage.js';
import { escapeHtml, onTapInsideCard } from '../../studio-shared/ui/dom.js';
import {
  advance,
  createDictation,
  cumulativeSummary,
  currentKey,
  isCorrectAnswer,
  isUsableState,
  markMiss,
  nextPlan,
  nextRound,
  progress,
} from '../core/dictation-round.js';

export const DICTATION_KIND = 'dictation';
const AUTO_NEXT_MS = 800;

const percent = (ratio) => (ratio === null || ratio === undefined ? '—' : `${Math.round(ratio * 100)}%`);
const STATUS_LABELS = {
  new: { text: '未測', cls: 'muted' },
  perfect: { text: '全對', cls: 'cycle' },
  missed: { text: '累積錯誤', cls: 'unsaved' },
};

/**
 * @param {{ defaults: object, setStatus: Function, speak: Function, stopSpeaking: Function }} ctx
 */
export function createDictationStage({ defaults, setStatus, speak, stopSpeaking }) {
  const ui = {
    showHint: defaults.dictationMeaningHint === true, // 卡片正面顯示中文提示
    showCumulative: false, // 作答中是否展開累計成績
  };
  let scope = null; // { key, title, items, itemKeys }
  let state = null; // dictation-round.js 的狀態
  let arena = null;
  let card = freshCard();
  let autoNextTimer = 0;
  let spokenToken = '';

  function freshCard() {
    return { input: '', solved: false, flipped: false, lastWrong: '', shake: false };
  }

  // ---------- 保存 ----------

  function save() {
    if (!scope || !state) return;
    try {
      setItem(DICTATION_KIND, scope.key, JSON.stringify(state));
    } catch (err) {
      setStatus(`無法寫入 localStorage「${storageKey(DICTATION_KIND, scope.key)}」：${err.message}`, true);
    }
  }

  /** 從 localStorage 讀取；沒有、格式不符或單字有增減時重新開始。回傳來源說明 */
  function loadState() {
    let stored = null;
    try {
      stored = JSON.parse(getItem(DICTATION_KIND, scope.key) ?? 'null');
    } catch {
      stored = null;
    }
    if (isUsableState(stored, scope.itemKeys)) {
      state = stored;
      return `已讀取瀏覽器中的聽寫紀錄（第 ${state.round} 輪）`;
    }
    state = createDictation(scope.itemKeys);
    save();
    return stored ? '單字檔的單字有變動，聽寫紀錄已重新開始' : '沒有聽寫紀錄，從第 1 輪開始';
  }

  // ---------- 動作 ----------

  const entryOf = (key) => scope.items[key];
  const wordOf = (key) => entryOf(key)?.word || key;
  const meaningText = (key) =>
    (entryOf(key)?.word_class ?? [])
      .map((c) => c.meaning_zh)
      .filter(Boolean)
      .join('；');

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
    if (state.phase === 'summary') {
      const r = state.history[state.history.length - 1];
      setStatus(`第 ${r.round} 輪結束：答對 ${r.correct.length}、答錯 ${r.wrong.length}`);
    }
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
      card.solved = true;
      draw();
      if (!state.cardMissed) autoNextTimer = setTimeout(goNext, AUTO_NEXT_MS);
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
    const ok = window.confirm(`確定要清除「${scope.title}」的聽寫紀錄（含累計成績），從第 1 輪重新測試嗎？`);
    if (!ok) return;
    clearTimeout(autoNextTimer);
    removeItem(DICTATION_KIND, scope.key);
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

  function restartBtn(cls = 'dict-ghost') {
    return `<button data-dict="restart" type="button" class="${cls}" title="清除這個單字檔的聽寫紀錄與累計成績，從第 1 輪開始">↺ 重新測試</button>`;
  }

  function testingHtml() {
    const key = currentKey(state);
    const entry = entryOf(key);
    const { current, total } = progress(state);
    const open = card.solved || card.flipped;
    const t = state.totals[key];
    const isRetest = state.stats[key]?.errors > 0 && !state.cardMissed; // 本輪錯過、排回來的卡
    const pastErrors = t?.errors ?? 0; // 之前輪次累積的錯誤
    let feedback = '';
    if (card.solved) {
      feedback = state.cardMissed
        ? '<div class="dict-feedback good">✓ 答對了！這張先前錯過，本輪稍後會再測一次</div>'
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
          ${isRetest ? '<span class="pill-badge unsaved">本輪重測</span>' : ''}
          ${pastErrors ? `<span class="pill-badge unsaved" title="之前輪次累積的錯誤次數">累積錯 ${pastErrors} 次</span>` : ''}
          <span class="dict-spacer"></span>
          ${restartBtn()}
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
          <input data-dict-input class="dict-input" type="text" autocomplete="off" autocorrect="off"
            autocapitalize="off" spellcheck="false" placeholder="${open ? '按 Enter 下一張' : '聽到的單字…'}"
            value="${escapeHtml(card.input)}" aria-label="輸入聽到的單字" />
          <button type="submit" class="${open ? 'good-btn' : 'primary'}">${open ? '下一張 ➡️' : '檢查'}</button>
        </form>

        ${feedback}

        <div class="dict-bottom">
          <span class="dict-muted">Enter 檢查・↑ 重聽・↓ 慢速</span>
          ${open ? '' : '<button data-dict="flip" type="button" class="bad-btn" title="看答案，算答錯">🃏 翻卡（算答錯）</button>'}
        </div>
      </div>
      ${cumulativeHtml(ui.showCumulative)}`;
  }

  function roundHtml() {
    const r = state.history[state.history.length - 1];
    const plan = nextPlan(state);
    const accumulated = Object.entries(plan)
      .filter(([, p]) => p.reason === 'accumulated')
      .map(([k]) => k)
      .sort((a, b) => plan[b].count - plan[a].count || a.localeCompare(b));
    const wrongHtml = r.wrong
      .map(
        ({ key, errors }) => `
        <div class="item-card">
          <div class="item-copy">
            <div class="related-head">
              <span class="item-en">${escapeHtml(wordOf(key))}</span>
              ${entryOf(key)?.ipa ? `<span class="related-ipa">${escapeHtml(entryOf(key).ipa)}</span>` : ''}
              <span class="pill-badge unsaved">本輪錯 ${errors} 次・累積 ${state.totals[key].errors} 次・下一輪出現 ${plan[key].count} 次</span>
            </div>
            <div class="item-zh">${escapeHtml(meaningText(key))}</div>
          </div>
          <div class="card-controls">
            <button class="mini-play" type="button" data-say="${escapeHtml(wordOf(key))}">🔊</button>
          </div>
        </div>`,
      )
      .join('');
    const chips = (keys, cls, withCount = false) =>
      keys
        .map(
          (key) =>
            `<button class="dict-chip ${cls}" type="button" data-say="${escapeHtml(wordOf(key))}" title="${escapeHtml(
              meaningText(key),
            )}">${escapeHtml(wordOf(key))}${withCount ? ` ×${plan[key].count}` : ''}</button>`,
        )
        .join('');
    const nextCards = Object.values(plan).reduce((a, p) => a + p.count, 0);

    return `
      <div class="dict-card dict-summary">
        <div class="dict-top">
          <span class="pill-badge tier">第 ${r.round} 輪結果</span>
          <span class="dict-spacer"></span>
          ${restartBtn()}
        </div>
        ${r.wrong.length === 0 ? `<div class="dict-done">🎉 本輪全部一次答對！</div>` : ''}
        <div class="dict-stats">
          <div class="stat-mini">單字<strong>${r.total}</strong></div>
          <div class="stat-mini">測驗張數<strong>${r.cards}</strong></div>
          <div class="stat-mini">答對<strong class="dict-good">${r.correct.length}</strong></div>
          <div class="stat-mini">答錯<strong class="dict-bad">${r.wrong.length}</strong></div>
          <div class="stat-mini">正確率<strong>${percent(r.total ? r.correct.length / r.total : null)}</strong></div>
        </div>
        ${
          r.wrong.length
            ? `<div class="section-block"><div class="section-title">答錯（${r.wrong.length}）</div><div class="item-list">${wrongHtml}</div></div>`
            : ''
        }
        ${
          r.correct.length
            ? `<div class="section-block"><div class="section-title">答對（${r.correct.length}）</div><div class="dict-chips">${chips(
                r.correct.filter((k) => plan[k].reason === 'normal'),
                '',
              )}${chips(accumulated, 'learning', true)}</div></div>`
            : ''
        }
        ${
          accumulated.length
            ? `<div class="dict-muted">黃色：本輪答對，但之前累積過錯誤，下一輪仍出現「×次數」（1 + 累積錯誤次數）</div>`
            : ''
        }
        <div class="dict-summary-actions">
          <button data-dict="next-round" type="button" class="primary">▶ 繼續第 ${state.round + 1} 輪（${nextCards} 張・Enter）</button>
        </div>
      </div>
      ${cumulativeHtml(true)}`;
  }

  function cumulativeHtml(openPanel) {
    const c = cumulativeSummary(state);
    const roundsHtml = state.history
      .map(
        (h) => `<div class="stat-mini" title="答錯：${h.wrong.map((w) => wordOf(w.key)).join('、') || '無'}">第 ${h.round} 輪
          <strong>${percent(h.total ? h.correct.length / h.total : null)}</strong>
          <span class="dict-muted">錯 ${h.wrong.length}</span></div>`,
      )
      .join('');
    const rows = c.words
      .map((w) => {
        const s = STATUS_LABELS[w.status];
        return `<tr>
          <td><button class="dict-link" type="button" data-say="${escapeHtml(wordOf(w.key))}">${escapeHtml(wordOf(w.key))}</button></td>
          <td class="dict-zh">${escapeHtml(meaningText(w.key))}</td>
          <td>${w.rounds}</td>
          <td>${w.cards}</td>
          <td class="${w.missedRounds ? 'dict-bad' : ''}">${w.missedRounds}</td>
          <td>${percent(w.firstTryRate)}</td>
          <td class="${w.errors ? 'dict-bad' : ''}">${w.errors}</td>
          <td>${w.nextCount}</td>
          <td><span class="pill-badge ${s.cls}">${s.text}</span></td>
        </tr>`;
      })
      .join('');
    return `
      <details class="dict-cumulative" data-dict-cumulative ${openPanel ? 'open' : ''}>
        <summary>📊 累計成績（已完成 ${c.rounds} 輪）</summary>
        <div class="dict-stats">
          <div class="stat-mini">完成輪數<strong>${c.rounds}</strong></div>
          <div class="stat-mini">累計張數<strong>${c.cards}</strong></div>
          <div class="stat-mini">一次答對率<strong>${percent(c.firstTryRate)}</strong></div>
          <div class="stat-mini">累積錯誤的字<strong class="dict-bad">${c.missed}</strong></div>
          <div class="stat-mini">從沒錯過<strong class="dict-good">${c.perfect}</strong></div>
        </div>
        ${roundsHtml ? `<div class="section-title">每輪正確率</div><div class="dict-stats">${roundsHtml}</div>` : ''}
        ${
          c.rounds
            ? `<div class="dict-table-wrap"><table class="dict-table">
                <thead><tr><th>單字</th><th>中文</th><th>輪數</th><th>張數</th><th>答錯輪</th><th>一次答對率</th><th>累積錯誤</th><th>下一輪出現</th><th>狀態</th></tr></thead>
                <tbody>${rows}</tbody>
              </table></div>`
            : '<div class="dict-muted">完成第一輪後會顯示每個單字的累計成績</div>'
        }
      </details>`;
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
    const details = arena.querySelector('[data-dict-cumulative]');
    if (details && state.phase === 'testing') {
      details.addEventListener('toggle', () => {
        ui.showCumulative = details.open;
      });
    }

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
    if (!arena || !scope || !state) return;
    if (!scope.itemKeys.length) {
      arena.innerHTML = '<div class="empty-state"><h2>這個單字檔沒有單字</h2></div>';
      return;
    }
    arena.innerHTML = state.phase === 'testing' ? testingHtml() : roundHtml();
    bind();
    const token = `${scope.key}:${state.round}:${state.pos}:${state.phase}`;
    if (state.phase === 'testing' && token !== spokenToken) {
      spokenToken = token;
      setTimeout(() => play(1.0), 150);
    }
  }

  /** 丟掉記憶體中的資料（切換檔案、重新讀取、清除全部時） */
  function reset() {
    clearTimeout(autoNextTimer);
    stopSpeaking();
    scope = null;
    state = null;
    card = freshCard();
    spokenToken = '';
  }

  return {
    toolbarButtons: [
      {
        render: () => ({ label: `💡 中文提示：${ui.showHint ? '開' : '關'}`, active: ui.showHint }),
        onClick: () => {
          ui.showHint = !ui.showHint;
          return ui.showHint ? '卡片正面會顯示中文提示' : '卡片正面不顯示中文提示';
        },
      },
    ],

    reset,

    /** 開啟一個單字檔：讀取它的聽寫紀錄並畫出來，回傳來源說明 */
    open(arenaEl, nextScope) {
      reset();
      arena = arenaEl;
      scope = nextScope;
      const message = loadState();
      draw();
      return message;
    },

    /** 重畫（工具列開關改變時） */
    redraw: () => draw(),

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
      } else if (state.phase === 'testing' && e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        arena?.querySelector('[data-dict-input]')?.focus(); // 直接打字就進入輸入框
      }
    },

    /** 匯出目前單字檔的聽寫紀錄 */
    exportRecord: () => (state ? JSON.parse(JSON.stringify(state)) : null),
  };
}
