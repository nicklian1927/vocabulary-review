/**
 * 測試執行器：登錄案例、捕捉錯誤、依策略與分組輸出結果
 */
const results = [];

/** 登錄並執行一個案例；F 為 fixture（用來分組輸出） */
export function test(F, group, name, fn) {
  try {
    fn();
    results.push({ F, group, name, ok: true });
  } catch (e) {
    results.push({ F, group, name, ok: false, err: e.message });
  }
}

/** 輸出報表；onlyFailed = true 時只列出失敗案例 */
export function report({ onlyFailed = false } = {}) {
  let curF = null,
    curG = null;
  const summary = new Map();
  for (const r of results) {
    if (!summary.has(r.F)) summary.set(r.F, { pass: 0, total: 0 });
    const s = summary.get(r.F);
    s.total++;
    if (r.ok) s.pass++;
    if (onlyFailed && r.ok) continue;

    if (r.F !== curF) {
      console.log(`\n################ 策略 ${r.F.strategy.name}（${r.F.strategy.desc}）################`);
      curF = r.F;
      curG = null;
    }
    if (r.group !== curG) {
      console.log(`\n=== ${r.group} ===`);
      curG = r.group;
    }
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `\n      ${r.err}`}`);
  }

  console.log('\n================ 結果 ================');
  let allOk = true;
  for (const [F, { pass, total }] of summary) {
    console.log(`${F.strategy.name.padEnd(14)} ${pass} / ${total} 通過`);
    if (pass !== total) allOk = false;
  }
  return allOk;
}
