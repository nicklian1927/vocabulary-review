/**
 * B+ Tree 套件：結構專屬測試（泛型資料，不依賴 word 物件）
 * - 每筆紀錄都能經索引定位到所在葉節點（update / delete 依賴此性質）
 * - 刪到葉節點變空時，葉節點正確移除並維護鏈結
 */
import { test } from "../word-index/framework/runner.js";
import { BASE, buildTree, fail } from "./helpers.js";

export default function structureSuite(F) {
  const G = "B+ Tree 結構";

  test(F, G, "每筆紀錄都能經索引定位到所在葉節點（update / delete 依賴此性質）", () => {
    const tree = buildTree(BASE);
    const miss = [];
    for (let leaf = tree.firstLeaf; leaf; leaf = leaf.next) {
      leaf.records.forEach((rec, idx) => {
        const found = tree._findRecord(rec);
        if (!found || found.leaf !== leaf || found.idx !== idx) miss.push(rec.id);
      });
    }
    if (miss.length) fail(`定位不到：${miss.join(", ")}`);
  });

  test(F, G, "刪到葉節點變空（刪掉最後一個葉節點的全部紀錄）", () => {
    const tree = buildTree(BASE);
    const lastRecords = [...tree.lastLeaf.records];
    for (const rec of lastRecords) {
      if (tree.deleteByRecord(rec) !== true) fail(`${rec.id} 應回傳 true`);
    }

    let leaf = tree.firstLeaf;
    let prev = null;
    let n = 0;
    while (leaf) {
      if (leaf.prev !== prev) fail(`葉節點 prev 指標錯誤（第 ${n} 個）`);
      if (leaf.records.length === 0) fail(`存在空葉節點（第 ${n} 個）`);
      prev = leaf;
      leaf = leaf.next;
      n++;
    }
    if (tree.lastLeaf !== prev) fail("lastLeaf 指標錯誤");
  });
}
