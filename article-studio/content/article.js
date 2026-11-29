// ============================================================
// 閱讀型內容模組：英文文章（不作答、沒有學習紀錄）
//   - parse()：{ title, zhTitle, sentences: [{ paragraph, en, zh, notes: [{ orig, speakText, phonetic, desc }] }] }
//   - 全文朗讀（1.0x / 0.75x / 0.5x）、分段朗讀、單句朗讀；朗讀中的句子會標示並同步到斷句精讀
//   - 點擊單字發音、點擊句子切換斷句精讀；斷句精讀顯示中文與連音筆記（可單點反覆聽）
//   - 按鍵：← / → 上一句 / 下一句、Space 朗讀本句、Esc 停止
// 介面說明見 studio-shared/README.md（閱讀型內容模組）
// ============================================================
import { escapeAttribute, escapeHtml } from '../../studio-shared/ui/dom.js';

const text = (v) => String(v ?? '').trim();

// ---------- 文章檔解析 ----------

function normalizeNote(n) {
  return {
    orig: text(n?.orig),
    speakText: text(n?.speakText || n?.orig),
    phonetic: text(n?.phonetic),
    desc: text(n?.desc),
  };
}

/** 也接受只有 content（以空行分段）的純文字文章：自動斷句、沒有中文與筆記 */
function sentencesFromContent(content) {
  return content
    .split(/\n\s*\n|\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .flatMap((p, pIdx) =>
      p.split(/(?<=[.!?])\s+/).map((en) => ({ paragraph: pIdx + 1, en, zh: '', notes: [] })),
    );
}

export function parseArticle(json) {
  if (!json || typeof json !== 'object') throw new Error('文章檔的根節點必須是物件');
  const raw = Array.isArray(json.sentences)
    ? json.sentences
    : typeof json.content === 'string'
      ? sentencesFromContent(json.content)
      : null;
  if (!raw) throw new Error('找不到 sentences（陣列）或 content（文字）');
  const sentences = raw
    .map((s) => ({
      paragraph: Number(s?.paragraph) || 1,
      en: text(s?.en),
      zh: text(s?.zh),
      notes: (Array.isArray(s?.notes) ? s.notes : []).map(normalizeNote).filter((n) => n.orig),
    }))
    .filter((s) => s.en)
    .map((s, idx) => ({ ...s, idx }));
  if (!sentences.length) throw new Error('文章中沒有可用的句子');
  const byParagraph = new Map();
  for (const s of sentences) {
    if (!byParagraph.has(s.paragraph)) byParagraph.set(s.paragraph, []);
    byParagraph.get(s.paragraph).push(s);
  }
  const paragraphs = [...byParagraph.entries()].map(([number, list]) => ({ number, sentences: list }));
  return { title: text(json.title), zhTitle: text(json.zhTitle), sentences, paragraphs };
}

// ---------- 畫面 ----------

function clickableWordsHtml(sentence) {
  return String(sentence || '')
    .split(/(\s+|[.,!?;:"“”()[\]—–]+)/)
    .map((tok) => {
      if (!tok) return '';
      const spoken = tok.replace(/^[^A-Za-z0-9']+|[^A-Za-z0-9']+$/g, '').trim();
      if (!spoken || !/[A-Za-z0-9]/.test(spoken)) return escapeHtml(tok);
      return `<span class="speak-word" data-word="${escapeAttribute(spoken)}">${escapeHtml(tok)}</span>`;
    })
    .join('');
}

const RATES = [
  { rate: 1.0, label: '▶ 原速 (1.0x)' },
  { rate: 0.75, label: '🐢 慢速 (0.75x)' },
  { rate: 0.5, label: '🐌 超慢 (0.5x)' },
];

function createArticleView({ defaults, setStatus, speak, stopSpeaking, rerender }) {
  const view = {
    showTranslation: defaults.showTranslation === true,
    current: 0, // 斷句精讀中的句子
    playing: null, // { id, idx, label } 朗讀中
  };
  let playId = 0;
  let data = null;

  function stop(message) {
    playId += 1;
    view.playing = null;
    stopSpeaking();
    if (message) setStatus(message);
  }

  /** 依序朗讀多個句子（全文、一段） */
  function playSequence(list, rate, label) {
    stop();
    const id = playId;
    const step = (i) => {
      if (id !== playId) return; // 已停止或開始了別的朗讀
      if (i >= list.length) {
        view.playing = null;
        rerender();
        setStatus(`${label}朗讀完畢`);
        return;
      }
      const s = list[i];
      view.current = s.idx;
      view.playing = { id, idx: s.idx, label };
      rerender();
      speak(s.en, rate, { onEnd: () => step(i + 1) });
    };
    setStatus(`${label}朗讀中（${rate}x），按 Esc 或「⏹ 停止」結束`);
    step(0);
  }

  function playSentence(idx, rate) {
    stop();
    view.current = idx;
    const id = playId;
    view.playing = { id, idx, label: '本句' };
    rerender();
    speak(data.sentences[idx].en, rate, {
      onEnd: () => {
        if (id !== playId) return;
        view.playing = null;
        rerender();
      },
    });
  }

  function select(idx) {
    if (!data) return;
    view.current = Math.max(0, Math.min(data.sentences.length - 1, idx));
    rerender();
  }

  function sentenceHtml(s) {
    const cls = ['sentence'];
    if (s.idx === view.current) cls.push('is-current');
    if (view.playing?.idx === s.idx) cls.push('is-speaking');
    return `<span class="${cls.join(' ')}" data-sentence="${s.idx}">${clickableWordsHtml(s.en)}</span>`;
  }

  function panelHtml(d) {
    const s = d.sentences[view.current];
    const notes = s.notes.length
      ? s.notes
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
          .join('')
      : '<div class="item-zh">本句沒有連音筆記</div>';
    return `
      <aside class="sentence-panel">
        <div class="section-header-row">
          <span class="section-title">🔍 斷句精讀・第 ${s.idx + 1} / ${d.sentences.length} 句（第 ${s.paragraph} 段）</span>
          <span class="toolbar">
            <button class="mini-play" type="button" data-nav="-1" ${s.idx === 0 ? 'disabled' : ''}>⬅ 上一句</button>
            <button class="mini-play" type="button" data-nav="1" ${s.idx === d.sentences.length - 1 ? 'disabled' : ''}>下一句 ➔</button>
          </span>
        </div>
        <div class="panel-sentence-en">${clickableWordsHtml(s.en)}</div>
        ${s.zh ? `<div class="panel-sentence-zh">${escapeHtml(s.zh)}</div>` : ''}
        <div class="toolbar panel-play">
          ${RATES.map((r) => `<button type="button" data-play-sentence="${r.rate}">${r.label.replace('原速', '朗讀本句')}</button>`).join('')}
        </div>
        <div class="section-block">
          <div class="section-header-row">
            <span class="section-title">🎯 本句連音與吞音（可單點反覆聽）</span>
          </div>
          <div class="item-list">${notes}</div>
        </div>
      </aside>`;
  }

  return {
    toolbarButtons: [
      {
        render: () => ({ label: `🌐 全文翻譯：${view.showTranslation ? '開' : '關'}`, active: view.showTranslation }),
        onClick: () => {
          view.showTranslation = !view.showTranslation;
          return view.showTranslation ? '已顯示全文翻譯' : '已隱藏全文翻譯';
        },
      },
    ],

    /** 切換文章時：停止朗讀、回到第一句 */
    reset() {
      stop();
      view.current = 0;
    },

    render(d) {
      data = d;
      if (view.current >= d.sentences.length) view.current = 0;
      const playing = view.playing;
      return `
      <div class="reader-layout" data-reader>
        <article class="article-card">
          <header class="article-head">
            <h2 class="article-title">${escapeHtml(d.title || '（未命名文章）')}</h2>
            ${d.zhTitle ? `<div class="article-zh-title">${escapeHtml(d.zhTitle)}</div>` : ''}
            <div class="article-meta">${d.paragraphs.length} 段・${d.sentences.length} 句${
              playing ? `・<span class="playing-note">🔊 ${escapeHtml(playing.label)}朗讀中</span>` : ''
            }</div>
          </header>

          <div class="toolbar read-controls">
            <span class="section-title">全文朗讀</span>
            ${RATES.map((r) => `<button type="button" data-play-all="${r.rate}">${r.label}</button>`).join('')}
            <button type="button" data-stop ${playing ? '' : 'disabled'}>⏹ 停止</button>
          </div>

          <div class="article-body">
            ${d.paragraphs
              .map(
                (p) => `
              <section class="article-paragraph">
                <button class="mini-play para-play" type="button" data-play-paragraph="${p.number}" title="分段朗讀：第 ${p.number} 段">▶ ${p.number}</button>
                <div class="paragraph-text">
                  <p class="paragraph-en">${p.sentences.map(sentenceHtml).join(' ')}</p>
                  ${
                    view.showTranslation
                      ? `<p class="paragraph-zh">${escapeHtml(p.sentences.map((s) => s.zh).filter(Boolean).join(''))}</p>`
                      : ''
                  }
                </div>
              </section>`,
              )
              .join('')}
          </div>
          <div class="article-hint">點擊單字發音・點擊句子切換斷句精讀・← / → 上一句 / 下一句・Space 朗讀本句・Esc 停止</div>
        </article>
        ${panelHtml(d)}
      </div>`;
    },

    bind(el, d) {
      el.addEventListener('click', (e) => {
        const t = e.target;
        const word = t.closest('.speak-word');
        const sentenceEl = t.closest('[data-sentence]');
        const btn = t.closest('button');
        if (word) {
          stop();
          if (sentenceEl) view.current = Number(sentenceEl.dataset.sentence);
          speak(word.dataset.word, 1.0);
          setStatus(`單字發音：${word.dataset.word}`);
          if (sentenceEl) rerender();
          return;
        }
        if (sentenceEl && !btn) {
          select(Number(sentenceEl.dataset.sentence));
          return;
        }
        if (!btn) return;
        if (btn.dataset.playAll) {
          playSequence(d.sentences, Number(btn.dataset.playAll), '全文');
        } else if (btn.dataset.playParagraph) {
          const p = d.paragraphs.find((x) => String(x.number) === btn.dataset.playParagraph);
          if (p) playSequence(p.sentences, 1.0, `第 ${p.number} 段`);
        } else if ('stop' in btn.dataset) {
          stop('已停止朗讀');
          rerender();
        } else if (btn.dataset.nav) {
          stop();
          select(view.current + Number(btn.dataset.nav));
        } else if (btn.dataset.playSentence) {
          playSentence(view.current, Number(btn.dataset.playSentence));
        } else if (btn.dataset.speak) {
          stop();
          speak(btn.dataset.speak, Number(btn.dataset.rate || 1));
        }
      });
    },

    onKey(e, d) {
      if (e.key === 'ArrowRight') {
        stop();
        select(view.current + 1);
      } else if (e.key === 'ArrowLeft') {
        stop();
        select(view.current - 1);
      } else if (e.code === 'Space') {
        e.preventDefault();
        playSentence(view.current, 1.0);
      } else if (e.key === 'Escape') {
        stop('已停止朗讀');
        rerender();
      } else {
        return false;
      }
      return true;
    },
  };
}

/** 文章內容模組（閱讀型） */
export const articleContent = {
  id: 'article', // localStorage：studio:article:*（上線後不要更改）
  theme: 'article',
  title: '英文文章閱讀 Studio',
  documentTitle: '英文文章閱讀 Studio — 分段朗讀與連音精讀',
  labels: { topic: '文章', file: '文章' },
  speechLang: 'en-US',
  parse: parseArticle,
  createView: createArticleView,
};
