import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** PDF → 纯文本（按页拼接，保留页与页之间的空行） */
export async function pdfToText(bytes: Uint8Array): Promise<string> {
  const doc = await pdfjs.getDocument({ data: bytes.slice() }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const items = content.items as Array<{ str?: string; hasEOL?: boolean }>;
    let line = '';
    const buf: string[] = [];
    for (const it of items) {
      if (typeof it.str !== 'string') continue;
      line += it.str;
      if (it.hasEOL) {
        buf.push(line.trim());
        line = '';
      }
    }
    if (line.trim()) buf.push(line.trim());
    pages.push(buf.filter(Boolean).join('\n'));
  }
  return pages.join('\n\n');
}

