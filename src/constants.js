// ============================================================
// 共用常數與小工具（規格書 3、4.3）；型別說明見 typedefs.js
// ============================================================
export const TIERS = [1, 2, 3, 4, 5];
export const tierKey = (t) => `tier-${t}`;
export const ANSWER_RESULTS = ['CORRECT', 'WRONG', 'NEUTRAL'];
export function isTierId(v) {
  return v === 1 || v === 2 || v === 3 || v === 4 || v === 5;
}
export function hasScoring(c) {
  return c.scheduler === 'QUOTA_ROUND_ROBIN';
}
export const systemClock = { now: () => new Date() };
export const mathRandom = {
  nextInt: (min, max) => min + Math.floor(Math.random() * (max - min + 1)),
};
