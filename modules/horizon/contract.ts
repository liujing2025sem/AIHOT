import { z } from 'zod';
import type { AihotSignalScore } from '@aihot/contracts/geo-hub';

export const channels = {
  rss: 'RSS',
  google_news: 'Google News',
  reddit: 'Reddit',
  telegram: 'Telegram',
  twitter: 'X',
  hackernews: 'Hacker News',
  github: 'GitHub',
  gdelt: 'GDELT',
  openbb: 'OpenBB',
  ossinsight: 'OSS Insight',
};
export const stages = { enriched: '增强', filtered: '筛选', scored: '评分', raw: '采集' };
export const tabs = { inbox: '待看', saved: '已收藏', material: '已入库', dismissed: '已归档', all: '全部' };
export type Channel = keyof typeof channels;
export type Stage = keyof typeof stages;
export type Tab = keyof typeof tabs;
export type State = Exclude<Tab, 'material' | 'all'>;
export type Analysis = {
  profile: string;
  score: number | null;
  reason: string;
  summary: string;
  tags: string[];
  language: string | null;
  blocks: Array<{ heading: string; excerpt: string; refs: string[] }>;
  references: Array<{ id: string; title: string; url: string }>;
  fetchedAt: string;
};
export type SignalData = {
  title: string;
  url: string;
  host: string;
  channels: Channel[];
  publishedAt: string;
  fetchedAt: string;
  excerpt: string;
  comments: number;
  contentKey: string;
  readings: Analysis[];
};
export type Signal = SignalData & {
  analysis: Analysis | null;
  id: string;
  version: number;
  state: State;
  articleId: string | null;
  /** AIHOT's independent GEO opportunity score. The upstream Horizon reading score remains in analysis.score. */
  aihotScore?: AihotSignalScore;
};
export type SignalRow = Signal;
export type Batch = {
  received: number;
  added: number;
  refreshed: number;
  skipped: number;
  label: string;
  createdAt: string;
};
export type SourceRun = {
  name: string;
  status: string;
  createdAt: string | null;
  count: number;
  stages: Stage[];
};
export type RunCatalog = { runs: SourceRun[] | null; error: string | null };
const headline = z.object({
  id: z.string(),
  title: z.string(),
  host: z.string(),
  publishedAt: z.string(),
  score: z.number().nullable(),
});
export const pulseSchema = z.object({
  inbox: z.number().int(),
  saved: z.number().int(),
  linked: z.number().int(),
  total: z.number().int(),
  hosts: z.number().int(),
  analyzed: z.number().int(),
  lastImport: z.string().nullable(),
  days: z.array(z.object({ date: z.string(), count: z.number().int(), leads: z.array(headline) })),
  recent: z.array(headline),
});
export type Pulse = z.infer<typeof pulseSchema>;
export const querySchema = z.object({
  q: z.string().trim().max(160).default(''),
  tab: z.enum(Object.keys(tabs) as Tab[]).default('inbox'),
  channel: z.union([z.literal(''), z.enum(Object.keys(channels) as Channel[])]).default(''),
  order: z.enum(['latest', 'score', 'discussion', 'aihot']).default('latest'),
  sort: z.enum(['latest', 'score', 'discussion']).optional(),
  date: z.union([z.literal(''), z.iso.date()]).default(''),
  page: z.coerce.number().int().min(1).max(100000).default(1),
  id: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
});
export type Filters = z.infer<typeof querySchema>;
export type Desk = {
  pulse: Pulse;
  rows: Signal[];
  resultCount: number;
  pageSize: number;
  query: Filters;
  selected: Signal | null;
  related: { id: string; question: string; matches: number }[];
  batches: Batch[];
  origins: { channel: Channel; count: number }[];
};
export type BatchReceipt = Omit<Batch, 'createdAt'> & { repeated: boolean };
