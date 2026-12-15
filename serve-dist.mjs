// 静态伺服 dist/（无需 esbuild，绕开沙箱对子进程管道的限制）
// 同时把 /api/search、/api/page 挂上来，等价于 dev server 的 localSearchProxy。
// 用法: node serve-dist.mjs [port] [root]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.argv[2] || 5173);
const root = path.resolve(here, process.argv[3] || 'dist');

const { handleApi } = await import('./proxy/server.mjs');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, code, body, headers = {}) {
  res.writeHead(code, { 'Cache-Control': 'no-cache', ...headers });
  res.end(body);
}

function serveStatic(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  } catch {
    return send(res, 400, 'bad request');
  }

  let target = path.join(root, urlPath);
  if (!target.startsWith(root)) return send(res, 403, 'forbidden');

  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }

  if (fs.existsSync(target) && fs.statSync(target).isFile()) {
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
      'Content-Length': fs.statSync(target).size,
    });
    return fs.createReadStream(target).pipe(res);
  }

  if (!path.extname(urlPath)) {
    const index = path.join(root, 'index.html');
    if (fs.existsSync(index)) {
      return send(res, 200, fs.readFileSync(index), { 'Content-Type': MIME['.html'] });
    }
  }
  return send(res, 404, 'not found');
}

const server = http.createServer((req, res) => {
  handleApi(req, res)
    .then((handled) => {
      if (!handled) serveStatic(req, res);
    })
    .catch((err) => {
      console.error('[serve-dist] api error', err);
      if (!res.headersSent) send(res, 500, 'internal error');
    });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[serve-dist] root=${root}`);
  console.log(`[serve-dist] http://127.0.0.1:${port}/`);
});

