// CSV 匯出：開頭加 UTF-8 BOM，Windows 的 Excel 開中文才不會亂碼；換行用 CRLF

const cell = (v) => {
  if (v == null) return '';
  const s = String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

// columns：[{ label, key }] 或 [{ label, get: (row) => 值 }]
export function toCSV(columns, rows) {
  const head = columns.map((c) => cell(c.label)).join(',');
  const body = rows.map((r) => columns.map((c) => cell(c.get ? c.get(r) : r[c.key])).join(','));
  return `﻿${[head, ...body].join('\r\n')}\r\n`;
}
