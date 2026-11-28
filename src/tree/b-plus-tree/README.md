# B+ Tree（資料結構）

通用 B+ Tree：不認識任何物件型別，排序（`comparator`）、身份判斷（`identify`）、鍵值轉換（`toKey`）皆由呼叫端注入。
單字索引如何使用它，見 [`src/word-index/b-plus-tree/README.md`](../../word-index/b-plus-tree/README.md)。

```
src/tree/b-plus-tree/
├── BPlusTree.js     樹本體：新增、編輯、刪除、搜尋、toKeyArray / fromKeyArray
├── IndexNode.js     索引層節點（Root / Internal）
└── LeafNode.js      葉節點（雙向鏈結）
```

從 `src/tree/index.js` import：

```js
import { BPlusTree } from './src/tree/index.js';
```

測試：`npm run test:b-plus-tree`（`tests/tree/b-plus-tree/`，只用泛型資料，不依賴單字索引）。

## 設計

| 項目 | 值 |
|---|---|
| 樹高 | 固定 2 層：Root IndexNode → Internal IndexNode → LeafNode |
| 每個 IndexNode | 最多 5 個子節點、4 個分隔鍵 |
| 葉節點數上限 | 5 × 5 = 25 |
| 葉節點容量 | `max(4, ceil(總筆數 / 25))`，隨資料量自動放大 |
| 葉節點鏈結 | `prev` / `next` 雙向串列 |

- **分隔鍵**：`keys[i-1]` = 第 `i` 個子節點的第一筆紀錄
- **定位方向**：新增時遇到相等分隔鍵往右走（插在相等鍵之後）；查找時往左走，再沿鏈結往右掃，避免相等鍵跨越葉節點時漏找
- **切割**：葉節點超過容量時對半切
- **重新分配**：切割後葉節點只有半滿，數量可能超過 25；超過時依原順序平均重新分配，確保每個葉節點都掛得上索引
- **空葉節點**：刪到空時從鏈結移除
