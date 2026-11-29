// 共用的 DOM 小工具
export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escapeAttribute(str) {
  return String(str ?? '').replace(/"/g, '&quot;');
}

/** 點擊類的元素：阻止事件冒泡到卡片，避免觸發滑動 */
export function onTapInsideCard(el, handler) {
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    handler(e);
  });
}

/** 英文句子 → 每個單字可點擊發音的 HTML（.speak-word[data-word]） */
export function clickableWordsHtml(sentence) {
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
