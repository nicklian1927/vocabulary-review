// ============================================================
// 語音合成（Web Speech API）
// ============================================================
const supported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

/**
 * 朗讀文字（會先停止正在朗讀的內容）。
 * @param {string} text
 * @param {number} [rate]
 * @param {(msg: string, isError: boolean) => void} [onError] 瀏覽器不支援時
 * @param {string} [lang]
 * @param {{ voice?: SpeechSynthesisVoice | null, onEnd?: () => void }} [options] onEnd：唸完時（被中斷不會呼叫）
 */
export function speakText(text, rate = 1.0, onError = null, lang = 'en-US', { voice = null, onEnd = null } = {}) {
  if (!text || !supported()) {
    if (typeof onError === 'function') onError('目前瀏覽器不支援語音合成 (Web Speech API)。', true);
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = voice?.lang || lang;
  if (voice) utter.voice = voice;
  utter.rate = rate;
  if (onEnd) utter.onend = () => onEnd();
  window.speechSynthesis.speak(utter);
}

export function stopSpeaking() {
  if (supported()) window.speechSynthesis.cancel();
}

/** 指定語言開頭（例：en）的語音清單 */
export function listVoices(langPrefix = 'en') {
  if (!supported()) return [];
  const prefix = langPrefix.toLowerCase();
  return window.speechSynthesis.getVoices().filter((v) => v.lang?.toLowerCase().startsWith(prefix));
}

/** 語音清單載入完成時（部分瀏覽器是非同步載入） */
export function onVoicesChanged(callback) {
  if (supported()) window.speechSynthesis.addEventListener?.('voiceschanged', callback);
}
