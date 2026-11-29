// ============================================================
// 作答型內容模組：多益聽力（Part 1～4）
//
// 練習單位（學習紀錄的 word_key = block_id）：
//   - Part 1 / 2：每題一個單位；選項文字隱藏，只能聽選項後選 A / B / C（/ D）
//   - Part 3 / 4：每個題組（一段對話 / 獨白 + 多題）一個單位；題目與選項內容顯示，聽的同時作答
// 每個 Part 是一個分區（sections），各自一份學習紀錄，分開練習。例題（context_type = example）不列入。
//
// 計分（交給學習策略函式庫），隨時可以作答，不需要先揭曉：
//   - 題組內每題都有 answer 且有選項 → 自動批改：選完即顯示對錯，全對 CORRECT、部分對 NEUTRAL、全錯 WRONG
//   - 否則（資料沒有 answer / Part 3、4 沒有選項）→ 直接自評：答對 / 不確定 / 答錯
// 揭曉（原文、選項文字、中文、連音解析）是額外的深度學習，與作答分開，可隨時開關
// 揭曉後中文預設隱藏：「顯示全部中文」一起顯示，或每題 / 原文旁的「中文」按鈕個別顯示（換題後恢復隱藏）
// 按鍵：Space 播放、Esc 停止、A～D 選擇（Part 1 / 2）、Enter 下一題（自動批改後）、
//       1 / 2 / 3 自評答錯 / 不確定 / 答對（沒有標準答案時）、V 揭曉 / 收起
// 介面說明見 studio-shared/README.md
// ============================================================
import { clickableWordsHtml, escapeAttribute, escapeHtml, onTapInsideCard } from '../../studio-shared/ui/dom.js';
import { createSpeechSequence } from '../../studio-shared/ui/speech-sequence.js';

const text = (v) => String(v ?? '').trim();
const RATES = [
  { rate: 1.0, label: '▶ 原速 (1.0x)' },
  { rate: 0.75, label: '🐢 慢速 (0.75x)' },
  { rate: 0.5, label: '🐌 超慢 (0.5x)' },
];
const CONTEXT_LABELS = {
  single_question: '單題',
  conversation: '對話',
  conversation_graphic: '對話＋圖表',
  talk: '獨白',
  talk_graphic: '獨白＋圖表',
};

// ---------- 題庫解析 ----------

function normalizeQuestion(q, idx) {
  const options = (Array.isArray(q?.options) ? q.options : [])
    .map((o, i) => ({
      label: text(o?.label) || String.fromCharCode(65 + i),
      en: text(o?.en),
      zh: text(o?.zh),
    }))
    .filter((o) => o.label);
  const answer = text(q?.answer).toUpperCase();
  return {
    index: idx,
    number: text(q?.number) || String(idx + 1),
    prompt: text(q?.prompt),
    promptZh: text(q?.prompt_zh),
    options,
    // 只有在選項中找得到的答案才算有效
    answer: options.some((o) => o.label.toUpperCase() === answer) ? answer : '',
    notes: (Array.isArray(q?.linking_notes) ? q.linking_notes : [])
      .map((n) => ({
        orig: text(n?.orig),
        speakText: text(n?.speakText || n?.orig),
        phonetic: text(n?.phonetic),
        desc: text(n?.desc),
      }))
      .filter((n) => n.orig),
  };
}

/**
 * 解析多益題庫：{ title, description, parts: [{ part_id, part_title, directions, blocks: [...] }] }
 * 回傳 { title, description, items: { [block_id]: unit }, sections: [{ id, label, itemKeys }] }
 */
