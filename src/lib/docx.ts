/**
 * 极简 .docx 生成器：不引入第三方库，写 zip（store）+ WordprocessingML。
 * 支持：标题/小标题/正文/分页/表格（表头加粗+浅底纹、固定列宽），A4 纵向。
 */

import { downloadBinary, u8, xmlEsc, zipStore } from './zip';

export type DocBlock =
  | { type: 'title'; text: string }
  | { type: 'h1'; text: string }
  | { type: 'h2'; text: string }
  | { type: 'p'; text: string; align?: 'left' | 'center' | 'right'; bold?: boolean }
  | { type: 'pageBreak' }
  | { type: 'table'; rows: string[][]; widths?: number[]; header?: boolean; align?: 'left' | 'center' };

const PAGE_WIDTH = 11906; // A4 宽（twips）
const MARGIN = 1077; // 1.9cm
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN * 2;

function run(text: string, opts: { bold?: boolean; size?: number } = {}): string {
  const props: string[] = [];
  if (opts.bold) props.push('<w:b/>');
  if (opts.size) props.push(`<w:sz w:val="${opts.size}"/><w:szCs w:val="${opts.size}"/>`);
  const rPr = props.length ? `<w:rPr>${props.join('')}</w:rPr>` : '';
  // 单元格里用 \n 换行时转成 <w:br/>
  const parts = String(text ?? '')
    .split('\n')
    .map((line, i) => `${i ? '<w:br/>' : ''}<w:t xml:space="preserve">${xmlEsc(line)}</w:t>`)
    .join('');
  return `<w:r>${rPr}${parts}</w:r>`;
}

function para(
  text: string,
  opts: { bold?: boolean; size?: number; align?: 'left' | 'center' | 'right'; spaceBefore?: number; spaceAfter?: number } = {},
): string {
  const pPr: string[] = [];
  if (opts.align) pPr.push(`<w:jc w:val="${opts.align}"/>`);
  if (opts.spaceBefore || opts.spaceAfter) {
    pPr.push(
      `<w:spacing w:before="${opts.spaceBefore ?? 0}" w:after="${opts.spaceAfter ?? 0}"/>`,
    );
  }
  const pPrXml = pPr.length ? `<w:pPr>${pPr.join('')}</w:pPr>` : '';
  return `<w:p>${pPrXml}${run(text, { bold: opts.bold, size: opts.size })}</w:p>`;
}

function cell(
  text: string,
  width: number,
  opts: { bold?: boolean; shade?: boolean; align?: 'left' | 'center' } = {},
): string {
  const tcPr = [
    `<w:tcW w:w="${width}" w:type="dxa"/>`,
    '<w:vAlign w:val="center"/>',
    opts.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>' : '',
  ].join('');
  return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${para(text, { bold: opts.bold, align: opts.align ?? 'center' })}</w:tc>`;
}

function table(block: { rows: string[][]; widths?: number[]; header?: boolean; align?: 'left' | 'center' }): string {
  const cols = block.rows.reduce((m, r) => Math.max(m, r.length), 0) || 1;
  const raw = block.widths?.length ? block.widths : Array.from({ length: cols }, () => 1);
  const sum = raw.reduce((n, w) => n + (w || 1), 0) || 1;
  const widths = raw.map((w) => Math.round(((w || 1) / sum) * CONTENT_WIDTH));

  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="B6BEC9"/>`)
    .join('');

  const rowsXml = block.rows
    .map((row, r) => {
      const isHead = block.header !== false && r === 0;
      const cells = Array.from({ length: cols }, (_, c) =>
        cell(row[c] ?? '', widths[c], { bold: isHead, shade: isHead, align: block.align }),
      ).join('');
      return `<w:tr>${cells}</w:tr>`;
    })
    .join('');

  const grid = widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${CONTENT_WIDTH}" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>${para('')}`;
}

function documentXml(blocks: DocBlock[]): string {
  const body = blocks
    .map((b) => {
      switch (b.type) {
        case 'title':
          return para(b.text, { bold: true, size: 44, align: 'center', spaceBefore: 240, spaceAfter: 360 });
        case 'h1':
          return para(b.text, { bold: true, size: 32, align: 'center', spaceBefore: 240, spaceAfter: 180 });
        case 'h2':
          return para(b.text, { bold: true, size: 26, spaceBefore: 200, spaceAfter: 120 });
        case 'p':
          return para(b.text, { align: b.align, bold: b.bold });
        case 'pageBreak':
          return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
        case 'table':
          return table(b);
        default:
          return '';
      }
    })
    .join('');

  const sectPr = `<w:sectPr><w:pgSz w:w="${PAGE_WIDTH}" w:h="16838"/><w:pgMar w:top="${MARGIN}" w:right="${MARGIN}" w:bottom="${MARGIN}" w:left="${MARGIN}" w:header="851" w:footer="992" w:gutter="0"/></w:sectPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}${sectPr}</w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="宋体" w:eastAsia="宋体" w:hAnsi="宋体" w:cs="宋体"/><w:sz w:val="21"/><w:szCs w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:line="300" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style></w:styles>`;

export function buildDocx(blocks: DocBlock[]): Uint8Array {
  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

  const docRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

  return zipStore([
    { name: '[Content_Types].xml', data: u8(contentTypes) },
    { name: '_rels/.rels', data: u8(rootRels) },
    { name: 'word/document.xml', data: u8(documentXml(blocks)) },
    { name: 'word/_rels/document.xml.rels', data: u8(docRels) },
    { name: 'word/styles.xml', data: u8(STYLES) },
  ]);
}

const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export function downloadDocx(filename: string, blocks: DocBlock[]): void {
  downloadBinary(filename.endsWith('.docx') ? filename : `${filename}.docx`, DOCX_MIME, buildDocx(blocks));
}

