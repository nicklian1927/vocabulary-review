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
