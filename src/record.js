// ============================================================
// 單字紀錄（WordRecord）的共用工具
// ============================================================
/** 兩筆紀錄是否為同一筆且資料一致：word_key、tier、freq_times、score 全部相同 */
export function isSameRecord(a, b) {
  return (
    a.word_key === b.word_key && a.tier === b.tier && a.freq_times === b.freq_times && a.score === b.score
  );
}