export function parseToeic(json) {
  if (!json || typeof json !== 'object' || !Array.isArray(json.parts)) {
    throw new Error('多益題庫需要 parts 陣列');
  }
  const items = {};
  const sections = [];
  json.parts.forEach((part, partIdx) => {
    const partId = text(part?.part_id) || `part${partIdx + 1}`;
    const partNo = Number(partId.match(/\d+/)?.[0]) || partIdx + 1;
    const itemKeys = [];
    for (const [blockIdx, block] of (Array.isArray(part?.blocks) ? part.blocks : []).entries()) {
      if (text(block?.context_type) === 'example') continue; // 例題不列入練習
      const questions = (Array.isArray(block?.questions) ? block.questions : []).map(normalizeQuestion);
      if (!questions.length) continue;
      let key = text(block?.block_id) || `${partId}_${blockIdx + 1}`;
      while (items[key]) key = `${key}_dup`;
      items[key] = {
        key,
        partId,
        partNo,
        partTitle: text(part?.part_title) || `Part ${partNo}`,
        directions: text(part?.directions),
        blockTitle: text(block?.block_title) || `Question ${questions[0].number}`,
        contextType: text(block?.context_type),
        passage: (Array.isArray(block?.passage) ? block.passage : [])
          .map((p) => ({ speaker: text(p?.speaker), en: text(p?.en), zh: text(p?.zh) }))
          .filter((p) => p.en),
        questions,
        // Part 1 / 2：選項文字隱藏，只能用聽的
        hideOptions: partNo <= 2,
      };
      itemKeys.push(key);
    }
    if (itemKeys.length) sections.push({ id: partId, label: text(part?.part_title) || `Part ${partNo}`, itemKeys });
  });
  if (!sections.length) throw new Error('題庫中沒有可以練習的題目');
  return { title: text(json.title), description: text(json.description), items, sections };
}

/** 題組是否可以自動批改：每題都有選項與答案 */
const autoGradable = (unit) => unit.questions.every((q) => q.options.length && q.answer);

// ---------- 畫面 ----------

