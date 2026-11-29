// 卡片左右滑動：滑右 onRight、滑左 onLeft；按鈕與 ignoreSelector 內的元素不觸發
export function attachSwipe(card, { onLeft, onRight, threshold = 90, ignoreSelector = 'button' }) {
  let startX = 0;
  let currentX = 0;
  let isPointerDown = false;

  const onMove = (clientX) => {
    if (!isPointerDown) return;
    currentX = clientX - startX;
    card.style.transform = `translateX(${currentX}px) rotate(${currentX * 0.04}deg)`;
    card.classList.toggle('tilt-left', currentX < -25);
    card.classList.toggle('tilt-right', currentX > 25);
  };
  const onEnd = () => {
    if (!isPointerDown) return;
    isPointerDown = false;
    card.classList.remove('dragging', 'tilt-left', 'tilt-right');
    card.style.transform = '';
    if (currentX > threshold) onRight();
    else if (currentX < -threshold) onLeft();
    currentX = 0;
  };

  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button') || e.target.closest(ignoreSelector)) return;
    card.setPointerCapture(e.pointerId);
    isPointerDown = true;
    startX = e.clientX;
    currentX = 0;
    card.classList.add('dragging');
  });
  card.addEventListener('pointermove', (e) => onMove(e.clientX));
  card.addEventListener('pointerup', onEnd);
  card.addEventListener('pointercancel', onEnd);
}
