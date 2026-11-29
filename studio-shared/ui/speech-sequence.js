// ============================================================
// 依序朗讀多段文字（全文、題組、選項…），可停止；朗讀中的項目以 tag 標示，方便畫面標示
// 停止或開始新的朗讀後，舊的「唸完」通知會被忽略。
// ============================================================

/**
 * @param {object} deps
 * @param {(text: string, rate: number, opts: { onEnd?: () => void }) => void} deps.speak
 * @param {() => void} deps.stopSpeaking
 * @param {() => void} [deps.onChange] 朗讀中的項目改變時（重畫畫面用）
 */
export function createSpeechSequence({ speak, stopSpeaking, onChange = () => {} }) {
  let playId = 0;
  let currentTag = null;

  const setTag = (tag) => {
    currentTag = tag;
    onChange();
  };

  return {
    /** 朗讀中的項目 tag；沒有朗讀時為 null */
    get currentTag() {
      return currentTag;
    },
    get playing() {
      return currentTag !== null;
    },

    /**
     * 依序朗讀
     * @param {{ text: string, tag: string }[]} items
     * @param {number} rate
     * @param {() => void} [onDone] 全部唸完時
     */
    play(items, rate = 1.0, onDone) {
      playId += 1;
      stopSpeaking();
      const id = playId;
      const step = (i) => {
        if (id !== playId) return;
        if (i >= items.length) {
          setTag(null);
          onDone?.();
          return;
        }
        setTag(items[i].tag);
        speak(items[i].text, rate, { onEnd: () => step(i + 1) });
      };
      step(0);
    },

    /** 停止朗讀（不觸發 onChange 以外的通知） */
    stop() {
      playId += 1;
      stopSpeaking();
      if (currentTag !== null) setTag(null);
    },
  };
}
