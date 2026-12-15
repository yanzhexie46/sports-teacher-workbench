import { db } from './db';
import { createPlan } from './plans';
import { parsePlanText } from './planParse';

const norm = (s: string) =>
  s
    .replace(/\s+/g, '')
    .replace(/[《》"“”'']/g, '')
    .toLowerCase();

/**
 * 联网结果入库：
 * 1) 先按来源链接 / 标题去重（重复则直接返回原稿）；
 * 2) 按教案字段模板解析正文；
 * 3) 标注「外部参考」，保存来源链接与抓取时间。
 */
export async function collectFromWeb(input: {
  title: string;
  url: string;
  text: string;
  engine?: string;
}): Promise<{ id: number; duplicated: boolean }> {
  const url = input.url.trim();
  const titleKey = norm(input.title).slice(0, 30);

  const all = await db.plans.toArray();
  const dup = all.find(
    (p) =>
      (url && p.sourceUrl === url) ||
      (titleKey.length >= 8 && norm(p.title).slice(0, 30) === titleKey),
  );
  if (dup?.id) return { id: dup.id, duplicated: true };

  const parsed = parsePlanText(input.text || input.title);
  const parsedTitle = (parsed.plan.title || '').trim();
  // 只有像「课题 / 教案 / 一、」这类标题行才采用解析结果，否则用搜索标题
  const looksLikeTopic =
    parsedTitle.length >= 4 &&
    parsedTitle.length <= 40 &&
    /(课题|教案|教学设计|课时计划|——|：)/.test(parsedTitle);
  const title = looksLikeTopic
    ? parsedTitle
    : input.title.replace(/[_|]/g, ' ').trim().slice(0, 60);
  const id = await createPlan({
    ...parsed.plan,
    title,
    source: '外部参考',
    sourceUrl: url || undefined,
    fetchedAt: Date.now(),
    contentBlocks: input.text,
    tags: Array.from(
      new Set([
        ...(parsed.plan.tags ?? []).filter((t) => t !== '导入' && t !== '上传'),
        '外部参考',
        ...(input.engine ? [input.engine] : []),
      ]),
    ),
  });
  return { id, duplicated: false };
}

