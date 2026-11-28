/**
 * 2. 編輯
 * - 位置情境：fixture.updates（輸入 patch、是否調整、預期順序皆由 fixture 提供）
 * - 27 種組合：fixture.combos（增減幅度由 fixture 提供，是否調整由 sortFields 推導）
 * - 其他：連續編輯、改回原值、逐筆改 tier、不存在的 key
 */
import { test } from "../framework/runner.js";
import { setup, checkAll, expectOrder, doUpdate, changesSort, fail } from "../framework/harness.js";

const STATE_LABELS = {
  tier:       ["不變", "升階", "降階"],
  score:      ["不變", "加分", "扣分"],
  freq_times: ["不變", "增加", "減少"],
};

export default function updateSuite(F) {
  const S = F.strategy;
  const baseOf = (key) => F.base.find((w) => w.word_key === key);

  // ---- 位置情境 ----
  for (const { group, name, key, patch, adjust, order } of F.updates) {
    test(F, `編輯 ${group}`, `${key} ${name}`, () => {
      // fixture 自我檢查：手寫的「是否調整」必須與策略排序欄位一致，避免資料寫錯
      if (adjust !== changesSort(S, baseOf(key), patch)) fail("fixture 矛盾：adjust 與策略排序欄位不一致");
      const { sys, model } = setup(S, F.base);
      doUpdate(S, sys, model, key, patch, adjust);
      expectOrder(S, sys, order);
    });
  }

  // ---- 27 種組合 ----
  const { targets, deltas } = F.combos;
  for (const [targetName, key] of targets) {
    const rec = baseOf(key);
    for (let t = 0; t < 3; t++) {
      for (let s = 0; s < 3; s++) {
        for (let f = 0; f < 3; f++) {
          const patch = {};
          if (t) patch.tier = rec.tier + deltas.tier[t - 1];
          if (s) patch.score = rec.score + deltas.score[s - 1];
          if (f) patch.freq_times = rec.freq_times + deltas.freq_times[f - 1];
          const adjust = changesSort(S, rec, patch);
          const label = `tier ${STATE_LABELS.tier[t]} / score ${STATE_LABELS.score[s]} / freq ${STATE_LABELS.freq_times[f]} → ${adjust ? "調整" : "不調整"}`;
          test(F, `編輯 27 種組合（${targetName} ${key}）`, label, () => {
            const { sys, model } = setup(S, F.base);
            doUpdate(S, sys, model, key, patch, adjust);
          });
        }
      }
    }
  }

  // ---- 其他 ----
  test(F, "編輯 其他", "不存在的 key 回傳 null", () => {
    const { sys, model } = setup(S, F.base);
    if (sys.update("zzz", { tier: 1 }) !== null) fail("應回傳 null");
    checkAll(S, sys, model);
  });

  test(F, "編輯 其他", "同一筆連續編輯多次（調整與不調整交錯）", () => {
    const { sys, model } = setup(S, F.base);
    const { key, steps } = F.editSequence;
    for (const [patch, adjust] of steps) doUpdate(S, sys, model, key, patch, adjust);
  });

  test(F, "編輯 其他", "改了又改回原值（排到相等鍵之後）", () => {
    const { sys, model } = setup(S, F.base);
    const { key, away, back, order } = F.revert;
    doUpdate(S, sys, model, key, away, true);
    doUpdate(S, sys, model, key, back, true);
    expectOrder(S, sys, order);
  });

  test(F, "編輯 其他", "編輯所有紀錄（逐筆 tier+1）", () => {
    const { sys, model } = setup(S, F.base);
    for (const w of F.base) {
      const patch = { tier: w.tier + 1 };
      doUpdate(S, sys, model, w.word_key, patch, changesSort(S, w, patch));
    }
  });
}
