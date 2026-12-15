/**
 * 本机代理：在 Vite dev server 上挂 /api/search 与 /api/page，
 * 让浏览器不用跨域、也不依赖 Cloudflare Worker 就能搜教案、抓正文。
 *
 * 中文网络环境：搜狗 / 360 / 百度 / Bing 依次尝试（百度经常弹安全验证），
 * 只做「取网页 + 去标签」，不存储任何数据。
 */

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122 Safari/537.36';

const CACHE = new Map(); // q -> { at, payload }
const CACHE_MS = 10 * 60 * 1000;

function stripTags(s) {
  return String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    // 图标字体/私有区字符（结果摘要里常见）直接丢掉
    .replace(/[\uE000-\uF8FF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 摘要常常被转义两层，解两次再判断是不是标题重复 */
function cleanText(raw) {
  return decodeEntities(decodeEntities(stripTags(raw)));
}

function decodeBody(buf, contentType) {
  const head = Buffer.from(buf.slice(0, 2048)).toString('latin1');
  const fromHeader = /charset=([\w-]+)/i.exec(contentType || '');
  const fromMeta = /<meta[^>]+charset=["']?([\w-]+)/i.exec(head);
  const charset = (fromHeader?.[1] || fromMeta?.[1] || 'utf-8').toLowerCase();
  try {
    return new TextDecoder(charset === 'gb2312' ? 'gbk' : charset).decode(buf);
  } catch {
    return Buffer.from(buf).toString('utf8');
  }
}

async function fetchText(url, extraHeaders = {}, timeoutMs = 8000) {
  const res = await fetch(url, {
    headers: {
      'User-Agent': UA,
      'Accept-Language': 'zh-CN,zh;q=0.9',
      Accept: 'text/html,application/xhtml+xml',
      ...extraHeaders,
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  const buf = await res.arrayBuffer();
  return { res, text: decodeBody(buf, res.headers.get('content-type')), bytes: buf.byteLength };
}

/** 结果里的跳转链尽量换成真实地址（搜狗/360 是 JS 跳转页，需要从页面里抠出目标 URL） */
async function resolveLink(link) {
  try {
    const r = await fetch(link, {
      headers: { 'User-Agent': UA, 'Accept-Language': 'zh-CN,zh;q=0.9' },
      redirect: 'follow',
      signal: AbortSignal.timeout(3500),
    });
    const real = r.url || '';
    if (/^https?:/.test(real) && !/\/(link|url)\?/.test(real)) return real;
    const body = await r.text().catch(() => '');
    const m =
      body.match(/location\.replace\(\s*["']([^"']+)["']/) ||
      body.match(/http-equiv=["']?refresh["']?[^>]*URL=['"]?([^"'>\s]+)/i) ||
      body.match(/<a[^>]+href=["'](https?:\/\/[^"']+)["']/i);
    if (m) {
      const url = decodeEntities(m[1]).replace(/^\/\//, 'https://');
      if (/^https?:/.test(url)) return url;
    }
    return link;
  } catch {
    return link;
  }
}

function dedupe(list) {
  const out = [];
  for (const h of list) {
    if (!h.title || !/^https?:/.test(h.url)) continue;
    if (out.some((x) => x.url === h.url)) continue;
    out.push(h);
  }
  return out;
}

/* ---------------- 各搜索引擎结果解析 ---------------- */

async function searchSogou(q) {
  const { text } = await fetchText(`https://www.sogou.com/web?query=${encodeURIComponent(q)}`);
  const items = [];
  for (const chunk of text.split(/<h3[^>]*class="[^"]*vr-title/).slice(1)) {
    if (items.length >= 10) break;
    const a = chunk.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let href = decodeEntities(a[1]).replace(/^\/\//, 'https://');
    if (href.startsWith('/')) href = 'https://www.sogou.com' + href;
    const title = cleanText(a[2]);
    if (!title) continue;
    const snippet = cleanText(
      (chunk.match(/class="[^"]*(?:text-layout|space-txt|str-text-info)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|p)>/) || [])[1] || '',
    );
    items.push({ title, url: href, snippet: snippet === title ? '' : snippet.slice(0, 160) });
  }
  return dedupe(items);
}

async function search360(q) {
  const { text } = await fetchText(`https://www.so.com/s?q=${encodeURIComponent(q)}`);
  const items = [];
  for (const chunk of text.split(/<h3[^>]*class="[^"]*res-title/).slice(1)) {
    if (items.length >= 10) break;
    const a = chunk.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    let href = decodeEntities(a[1]).replace(/^\/\//, 'https://');
    if (href.startsWith('/')) href = 'https://www.so.com' + href;
    const title = cleanText(a[2]);
    if (!title) continue;
    const snippet = cleanText(
      (chunk.match(/class="[^"]*(?:res-desc|res-list)[^"]*"[^>]*>([\s\S]*?)<\/(?:p|div)>/) || [])[1] || '',
    );
    items.push({ title, url: href, snippet: snippet === title ? '' : snippet.slice(0, 160) });
  }
  return dedupe(items);
}

async function searchBaidu(q) {
  const { text } = await fetchText(`https://www.baidu.com/s?wd=${encodeURIComponent(q)}&ie=utf-8&rn=20`, {}, 6000);
  if (/百度安全验证|wappass/.test(text.slice(0, 3000))) return [];
  const items = [];
  for (const chunk of text.split(/<div[^>]+class="result[^"]*"/).slice(1)) {
    if (items.length >= 10) break;
    const a = chunk.match(/<h3[^>]*>[\s\S]*?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const href = decodeEntities(a[1]).replace(/^\/\//, 'https://');
    const title = cleanText(a[2]);
    if (!title || !/^https?:/.test(href)) continue;
    const snippet = cleanText(
      (chunk.match(/class="[^"]*c-abstract[^"]*"[^>]*>([\s\S]*?)<\/div>/) || [])[1] || '',
    );
    items.push({ title, url: href, snippet: snippet === title ? '' : snippet.slice(0, 160) });
  }
  return dedupe(items);
}

async function searchBing(q) {
  const { text } = await fetchText(`https://cn.bing.com/search?q=${encodeURIComponent(q)}&setlang=zh-CN`);
  const items = [];
  for (const chunk of text.split(/<li class="b_algo"/).slice(1)) {
    if (items.length >= 10) break;
    const a = chunk.match(/<h2[^>]*>[\s\S]{0,80}?<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!a) continue;
    const title = cleanText(a[2]);
    if (!title) continue;
    const snippet = cleanText((chunk.match(/<p[^>]*>([\s\S]*?)<\/p>/) || [])[1] || '');
    items.push({
      title,
      url: decodeEntities(a[1]),
      snippet: snippet === title ? '' : snippet.slice(0, 160),
    });
  }
  return dedupe(items);
}

const ENGINES = [
  ['sogou', searchSogou],
  ['360', search360],
  ['bing', searchBing],
  ['baidu', searchBaidu],
];

/** 教研类站点白名单：命中这些域名的结果排在前面 */
const EDU_SITES = [
  'smartedu.cn',
  'pep.com.cn',
  'jyt.gov.cn',
  'edu.cn',
  'zjedu.gov.cn',
  'scedu.net',
  'hbe.gov.cn',
  'jsedu.gov.cn',
  'gov.cn',
];
const isEdu = (url) => EDU_SITES.some((d) => url.includes(d));

async function searchWeb(q) {
  const hit = CACHE.get(q);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.payload;
  for (const [name, fn] of ENGINES) {
    try {
      const found = await fn(q);
      if (found.length) {
        // 搜狗/360 给的是 JS 跳转链，顺手换成真实地址，导入正文时才能直接抓
        const results = await Promise.all(
          found.map((h) =>
            /(sogou\.com\/link|so\.com\/link)/.test(h.url)
              ? resolveLink(h.url).then((real) => ({ ...h, url: real }))
              : Promise.resolve(h),
          ),
        );
        const eduFirst = [...results].sort((a, b) => Number(isEdu(b.url)) - Number(isEdu(a.url)));
        const payload = { query: q, engine: name, results: eduFirst };
        CACHE.set(q, { at: Date.now(), payload });
        return payload;
      }
    } catch {
      // 这个引擎不通就换下一个
    }
  }
  return { query: q, engine: 'none', results: [] };
}

/* ---------------- 正文抽取 ---------------- */

async function fetchPage(rawUrl) {
  const url = new URL(rawUrl).toString();
  let target = url;
  let { res, text: html } = await fetchText(target, { Referer: 'https://www.sogou.com/' }, 10000);
  // 搜狗/360 的 /link?… 是 JS 跳转页，抓不到正文时先解析出真实地址再抓一次
  if (html.length < 2000 && /(sogou\.com\/link|so\.com\/link)/.test(target)) {
    const real = await resolveLink(target);
    if (real !== target) {
      target = real;
      ({ res, text: html } = await fetchText(target, { Referer: 'https://www.sogou.com/' }, 10000));
    }
  }
  const type = res.headers.get('content-type') || '';
  if (!/text\/html|application\/xhtml|text\/plain/i.test(type)) {
    return { url: res.url || target, title: target, text: `（这个地址返回的是 ${type || '未知类型'}，无法当教案正文）` };
  }
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || target).trim();
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const blocks = [];
  const re = /<(h1|h2|h3|p|li|td)[^>]*>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = re.exec(cleaned))) {
    const t = decodeEntities(stripTags(m[2]));
    if (t.length >= 8 && !blocks.includes(t)) blocks.push(t);
    if (blocks.join('\n').length > 12000) break;
  }
  // 去掉导航/页脚一类噪声行，留下更像正文的内容
  const noise = /网站地图|首页|登录|注册|扫码|关注公众号|客户端|App 下载|版权|免责声明|上一篇|下一篇|相关推荐|热门推荐|返回顶部/;
  const body = blocks.filter((line) => !noise.test(line) && line.length >= 12);
  // 再掐掉正文前面的站点导航：从第一条像「教学目标/教学内容/一、」的行往前留两行开始
  const start = body.findIndex((line) => /教学目标|教学内容|教学重点|教学难点|一、|1、/.test(line));
  const trimmed = start > 2 ? body.slice(start - 2) : body;
  const text = (trimmed.length ? trimmed : blocks).join('\n').slice(0, 12000);
  const looksLogin = /安全验证|请开启JavaScript|登录后查看|验证码|请登录|会员/.test(html.slice(0, 6000));
  const blocked = looksLogin && text.length < 400;
  const tooThin = text.trim().length < 80;
  return {
    url: res.url || target,
    title,
    text: blocked ? '' : text,
    blocked: Boolean(blocked || tooThin),
  };
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(data));
}

/** 供 Vite 插件调用：处理 /api/*，不是 /api 开头就返回 false 交给后续中间件 */
export async function handleApi(req, res) {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  if (!u.pathname.startsWith('/api/')) return false;

  try {
    if (u.pathname === '/api/search') {
      const q = (u.searchParams.get('q') || '').trim();
      if (!q) {
        sendJson(res, 400, { error: '缺少 q 参数' });
        return true;
      }
      const payload = await searchWeb(q);
      sendJson(res, 200, payload);
      return true;
    }
    if (u.pathname === '/api/page') {
      const target = u.searchParams.get('url') || '';
      if (!/^https?:\/\//.test(target)) {
        sendJson(res, 400, { error: '缺少合法的 url 参数' });
        return true;
      }
      const page = await fetchPage(target);
      sendJson(res, 200, page);
      return true;
    }
    sendJson(res, 404, { error: 'not found' });
    return true;
  } catch (err) {
    sendJson(res, 502, { error: String(err?.message || err) });
    return true;
  }
}