function createToeicView({ setStatus, speak, stopSpeaking, answer, rerender }) {
  const st = {
    revealed: false, // 揭曉原文與解析（深度學習用，與作答無關）
    choices: {}, // { [questionIndex]: label }
    showPrompt: false, // Part 2：作答時顯示題目文字
    // 揭曉後中文預設隱藏：可全部一起顯示，或逐項（每一題、原文）顯示
    zhAll: false,
    zhOpen: new Set(), // 個別顯示中文的項目：'q:<題目序號>'、'passage'
  };
  const player = createSpeechSequence({ speak, stopSpeaking, onChange: () => rerender() });
  let unit = null; // 目前的題組

  /** 聽力內容：Part 1 = 選項；Part 2 = 題目 + 選項；Part 3 / 4 = 對話 / 獨白 */
  function listeningItems(u) {
    if (u.passage.length) return u.passage.map((p, i) => ({ text: p.en, tag: `passage:${i}` }));
    const q = u.questions[0];
    const items = [];
    if (u.partNo === 2 && q.prompt) items.push({ text: q.prompt, tag: 'prompt:0' });
    for (const o of q.options) items.push({ text: `${o.label}. ${o.en}`, tag: `option:0:${o.label}` });
    return items;
  }

  const playing = (tag) => (player.currentTag === tag ? ' is-speaking' : '');

  // ----- 中文顯示 -----

  const zhOn = (key) => st.zhAll || st.zhOpen.has(key);
  const questionHasZh = (q) => !!q.promptZh || q.options.some((o) => o.zh);
  /** 這個題組中有中文可以顯示的項目 */
  const zhKeys = (u) => [
    ...(u.passage.some((p) => p.zh) ? ['passage'] : []),
    ...u.questions.filter(questionHasZh).map((q) => `q:${q.index}`),
  ];

  function toggleZh(u, key) {
    if (st.zhAll) {
      // 從「全部顯示」改成逐項：除了這一項，其他維持顯示
      st.zhAll = false;
      st.zhOpen = new Set(zhKeys(u).filter((k) => k !== key));
    } else if (st.zhOpen.has(key)) {
      st.zhOpen.delete(key);
    } else {
      st.zhOpen.add(key);
    }
    if (!st.zhAll && zhKeys(u).every((k) => st.zhOpen.has(k))) {
      st.zhAll = true;
      st.zhOpen = new Set();
    }
    rerender();
  }

  function toggleZhAll() {
    st.zhAll = !st.zhAll;
    st.zhOpen = new Set();
    rerender();
  }

  const zhButton = (key) =>
    `<button class="mini-play zh-toggle${zhOn(key) ? ' is-active' : ''}" type="button" data-zh="${key}">${
      zhOn(key) ? '🙈 隱藏中文' : '🀄 中文'
    }</button>`;

  /** 揭曉 / 收起原文與解析（不影響作答，也不中斷朗讀） */
  function toggleReveal() {
    st.revealed = !st.revealed;
    rerender();
  }

  /** 已批改：可自動批改，且每題都選了（選擇就鎖定） */
  const graded = (u) => autoGradable(u) && u.questions.every((q) => st.choices[q.index]);

  function choose(qIndex, label) {
    if (graded(unit)) return;
    st.choices[qIndex] = label;
    rerender();
  }

  /** 自動批改的結果 */
  function gradedResult(u) {
    const correct = u.questions.filter((q) => st.choices[q.index] === q.answer).length;
    if (correct === u.questions.length) return 'CORRECT';
    return correct > 0 ? 'NEUTRAL' : 'WRONG';
  }

  function submit(result) {
    player.stop();
    answer(result);
  }

  // ----- HTML 片段 -----

  function rateButtons(attr, value) {
    return RATES.map((r) => `<button class="mini-play" type="button" ${attr}="${escapeAttribute(value)}" data-rate="${r.rate}">${r.label}</button>`).join('');
  }

  function notesHtml(notes) {
    if (!notes.length) return '';
    return `<div class="toeic-notes">
      <div class="section-title">🔍 連音、吞音與弱讀</div>
      <div class="item-list">${notes
        .map(
          (n) => `
        <div class="item-card note-card">
          <div class="item-copy">
            <div class="note-orig">${escapeHtml(n.orig)}</div>
            ${n.phonetic ? `<div class="note-phonetic">/${escapeHtml(n.phonetic)}/</div>` : ''}
            ${n.desc ? `<div class="item-zh">${escapeHtml(n.desc)}</div>` : ''}
          </div>
          <div class="card-controls rate-group">
            <button class="mini-play" type="button" data-speak="${escapeAttribute(n.speakText)}" data-rate="1">🔊</button>
            <button class="mini-play" type="button" data-speak="${escapeAttribute(n.speakText)}" data-rate="0.6" title="慢速 0.6x">🐢</button>
          </div>
        </div>`,
        )
        .join('')}</div>
    </div>`;
  }

  function optionMark(q, o) {
    const chosen = st.choices[q.index] === o.label;
    if (!graded(unit)) return chosen ? ' is-chosen' : '';
    if (q.answer) {
      if (o.label === q.answer) return ' is-correct';
      if (chosen) return ' is-wrong';
    }
    return chosen ? ' is-chosen' : '';
  }

  /** Part 1 / 2 作答中：只有選項代號與單獨試聽 */
  function hiddenChoicesHtml(q) {
    return `<div class="choice-grid">${q.options
      .map(
        (o) => `
      <div class="choice-cell${optionMark(q, o)}${playing(`option:${q.index}:${o.label}`)}">
        <button class="choice-btn" type="button" data-choose="${q.index}:${o.label}" ${graded(unit) ? 'disabled' : ''}>${escapeHtml(o.label)}</button>
        <button class="mini-play" type="button" data-option="${q.index}:${escapeAttribute(o.label)}" title="只聽選項 ${escapeAttribute(o.label)}">🔊</button>
      </div>`,
      )
      .join('')}</div>`;
  }

  /** 顯示文字的選項（Part 3 / 4 作答中，以及所有揭曉後） */
  function shownOptionsHtml(q) {
    if (!q.options.length) {
      return '<div class="item-zh">（題庫沒有提供選項：聽完後直接在下方自評）</div>';
    }
    return `<div class="option-list">${q.options
      .map(
        (o) => `
      <div class="option-row${optionMark(q, o)}${playing(`option:${q.index}:${o.label}`)}">
        <button class="choice-btn" type="button" data-choose="${q.index}:${o.label}" ${graded(unit) ? 'disabled' : ''}>${escapeHtml(o.label)}</button>
        <div class="item-copy">
          <div class="item-en">${clickableWordsHtml(o.en)}</div>
          ${st.revealed && o.zh && zhOn(`q:${q.index}`) ? `<div class="item-zh">${escapeHtml(o.zh)}</div>` : ''}
        </div>
        <button class="mini-play" type="button" data-speak="${escapeAttribute(o.en)}" data-rate="1">🔊</button>
      </div>`,
      )
      .join('')}</div>`;
  }

  function questionHtml(u, q) {
    const review = st.revealed;
    const promptVisible = review || u.partNo !== 2 || st.showPrompt;
    const verdict =
      graded(u) && q.answer
        ? st.choices[q.index] === q.answer
          ? '<span class="verdict good">✅ 答對</span>'
          : `<span class="verdict bad">❌ ${st.choices[q.index] ? `選了 ${escapeHtml(st.choices[q.index])}` : '未作答'}，正確答案 ${escapeHtml(q.answer)}</span>`
        : '';
    const promptHtml = q.prompt
      ? promptVisible
        ? `<div class="question-prompt${playing(`prompt:${q.index}`)}">
            <span class="item-en">${clickableWordsHtml(q.prompt)}</span>
            <button class="mini-play" type="button" data-speak="${escapeAttribute(q.prompt)}" data-rate="1">🔊</button>
          </div>
          ${review && q.promptZh && zhOn(`q:${q.index}`) ? `<div class="item-zh">${escapeHtml(q.promptZh)}</div>` : ''}`
        : `<div class="masked-box">🔒 題目文字已隱藏（請用聽的）<button class="mini-play" type="button" data-action="show-prompt">👁 顯示題目文字</button></div>`
      : '';
    const optionsHtml = u.hideOptions && !review ? hiddenChoicesHtml(q) : shownOptionsHtml(q);
    return `
      <div class="question-block">
        <div class="question-head">
          <span class="question-number">${u.questions.length > 1 || u.partNo > 2 ? `Q${escapeHtml(q.number)}` : ''}</span>
          ${verdict}
          ${review && questionHasZh(q) ? zhButton(`q:${q.index}`) : ''}
        </div>
        ${promptHtml}
        ${optionsHtml}
        ${review ? notesHtml(q.notes) : ''}
      </div>`;
  }

  function passageHtml(u) {
    if (!u.passage.length) return '';
    if (!st.revealed) {
      return `<div class="masked-box">🔒 ${escapeHtml(CONTEXT_LABELS[u.contextType] || '原文')}原文已隱藏：先聽再作答，想深入學習時再揭曉${
        u.contextType.endsWith('graphic') ? '（此題組原本附有圖表，題庫中沒有圖片）' : ''
      }</div>`;
    }
    return `<div class="passage">
      <div class="section-header-row">
        <span class="section-title">🗣️ 原文（點單字發音、每句可分速朗讀）</span>
        ${u.passage.some((p) => p.zh) ? zhButton('passage') : ''}
      </div>
      ${u.passage
        .map(
          (p, i) => `
        <div class="passage-line${playing(`passage:${i}`)}">
          ${p.speaker ? `<span class="speaker">${escapeHtml(p.speaker)}</span>` : ''}
          <div class="item-copy">
            <div class="item-en">${clickableWordsHtml(p.en)}</div>
            ${p.zh && zhOn('passage') ? `<div class="item-zh">${escapeHtml(p.zh)}</div>` : ''}
            <div class="rate-group line-rates">${rateButtons('data-speak', p.en)}</div>
          </div>
        </div>`,
        )
        .join('')}
    </div>`;
  }

  /** 揭曉開關：深度學習用，與作答分開 */
  const revealButton = () =>
    `<button type="button" class="reveal-toggle${st.revealed ? ' active-toggle' : ''}" data-action="reveal">${
      st.revealed ? '🙈 收起原文與解析' : '👁 揭曉原文與解析（深度學習）'
    }</button>`;

  /** 作答：隨時可以送出，不需要先揭曉 */
  function actionsHtml(u) {
    let answerHtml;
    if (graded(u)) {
      const result = gradedResult(u);
      const label = { CORRECT: '✅ 全部答對', NEUTRAL: '😐 部分答對', WRONG: '❌ 答錯' }[result];
      answerHtml = `<span class="verdict ${result === 'CORRECT' ? 'good' : result === 'WRONG' ? 'bad' : ''}">${label}</span>
        <button type="button" class="primary" data-submit="${result}">下一題 ➔ (Enter)</button>`;
    } else if (autoGradable(u)) {
      const waiting = u.questions.filter((q) => !st.choices[q.index]).length;
      answerHtml = `<span class="strategy-note">還有 ${waiting} 題未選，選完自動批改</span>
        <button type="button" data-submit="NEUTRAL" title="不作答，視為持平並換下一題">🎲 跳過</button>`;
    } else {
      answerHtml = `<span class="strategy-note">題庫沒有標準答案，請自評：</span>
        <button type="button" class="bad-btn" data-submit="WRONG">❌ 答錯 (1)</button>
        <button type="button" data-submit="NEUTRAL">😐 不確定 (2)</button>
        <button type="button" class="good-btn" data-submit="CORRECT">✅ 答對 (3)</button>`;
    }
    return `<div class="toeic-actions">
      <div class="reveal-slot">${revealButton()}</div>
      <div class="answer-slot">${answerHtml}</div>
    </div>`;
  }

  return {
    customActions: true, // 作答按鈕由這個模組處理（不使用滑動 / 熟悉 / 不熟悉）

    resetForQuestion() {
      player.stop();
      st.revealed = false;
      st.choices = {};
      st.showPrompt = false;
      st.zhAll = false;
      st.zhOpen = new Set();
    },

    renderCard(u, key) {
      unit = u;
      if (!u) return `<div class="item-zh">題庫中找不到「${escapeHtml(key)}」</div>`;
      const listenLabel = u.passage.length ? `播放${CONTEXT_LABELS[u.contextType] || '原文'}` : u.partNo === 2 ? '播放題目與選項' : '播放選項';
      return `
        <div class="toeic-head">
          <span class="pill-badge part">Part ${u.partNo}</span>
          <span class="toeic-title">${escapeHtml(u.blockTitle)}</span>
          ${u.contextType && CONTEXT_LABELS[u.contextType] ? `<span class="strategy-note">${escapeHtml(CONTEXT_LABELS[u.contextType])}</span>` : ''}
        </div>
        ${u.directions ? `<details class="toeic-directions"><summary>📘 ${escapeHtml(u.partTitle)} 測驗說明</summary><p>${escapeHtml(u.directions)}</p></details>` : ''}

        <div class="listen-bar">
          <span class="section-title">🎧 ${escapeHtml(listenLabel)}</span>
          ${RATES.map((r) => `<button type="button" data-listen="${r.rate}">${r.label}</button>`).join('')}
          <button type="button" data-action="stop" ${player.playing ? '' : 'disabled'}>⏹ 停止</button>
        </div>

        ${
          st.revealed && zhKeys(u).length
            ? `<div class="zh-bar">
          <span class="strategy-note">揭曉後以英文為主，中文預設隱藏</span>
          <button type="button" class="${st.zhAll ? 'active-toggle' : ''}" data-action="zh-all">${
            st.zhAll ? '🙈 隱藏全部中文' : '🀄 顯示全部中文'
          }</button>
        </div>`
            : ''
        }
        ${passageHtml(u)}
        <div class="question-list">${u.questions.map((q) => questionHtml(u, q)).join('')}</div>
        ${actionsHtml(u)}`;
    },

    bindCard(card, u) {
      if (!u) return;
      unit = u;
      card.querySelectorAll('[data-listen]').forEach((btn) =>
        onTapInsideCard(btn, () => player.play(listeningItems(u), Number(btn.dataset.listen))),
      );
      card.querySelectorAll('[data-choose]').forEach((btn) =>
        onTapInsideCard(btn, () => {
          const [qIndex, label] = btn.dataset.choose.split(':');
          choose(Number(qIndex), label);
        }),
      );
      card.querySelectorAll('[data-speak]').forEach((btn) =>
        onTapInsideCard(btn, () => {
          player.stop();
          speak(btn.dataset.speak, Number(btn.dataset.rate || 1));
        }),
      );
      // Part 1 / 2：只聽某個選項（文字不放在 HTML 裡，播放時才從題庫取得）
      card.querySelectorAll('[data-option]').forEach((btn) =>
        onTapInsideCard(btn, () => {
          const [qIndex, label] = btn.dataset.option.split(':');
          const o = u.questions[Number(qIndex)]?.options.find((x) => x.label === label);
          if (o) player.play([{ text: `${o.label}. ${o.en}`, tag: `option:${qIndex}:${o.label}` }], 1.0);
        }),
      );
      card.querySelectorAll('[data-zh]').forEach((btn) => onTapInsideCard(btn, () => toggleZh(u, btn.dataset.zh)));
      card.querySelectorAll('[data-submit]').forEach((btn) => onTapInsideCard(btn, () => submit(btn.dataset.submit)));
      const actions = {
        stop: () => player.stop(),
        reveal: toggleReveal,
        'zh-all': toggleZhAll,
        'show-prompt': () => {
          st.showPrompt = true;
          rerender();
        },
      };
      card.querySelectorAll('[data-action]').forEach((btn) =>
        onTapInsideCard(btn, () => actions[btn.dataset.action]?.()),
      );
      card.querySelectorAll('.speak-word').forEach((el) =>
        onTapInsideCard(el, () => {
          player.stop();
          speak(el.dataset.word, 1.0);
          setStatus(`單字發音：${el.dataset.word}`);
        }),
      );
    },

    onKey(e, u) {
      if (!u) return false;
      unit = u;
      if (e.code === 'Space') {
        e.preventDefault();
        player.play(listeningItems(u), 1.0);
        return true;
      }
      if (e.key === 'Escape') {
        player.stop();
        return true;
      }
      if (e.key === 'Enter' && graded(u)) {
        submit(gradedResult(u));
        return true;
      }
      // 沒有標準答案時：1 答錯、2 不確定、3 答對
      const selfKeys = { 1: 'WRONG', 2: 'NEUTRAL', 3: 'CORRECT' };
      if (!autoGradable(u) && selfKeys[e.key]) {
        submit(selfKeys[e.key]);
        return true;
      }
      if (e.key === 'v' || e.key === 'V') {
        toggleReveal();
        return true;
      }
      const label = e.key.toUpperCase();
      if (!graded(u) && u.questions.length === 1 && /^[A-D]$/.test(label)) {
        const q = u.questions[0];
        if (q.options.some((o) => o.label === label)) {
          choose(q.index, label);
          return true;
        }
      }
      return false;
    },
  };
}

/** 多益聽力內容模組（作答型，Part 1～4 分區練習） */
export const toeicContent = {
  id: 'toeic', // localStorage：studio:toeic:*（上線後不要更改）
  theme: 'toeic',
  title: '多益聽力 Studio',
  documentTitle: '多益聽力 Studio — 分 Part 作答與精聽',
  labels: { topic: '多益', item: '題', file: '題庫' },
  speechLang: 'en-US',
  parse: parseToeic,
  itemText: (unit, key) => (unit ? `Part ${unit.partNo} ${unit.blockTitle}` : key),
  createView: createToeicView,
};
