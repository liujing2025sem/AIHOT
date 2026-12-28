import { z } from 'zod';
import { sha256, stableJson } from '@aihot/backend/lib/ids';
import { identityKeyForUrl, isBlockedAddress } from '@aihot/backend/lib/url';
import { stripTags, truncate } from '@aihot/backend/lib/text';
import { isIP } from 'node:net';
import { channels, type Analysis, type Channel, type SignalData } from '../contract.ts';

const channel = z.enum(Object.keys(channels) as Channel[]);
const date = z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString());
const text = z.string().max(100000).transform(stripTags);
const privateParam =
  /(?:token|session|secret|password|passcode|signature|credential|api[_-]?key|^key$|^access$|^auth$|^code$|^sig$)/i;
export const articleLink = z
  .string()
  .trim()
  .max(4096)
  .refine((value) => {
    const u = URL.parse(value);
    if (!u || !['https:', 'http:'].includes(u.protocol) || u.username || u.password) return false;
    for (const key of [...u.searchParams.keys(), ...new URLSearchParams(u.hash.slice(1)).keys()]) {
      if (privateParam.test(key)) return false;
    }
    const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (isIP(host)) return !isBlockedAddress(host);
    return host.includes('.') && !/(?:^|\.)(?:localhost|local|internal)$/i.test(host);
  }, '需要公开的 HTTP(S) 原文链接');
const label = z.string().trim().min(1).max(120);
const block = z.object({ title: text, content: text, source_refs: z.array(label).max(200).default([]) });
const artifact = z.object({
  title: text,
  language: z.string().min(1).max(40),
  blocks: z.array(block).max(100).default([]),
  sources: z
    .array(z.object({ id: label.optional(), title: text, url: articleLink }))
    .max(200)
    .default([])
    .refine((items) => {
      const ids = items.flatMap((item) => (item.id ? [item.id] : []));
      return new Set(ids).size === ids.length;
    }, '同一篇增强稿里有重复引用编号'),
});
const analysis = z.object({
  score: z.number().min(0).max(10).nullish(),
  summary: text,
  reason: text,
  tags: z.array(z.string().trim().min(1).max(100)).max(100).default([]),
});
const contentItem = z.object({
  id: z.string().trim().min(1).max(1024),
  source_type: channel,
  url: articleLink,
  title: z.string().trim().min(1).max(4000).transform(stripTags).pipe(z.string().min(1)),
  published_at: date,
  fetched_at: date,
  content: z.string().max(2000000).nullish(),
  comments: z.array(z.object({ text: z.string() })).default([]),
  profile: z.union([label, z.array(label).max(50)]).nullish(),
  metadata: z
    .object({
      url_is_fallback: z.boolean().default(false),
      merged_sources: z.array(channel).default([]),
    })
    .prefault({}),
  processing: z
    .object({
      classification: z.object({ profile: label }).nullish(),
      analysis: analysis.nullish(),
      artifacts: z.record(z.string(), artifact).default({}),
    })
    .nullish(),
});
type Item = z.output<typeof contentItem>;
const batch = z.array(contentItem).min(1, '文件中没有新闻').max(1000, '请将每批新闻控制在 1000 条以内');

function readings(item: Item): Analysis[] {
  const processing = item.processing;
  if (!processing?.analysis) return [];
  const data = processing.analysis;
  const variants = Object.values(processing.artifacts);
  const local = variants.find((a) => /^zh/i.test(a.language)) ?? variants[0];
  const blocks = local
    ? local.blocks.slice(0, 6).map((b) => ({
        heading: truncate(b.title, 100),
        excerpt: truncate(b.content, 320),
        refs: [...new Set(b.source_refs)],
      }))
    : [];
  const cited = new Set(blocks.flatMap((b) => b.refs));
  const references = (local?.sources ?? [])
    .filter((s, i) => (s.id && cited.has(s.id)) || i < 10)
    .map((s) => ({ id: s.id ?? '', title: truncate(s.title, 140), url: s.url }));
  return [
    {
      profile:
        processing.classification?.profile ?? (typeof item.profile === 'string' ? item.profile : '未注明规则'),
      score: data.score ?? null,
      reason: truncate(data.reason, 500),
      summary: truncate(data.summary, 600),
      tags: [...new Set(data.tags)].slice(0, 16),
      language: local?.language ?? null,
      blocks,
      references,
      fetchedAt: item.fetched_at,
    },
  ];
}

function mergeReadings(variants: Analysis[]) {
  const byRule = new Map<string, Analysis>();
  for (const variant of variants) {
    const prior = byRule.get(variant.profile);
    if (prior && prior.score !== null && variant.score === null) continue;
    if (prior && (prior.score === null) === (variant.score === null) && prior.fetchedAt > variant.fetchedAt)
      continue;
    if (prior && prior.score === variant.score && prior.blocks.length > variant.blocks.length) continue;
    byRule.set(variant.profile, variant);
  }
  return [...byRule.values()].sort((a, b) => a.profile.localeCompare(b.profile));
}

export function mergeSignal(previous: SignalData, next: SignalData): SignalData {
  const [older, freshest] = [previous, next].sort(
    (a, b) =>
      a.fetchedAt.localeCompare(b.fetchedAt) ||
      a.contentKey.localeCompare(b.contentKey) ||
      a.url.localeCompare(b.url),
  );
  return {
    ...freshest,
    readings:
      older.contentKey === freshest.contentKey
        ? mergeReadings(
            [...older.readings, ...freshest.readings].sort((a, b) => stableJson(a).localeCompare(stableJson(b))),
          )
        : freshest.readings,
    channels: [...new Set([...previous.channels, ...next.channels])].sort(),
    comments: Math.max(previous.comments, next.comments),
  };
}

export function parseBatch(input: unknown) {
  const items = batch.parse(input);
  const rows = new Map<string, SignalData>();
  let skipped = 0;
  for (const item of items) {
    // Horizon substitutes the feed URL for some entries. It cannot identify the individual story.
    if (item.metadata.url_is_fallback) {
      skipped++;
      continue;
    }
    const key = identityKeyForUrl(item.url);
    if (!key) throw new Error('已验证的原文链接缺少材料标识');
    const id = sha256(key);
    const content = item.content ? stripTags(item.content) : '';
    const next: SignalData = {
      contentKey: sha256(stableJson([item.title, content])),
      title: truncate(item.title, 1000),
      url: item.url,
      host: new URL(item.url).hostname.replace(/^www\./i, ''),
      channels: [...new Set([item.source_type, ...item.metadata.merged_sources])].sort(),
      publishedAt: item.published_at,
      fetchedAt: item.fetched_at,
      excerpt: truncate(content, 280),
      comments: item.comments.length,
      readings: readings(item),
    };
    const previous = rows.get(id);
    rows.set(id, previous ? mergeSignal(previous, next) : next);
  }
  if (!rows.size) throw Object.assign(new Error('本批只有占位链接，没有可核验的原文。'), { statusCode: 400 });
  return { rows: [...rows].sort(([a], [b]) => a.localeCompare(b)), received: items.length, skipped };
}
