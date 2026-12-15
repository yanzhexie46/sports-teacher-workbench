/**
 * 教案联网检索的极简代理（Cloudflare Workers）。
 *
 * 部署：
 *   npm i -g wrangler
 *   wrangler deploy worker/index.js --name sports-plan-proxy
 *
 * 两个接口：
 *   GET /search?q=八年级+篮球+行进间运球+教案   → [{title,url,snippet}]
 *   GET /page?url=https://...                  → {title, text}
 *
 * 只做「取网页 + 去标签」，不存储任何数据；工作台把结果存进本地 IndexedDB。
 */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS },
  });
}

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

/** DuckDuckGo 的 HTML 版，无 key、无 JS，适合 Worker 里正则解析 */
async function searchDuck(q) {
  const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q);
  const res = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36',
      'Accept-Language': 'zh-CN,zh;q=0.9',
    },
  });
  const html = await res.text();
  const out = [];
  const re =
    /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?class="result__snippet"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && out.length < 20) {
    let href = decodeEntities(m[1]);
    // DDG 有时给的是 /l/?uddg=<url> 形式
    const uddg = href.match(/[?&]uddg=([^&]+)/);
    if (uddg) href = decodeURIComponent(uddg[1]);
    if (href.startsWith('//')) href = 'https:' + href;
    const title = decodeEntities(m[2].replace(/<[^>]+>/g, '')).trim();
    const snippet = decodeEntities(m[3].replace(/<[^>]+>/g, '')).trim();
    if (title && href.startsWith('http')) out.push({ title, url: href, snippet });
  }
  return out;
}

const MAX_PAGE_BYTES = 1_500_000;
const MAX_REDIRECTS = 3;

/** Block local/network targets so the public Worker cannot be used to probe private services. */
function publicPageUrl(raw) {
  const url = new URL(raw);
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const ipLiteral = host.startsWith('[') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
  const localName = host === 'localhost' || /\.(?:localhost|local|internal|test|invalid|home\.arpa)$/.test(host);
  const badPort = url.port && url.port !== '80' && url.port !== '443';
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || ipLiteral || localName || badPort) {
    throw new Error('只支持公开网站的 HTTP/HTTPS 地址');
  }
  return url;
}

async function fetchPublicPage(rawUrl) {
  let url = publicPageUrl(rawUrl);
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; SportsTeacherWorkbench/0.1)',
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      await res.body?.cancel();
      if (!location || redirects === MAX_REDIRECTS) throw new Error('网页重定向次数过多');
      url = publicPageUrl(new URL(location, url).toString());
      continue;
    }
    const type = res.headers.get('content-type') || '';
    const length = Number(res.headers.get('content-length') || 0);
    if (length > MAX_PAGE_BYTES) throw new Error('网页内容过大，无法抓取');
    if (!res.body) return { res, text: '' };
    const reader = res.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_PAGE_BYTES) {
        await reader.cancel();
        throw new Error('网页内容过大，无法抓取');
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return { res, text: new TextDecoder().decode(bytes), type };
  }
  throw new Error('网页重定向次数过多');
}

/** 抓正文：优先按 <article>/<main>/段落密度挑主内容区，退化为全文 */
async function fetchPage(rawUrl) {
  const { res, text: responseText, type = res.headers.get('content-type') || '' } = await fetchPublicPage(rawUrl);
  if (!/text\/html|application\/xhtml|text\/plain/.test(type)) {
    return { title: rawUrl, text: `（这个地址返回的是 ${type || '未知类型'}，无法当教案正文）` };
  }
  let html = responseText;
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || rawUrl).trim();

  // 去掉脚本、样式、导航、页脚这类噪音
  html = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ');

  const blocks = [];
  const re = /<(h1|h2|h3|p|li|td|div)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(html))) {
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, ' '))
      .replace(/\s+/g, ' ')
      .trim();
    if (text.length >= 8) blocks.push(text);
    if (blocks.join('\n').length > 12000) break;
  }
  const text = blocks.join('\n').slice(0, 12000);
  return { title, text };
}

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const url = new URL(request.url);

    try {
      if (url.pathname.endsWith('/search')) {
        const q = (url.searchParams.get('q') || '').slice(0, 300);
        if (!q.trim()) return json({ error: '缺少 q 参数' }, 400);
        const results = await searchDuck(q);
        return json({ query: q, results });
      }
      if (url.pathname.endsWith('/page')) {
        const target = url.searchParams.get('url') || '';
        if (target.length > 2048) return json({ error: 'url 参数过长' }, 400);
        try { publicPageUrl(target); } catch { return json({ error: '只支持公开网站的 HTTP/HTTPS 地址' }, 400); }
        const page = await fetchPage(target);
        return json(page);
      }
      return json({ ok: true, hint: 'GET /search?q=… 或 GET /page?url=…' });
    } catch (err) {
      return json({ error: String(err && err.message ? err.message : err) }, 502);
    }
  },
};

