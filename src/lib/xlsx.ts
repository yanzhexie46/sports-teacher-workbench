/**
 * 极简 .xlsx 生成器：不引入第三方库，直接写 zip（store）+ OOXML。
 * 支持：多工作表、文本/数字、标题行/表头行/备注行样式、合并单元格、列宽、冻结行。
 */

import { downloadBinary, u8, xmlEsc, zipStore } from './zip';

export type CellValue = string | number | null | undefined;

export interface SheetSpec {
  name: string;
  rows: CellValue[][];
  /** 每列宽度（字符数），不传则默认 12 */
  widths?: number[];
  /** 1-based 表头行：加粗 + 居中 + 细边框 */
  headerRow?: number;
  /** 1-based 标题行：大号加粗居中 */
  titleRow?: number;
  /** 1-based 备注行：灰色小字 */
  noteRow?: number;
  /** 合并区域，如 ['A1:J1'] */
  merges?: string[];
  /** 冻结前 N 行 */
  freezeRows?: number;
  /** 兼容旧用法：等价 headerRow: 1 */
  header?: boolean;
}

function colName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** 每行的样式索引：0 普通 / 1 表头 / 2 标题 / 3 备注 */
function styleOf(spec: SheetSpec, rowIndex: number): number {
  const n = rowIndex + 1;
  if (spec.titleRow === n) return 2;
  if (spec.noteRow === n) return 3;
  if (spec.headerRow === n || (spec.header && n === 1)) return 1;
  return 0;
}

function sheetXml(spec: SheetSpec): string {
  const widths = spec.widths ?? [];
  const maxCols = spec.rows.reduce((m, r) => Math.max(m, r.length), 0);
  const cols = Array.from({ length: Math.max(maxCols, widths.length) }, (_, i) => {
    const w = widths[i] ?? 12;
    return `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`;
  }).join('');

  const rows = spec.rows
    .map((row, r) => {
      const style = styleOf(spec, r);
      const cells = row
        .map((value, c) => {
          if (value === null || value === undefined || value === '') return '';
          const ref = `${colName(c)}${r + 1}`;
          const s = style ? ` s="${style}"` : '';
          if (typeof value === 'number' && Number.isFinite(value)) {
            return `<c r="${ref}"${s}><v>${value}</v></c>`;
          }
          return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${xmlEsc(
            String(value),
          )}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');

  const merges = spec.merges?.length
    ? `<mergeCells count="${spec.merges.length}">${spec.merges
        .map((m) => `<mergeCell ref="${m}"/>`)
        .join('')}</mergeCells>`
    : '';

  const freezeRows = spec.freezeRows ?? (spec.header ? 1 : 0);
  const pane = freezeRows
    ? `<pane ySplit="${freezeRows}" topLeftCell="A${freezeRows + 1}" activePane="bottomLeft" state="frozen"/>`
    : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>${cols}</cols><sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="4">
  <font><sz val="11"/><name val="宋体"/></font>
  <font><b/><sz val="11"/><name val="宋体"/></font>
  <font><b/><sz val="16"/><name val="宋体"/></font>
  <font><sz val="9"/><color rgb="FF64748B"/><name val="宋体"/></font>
</fonts>
<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB6BEC9"/></left><right style="thin"><color rgb="FFB6BEC9"/></right><top style="thin"><color rgb="FFB6BEC9"/></top><bottom style="thin"><color rgb="FFB6BEC9"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
  <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
  <xf numFmtId="0" fontId="1" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
  <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
  <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
</cellXfs>
<cellStyles count="1"><cellStyle name="常规" xfId="0" builtinId="0"/></cellStyles>
</styleSheet>`;

/** 生成 .xlsx 的字节 */
export function buildXlsx(sheets: SheetSpec[]): Uint8Array {
  const safe = sheets.length ? sheets : [{ name: 'Sheet1', rows: [] as CellValue[][] }];
  const sheetFiles = safe.map((s, i) => ({
    name: `xl/worksheets/sheet${i + 1}.xml`,
    data: u8(sheetXml(s)),
  }));

  const workbookSheets = safe
    .map(
      (s, i) =>
        `<sheet name="${xmlEsc(s.name.slice(0, 31) || `Sheet${i + 1}`)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`,
    )
    .join('');
  const workbook = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${workbookSheets}</sheets></workbook>`;

  const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${safe
    .map(
      (_s, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
    )
    .join('')}<Relationship Id="rId${safe.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${safe
    .map(
      (_s, i) =>
        `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
    )
    .join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  return zipStore([
    { name: '[Content_Types].xml', data: u8(contentTypes) },
    { name: '_rels/.rels', data: u8(rootRels) },
    { name: 'xl/workbook.xml', data: u8(workbook) },
    { name: 'xl/_rels/workbook.xml.rels', data: u8(wbRels) },
    { name: 'xl/styles.xml', data: u8(STYLES) },
    ...sheetFiles,
  ]);
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** 触发浏览器下载 .xlsx */
export function downloadXlsx(filename: string, sheets: SheetSpec[]): void {
  downloadBinary(filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`, XLSX_MIME, buildXlsx(sheets));
}

