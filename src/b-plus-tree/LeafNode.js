/**
 * LeafNode（葉節點）：
 * - prev / next：指向前後葉節點的雙向指標
 * - records：依序存放紀錄物件指標（物件型別由呼叫端決定）
 */
export class LeafNode {
  constructor(records = []) {
    this.records = records;
    this.parent = null;
    this.prev = null;
    this.next = null;
  }

  get firstRecord() {
    return this.records.length > 0 ? this.records[0] : null;
  }

  get lastRecord() {
    return this.records.length > 0 ? this.records[this.records.length - 1] : null;
  }
}
