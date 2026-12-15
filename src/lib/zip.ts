/**
 * 极简 ZIP（store，不压缩）+ 通用工具：给手写的 .xlsx / .docx 共用。
 * 只够 Office 打开，不做压缩、不做加密。
 */

const enc = new TextEncoder();

export function u8(s: string): Uint8Array {
  return enc.encode(s);
}

let crcTable: Uint32Array | null = null;
function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n += 1) {
      let c = n;
      for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function le16(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff]);
}
function le32(n: number): Uint8Array {
  return new Uint8Array([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
  crc: number;
  offset: number;
}

export interface ZipFile {
  name: string;
  data: Uint8Array;
}

/** 打包成 zip（store，不压缩），Excel / Word 能直接打开 */
export function zipStore(files: ZipFile[]): Uint8Array {
  const entries: ZipEntry[] = [];
  const chunks: Uint8Array[] = [];
  let offset = 0;
  // 固定时间戳 2020-01-01 00:00:00，避免每次导出字节不同
  const dosTime = 0;
  const dosDate = ((2020 - 1980) << 9) | (1 << 5) | 1;

  for (const f of files) {
    const name = u8(f.name);
    const crc = crc32(f.data);
    const header = concat([
      le32(0x04034b50),
      le16(20),
      le16(0),
      le16(0),
      le16(dosTime),
      le16(dosDate),
      le32(crc),
      le32(f.data.length),
      le32(f.data.length),
      le16(name.length),
      le16(0),
      name,
    ]);
    chunks.push(header, f.data);
    entries.push({ name: f.name, data: f.data, crc, offset });
    offset += header.length + f.data.length;
  }

  const centralStart = offset;
  const centralParts: Uint8Array[] = [];
  for (const e of entries) {
    const name = u8(e.name);
    centralParts.push(
      concat([
        le32(0x02014b50),
        le16(20),
        le16(20),
        le16(0),
        le16(0),
        le16(dosTime),
        le16(dosDate),
        le32(e.crc),
        le32(e.data.length),
        le32(e.data.length),
        le16(name.length),
        le16(0),
        le16(0),
        le16(0),
        le16(0),
        le32(0),
        le32(e.offset),
        name,
      ]),
    );
  }
  const central = concat(centralParts);
  const eocd = concat([
    le32(0x06054b50),
    le16(0),
    le16(0),
    le16(entries.length),
    le16(entries.length),
    le32(central.length),
    le32(centralStart),
    le16(0),
  ]);

  return concat([...chunks, central, eocd]);
}

export function xmlEsc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** 触发浏览器下载二进制文件 */
export function downloadBinary(filename: string, mime: string, bytes: Uint8Array): void {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

