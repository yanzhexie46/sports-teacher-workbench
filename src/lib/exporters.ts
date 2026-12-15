/** 导出工具：CSV（Excel 可直接打开）与打印窗口 */

function esc(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** 下载 CSV，前置 BOM 让 Excel 正确识别中文 */
export function downloadCSV(filename: string, rows: Array<Array<string | number>>): void {
  const text = rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 打开新窗口用于打印（秩序册/成绩册），样式内置 */
export function printDoc(title: string, bodyHtml: string, extraCss = ''): void {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) {
    alert('浏览器拦截了打印窗口，请允许弹出窗口后重试。');
    return;
  }
  w.document.write(`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8" />
<title>${title}</title>
<style>
  * { box-sizing: border-box; }
  body { font-family: "Microsoft YaHei", "PingFang SC", system-ui, sans-serif; color: #0f172a; margin: 24px 28px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  h2 { font-size: 15px; margin: 22px 0 8px; border-left: 3px solid #4f46e5; padding-left: 8px; }
  .meta { color: #64748b; font-size: 12px; margin-bottom: 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-bottom: 10px; }
  th, td { border: 1px solid #cbd5e1; padding: 5px 7px; text-align: left; }
  th { background: #f1f5f9; font-weight: 600; }
  td.num { text-align: right; font-variant-numeric: tabular-nums; }
  tbody tr:nth-child(even) td { background: #fafafa; }
  .empty { color: #94a3b8; font-size: 12px; padding: 10px 0; }
  .foot { margin-top: 26px; color: #94a3b8; font-size: 11px; }
  /* 封面：打印时单独一页 */
  .cover { display: flex; flex-direction: column; align-items: center; justify-content: center;
           min-height: 80vh; text-align: center; page-break-after: always; break-after: page; }
  .cover-kicker { letter-spacing: .6em; font-size: 12px; color: #64748b; text-indent: .6em; }
  .cover-title { font-size: 32px; margin: 14px 0 8px; letter-spacing: .04em; }
  .cover-meta { color: #475569; font-size: 13px; margin-bottom: 26px; }
  .cover-table { width: 58%; margin: 0 auto 22px; font-size: 13px; }
  .cover-table th { background: transparent; color: #64748b; font-weight: 500; width: 45%; padding: 7px 10px; }
  .cover-table td { text-align: left; padding: 7px 10px; }
  .cover-note { max-width: 460px; color: #94a3b8; font-size: 11px; line-height: 1.7; }
  h2 .sub { font-weight: 400; color: #64748b; font-size: 12px; margin-left: 8px; }
  h2.page { page-break-before: always; break-before: page; }
  @media print {
    body { margin: 10mm 12mm; }
    h1 { font-size: 22px; }
    h2 { break-after: avoid; }
    h2.page { break-before: page; }
    table { break-inside: auto; }
    tr { break-inside: avoid; }
    tbody tr:nth-child(even) td { background: transparent; }
    .cover { min-height: auto; height: 78vh; }
    .foot { display: none; }
  }
  ${extraCss}
</style></head><body>${bodyHtml}
<div class="foot">体育教师工作台 · 导出时间 ${new Date().toLocaleString('zh-CN')}</div>
<script>window.onload = function(){ setTimeout(function(){ window.print(); }, 300); };</script>
</body></html>`);
  w.document.close();
}

export function htmlEsc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

