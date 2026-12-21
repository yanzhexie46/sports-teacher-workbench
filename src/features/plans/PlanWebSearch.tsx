import { useEffect, useState } from 'react';
import { Download, Link2, Search, Server } from 'lucide-react';
import { Button, Card, Field, Input, Notice, Select, Table, Td, Th, Textarea } from '../../components/ui';
import { createPlan } from '../../db/plans';
import { collectFromWeb } from '../../db/planCollect';
import { PLAN_SPORTS } from '../../db/plans';
import { isDemo } from '../../lib/environment';

type Hit = { title: string; url: string; snippet?: string; source?: string };

const WORKER_KEY = 'planWorkerUrl';

export default function PlanWebSearch({ onImported }: { onImported: (planId: number) => void }) {
  const [workerUrl, setWorkerUrl] = useState('');
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<Hit[]>([]);
  const [engine, setEngine] = useState('');
  const [hideLib, setHideLib] = useState(true);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [preview, setPreview] = useState<{
    hit: Hit;
    title: string;
    text: string;
    blocked?: boolean;
  } | null>(null);

  const [manualUrl, setManualUrl] = useState('');
  const [manualTitle, setManualTitle] = useState('');
  const [manualText, setManualText] = useState('');
  const [manualSport, setManualSport] = useState('田径');

  // 文库类站点要登录才看得到正文，默认挡掉，避免点进去只剩标题
  const LIB_SITES = /wenku\.baidu|book118|doc88|docin|renrendoc|360doc|mbalib/;
  const shown = hideLib ? hits.filter((h) => !LIB_SITES.test(h.url)) : hits;
  const unavailable = isDemo && !workerUrl.trim();
  const demoHint = '在线演示未提供联网检索服务。你可以手动粘贴教案正文，或配置自己的 HTTPS Worker 地址。';

  useEffect(() => {
    setWorkerUrl(localStorage.getItem(WORKER_KEY) ?? '');
  }, []);

  async function saveWorker() {
    localStorage.setItem(WORKER_KEY, workerUrl.trim().replace(/\/$/, ''));
    setMsg(workerUrl.trim() ? 'Worker 地址已保存在本机浏览器' : isDemo ? demoHint : '已清空 Worker 地址，继续使用本机代理');
    setErr('');
  }

  function apiBase() {
    // 留空 = 用本机 dev server 的 /api 代理（推荐，零部署）；填了 Worker 地址就走线上代理
    return workerUrl.trim().replace(/\/$/, '') || '/api';
  }

  async function search() {
    if (unavailable) { setMsg(demoHint); return; }
    if (!q.trim()) return;
    const base = apiBase();
    setLoading(true);
    setErr('');
    setMsg('');
    try {
      const res = await fetch(`${base}/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setHits(data.results ?? []);
      setEngine(String(data.engine ?? ''));
      if (!(data.results ?? []).length) setMsg('没有搜到结果，换个关键词试试（如「八年级 篮球 教案」）');
    } catch (e) {
      setErr(`检索失败：${e instanceof Error ? e.message : String(e)}`);
      setHits([]);
    } finally {
      setLoading(false);
    }
  }

  async function previewHit(hit: Hit) {
    if (unavailable) { setMsg(demoHint); return; }
    const base = apiBase();
    setErr('');
    setMsg('');
    try {
      const res = await fetch(`${base}/page?url=${encodeURIComponent(hit.url)}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      setPreview({
        hit,
        title: data.title || hit.title,
        text: data.text || hit.snippet || '',
        blocked: Boolean(data.blocked),
      });
      if (data.blocked) setMsg('这个站点要登录才能看正文，已改用摘要；你可以手动补正文再收藏');
    } catch (e) {
      setErr(`预览失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function collectPreview() {
    if (!preview) return;
    try {
      const { id, duplicated } = await collectFromWeb({
        title: preview.title,
        url: preview.hit.url,
        text: preview.text,
        engine: preview.hit.source ?? engine,
      });
      setPreview(null);
      if (duplicated) {
        setMsg('这篇之前收藏过（同来源链接或同标题），直接打开原稿');
      } else {
        setMsg('已收藏入库：按字段模板解析，标注「外部参考」并记下来源与抓取时间');
      }
      onImported(id);
    } catch (e) {
      setErr(`收藏失败：${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function importPasted() {
    if (!manualText.trim()) {
      setErr('先把网页正文粘进来');
      return;
    }
    const id = await createPlan({
      title: manualTitle.trim() || '未命名（外部参考）',
      sport: manualSport,
      source: '外部参考',
      sourceUrl: manualUrl.trim() || undefined,
      contentBlocks: manualText.slice(0, 8000),
      tags: ['粘贴导入'],
    });
    setManualText('');
    setManualTitle('');
    setMsg('已从粘贴内容建好草稿，正在打开编辑器');
    onImported(id);
  }

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Server size={16} className="text-indigo-600" />
          {isDemo ? '联网检索（可配置自己的服务）' : '联网检索（默认走本机代理，不填地址也能用）'}
        </div>
        <p className="mt-1 text-sm text-slate-500">
          {isDemo ? demoHint : '默认用工作台自带的本机代理（Vite dev server 的 /api，搜狗/360 检索），不用注册、不用部署；想换线上代理再填 Worker 地址，地址只存在本机浏览器里。'}
        </p>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label={isDemo ? 'Worker 地址（可选，留空使用手动粘贴）' : 'Worker 地址（留空 = 用本机代理）'} className="w-full min-w-0 flex-1 sm:min-w-[320px]">
            <Input
              value={workerUrl}
              onChange={(e) => setWorkerUrl(e.target.value)}
              placeholder="https://sports-plan-proxy.你的账号.workers.dev"
            />
          </Field>
          <Button variant="secondary" onClick={() => void saveWorker()}>
            保存地址
          </Button>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <Field label="搜索关键词" className="w-full min-w-0 flex-1 sm:min-w-[320px]">
            <Input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="八年级 篮球 行进间运球 教案"
              onKeyDown={(e) => {
                if (e.key === 'Enter') void search();
              }}
            />
          </Field>
          <Button onClick={() => void search()} disabled={loading || unavailable}>
            <Search size={16} />
            {loading ? '搜索中…' : '搜索'}
          </Button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-xs text-slate-500">
          <input type="checkbox" checked={hideLib} onChange={(e) => setHideLib(e.target.checked)} />
          隐藏文库站（百度文库、原创力等要登录才能抓正文）
        </label>
        {msg ? <div className="mt-3"><Notice tone="success">{msg}</Notice></div> : null}
        {err ? <div className="mt-3"><Notice tone="error">{err}</Notice></div> : null}
      </Card>

      {preview ? (
        <Card className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-slate-800">预览 · {preview.title}</div>
              <a
                href={preview.hit.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-indigo-600 underline"
              >
                {preview.hit.url}
              </a>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setPreview(null)}>
                取消
              </Button>
              <Button onClick={() => void collectPreview()}>收藏入库</Button>
            </div>
          </div>
          {preview.blocked ? (
            <div className="mt-2 text-xs text-amber-600">
              这个站点要登录才能看正文，下面是搜索摘要；可以直接收藏，也可以补全后再存。
            </div>
          ) : null}
          <div className="mt-3">
            <Textarea
              rows={12}
              value={preview.text}
              onChange={(e) => setPreview({ ...preview, text: e.target.value })}
              placeholder="正文会按「课题 / 目标 / 重难点 / 教学过程」自动切分，你可以先改再收藏"
            />
          </div>
          <div className="mt-2 text-xs text-slate-500">
            收藏时会自动映射到你的教案字段模板，标注「外部参考」，并保存来源链接与抓取时间；同来源链接或同标题不会重复入库。
          </div>
        </Card>
      ) : null}

      {shown.length ? (
        <Card className="overflow-hidden">
          <Table>
            <thead>
              <tr>
                <Th>搜索结果</Th>
                <Th className="w-28">来源</Th>
                <Th className="w-28">操作</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((h) => {
                let host = '';
                try {
                  host = new URL(h.url).hostname.replace(/^www\./, '');
                } catch {
                  host = h.url;
                }
                return (
                  <tr key={h.url} className="align-top hover:bg-slate-50/70">
                    <Td>
                      <a
                        href={h.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-indigo-700 hover:underline"
                      >
                        {h.title}
                      </a>
                      {h.snippet ? (
                        <div className="mt-1 line-clamp-2 text-xs text-slate-500">{h.snippet}</div>
                      ) : null}
                    </Td>
                    <Td className="text-xs text-slate-500">{host}</Td>
                    <Td>
                      <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => void previewHit(h)}>
                        <Download size={14} />
                        预览
                      </Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      ) : null}

      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Link2 size={16} className="text-indigo-600" />
          手动粘贴（Worker 没部署时也能用）
        </div>
        <p className="mt-1 text-sm text-slate-500">
          在浏览器里打开教案网页，全选正文复制，粘到下面。链接可留空。
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <Field label="标题">
            <Input value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} placeholder="八年级篮球行进间运球（参考）" />
          </Field>
          <Field label="原文链接">
            <Input value={manualUrl} onChange={(e) => setManualUrl(e.target.value)} placeholder="https://…" />
          </Field>
          <Field label="运动项目">
            <Select value={manualSport} onChange={(e) => setManualSport(e.target.value)}>
              {PLAN_SPORTS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="正文" className="mt-3">
          <Textarea
            rows={8}
            className="font-mono text-xs leading-6"
            value={manualText}
            onChange={(e) => setManualText(e.target.value)}
            placeholder="把网页里的教案正文粘进来，导入后可以直接改成自己的版本"
          />
        </Field>
        <div className="mt-3">
          <Button onClick={() => void importPasted()}>
            <Download size={16} />
            建为教案草稿
          </Button>
        </div>
      </Card>
    </div>
  );
}

