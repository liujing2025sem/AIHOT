import { z } from 'zod';
import type { GeoPersona } from './studio-geo-personas.ts';
import type {
  CommercialConversionReadiness,
  D6ComplianceSummary,
  GeoOutcomesPanel,
  GeoOutcomesSummary,
  ProjectBidMaterialCheck,
} from './studio-geo-revenue.ts';
export * from './studio-geo-personas.ts';
export * from './studio-persona-ssr.ts';
export * from './studio-geo-revenue.ts';
export * from './studio-interlock.ts';

export const CHIPSHOW_OWNED_DOMAINS = ['chipshow.com', 'chipshowledusa.com', 'chipshow.eu'] as const;
export const CHIPSHOW_STRATEGIC_LANES = [
  { key: 'defend_lead', label: '守住领先（户外 DOOH / 交通 VMS）', shortLabel: '守住领先 · DOOH/VMS',
    strategy: '齐普户外/DOOH 与交通 VMS 已有先发优势，持续巡检排名并升级旧页参数与合规指引。' },
  { key: 'direct_tutorial', label: '正面攻坚（控制软件实机教程：NovaStar / Colorlight / Linsn / Huidu）', shortLabel: '正面攻坚 · 控制实机教程',
    strategy: '仅凭工程多品牌实机截图、软件版本、步骤与报错复现正面竞争；无实机材料一律 HOLD。' },
  { key: 'blue_ocean', label: '抢占蓝海（电费试算 / 亮度法规 / 海运装柜 / 防雷水损）', shortLabel: '抢占蓝海 · 电费/法规/装柜',
    strategy: '竞品尚未占位的真实采购痛点：美欧商业电价试算、夜间调光法规、40HQ 装柜与防雷水损防护。' },
  { key: 'component_selection', label: '通用选型与器件（COB / MiP / 电源驱动）', shortLabel: '通用选型 · COB/MiP/电源',
    strategy: '围绕灯珠封装（COB/MiP/SMD）、驱动 IC 与宽压电源原厂规格建立可引用选型矩阵。' },
] as const;
export type StrategicLaneKey = typeof CHIPSHOW_STRATEGIC_LANES[number]['key'];

export function classifyChipshowLane(text: string): StrategicLaneKey {
  if (/novastar|viplex|novalct|vnnox|colorlight|ledvision|linsn|ledstudio|huidu|hdplayer|rcfg|controller|receiving card|sending card|控制卡|控制软件|实机|教程|固件|firmware/i.test(text)) return 'direct_tutorial';
  if (/operating costs?|annual costs?|electricity|power consumption|\bkwh\b|tariff|watt|brightness regulation|luminance|night dimming|oaaa|ile plg|container|40hq|20gp|sea freight|shipping|packing|surge|lightning|water damage|waterproof|\bip6[5678]\b|solar|wide voltage|电费|用电|功耗|电价|运营成本|亮度法规|装柜|海运|防雷|浪涌|水损|宽电压/i.test(text)) return 'blue_ocean';
  if (/\bvms\b|variable message|ntcip|mutcd|en\s*12966|\bdooh\b|digital billboard|outdoor billboard|led billboard|highway|traffic sign|roadside|交通|情报板|诱导屏|户外广告牌|户外大屏/i.test(text)) return 'defend_lead';
  return 'component_selection';
}

export function httpUrl(value: string) {
  const url = URL.parse(value);
  return url && /^https?:\/\//i.test(value) && !url.username && !url.password ? url : null;
}
export function chipshowPageOwnership(value: string): 'own' | 'competitor' | 'unknown' {
  const url = httpUrl(value);
  if (!url) return 'unknown';
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  return CHIPSHOW_OWNED_DOMAINS.some(domain => host === domain || host.endsWith('.' + domain)) ? 'own' : 'competitor';
}

export const signalCommand = z.object({ signal_id: z.string().min(1).max(120) }).strict();
export type SeoGeoDraftAuditInput = {
  draftId: string; taskId: string; version: number; status: 'draft' | 'in_review' | 'approved'; updatedAt: string;
  titleEn: string; titleZh: string; bodyEn: string; metaDescriptionEn: string; keywordHypothesis: string;
  sourceUrl: string; sourcePublishedAt: string | null; publishedAt?: string | null; existingUrl?: string; isNewsBrief?: boolean;
  evidence: { claim: string; quote: string }[]; figures: { alt_en: string; caption_en: string }[];
};

export const SEO_GEO_RUBRIC = [
  { key: 'answerFirst', label: '直答首段 Answer-First', shortLabel: '直答首段', max: 25,
    rule: '首段 40–130 词得 12 分，25–39 或 131–170 词得 6 分。有量化参数、标准、版本或工况得 8 分。满 15 词且开头无套话得 5 分。' },
  { key: 'citabilityBlocks', label: '结构化可引用块 Citability Blocks', shortLabel: '可引用块', max: 25,
    rule: '对照表或同时有步骤和规格清单得 10 分，单个步骤或清单得 7 分。两处逐字引文得 10 分，一处得 6 分。有配图得 5 分。' },
  { key: 'onPageHygiene', label: '技术 SEO 规范 On-Page Hygiene', shortLabel: '技术SEO', max: 20,
    rule: '标题 35–70 字符、描述 90–165 字符各得 6 分，标题 25–34 或 71–85、描述 60–89 或 166–190 各得 3 分。有 H2 得 2 分，买家问句再得 2 分。所有配图替代文本均为 10–18 词得 4 分，均为 5–24 词得 2 分。' },
  { key: 'guardrails', label: '合规与零污染护栏 Guardrails', shortLabel: '合规护栏', max: 20,
    rule: '英文标题、正文、描述无汉字得 8 分，无跨品牌或内部品牌字样得 6 分。有效来源链接、逐字引文与无夸大断言三项齐备得 6 分。' },
  { key: 'schemaReadiness', label: '结构化数据就绪 Schema Readiness', shortLabel: 'Schema', max: 10,
    rule: '标题满 10 字符、描述满 50 字符各得 3 分，有效来源链接得 2 分，有引证或有效旧页链接再得 2 分。汉字或品牌串入英文时此项归零，关闭复制。' },
] as const;

const englishWords = (text: string) => text.match(/[a-z]+(?:['’-][a-z]+)*/gi)?.length ?? 0;
const linkLabels = (text: string) => text.replace(/\[([^\]]*)\]\([^)]+\)/g, '$1');
function leadParagraph(markdown: string) {
  const prose = linkLabels(markdown
    .replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1\s*$/gm, '\n')
    .replace(/<(table|figure|div|pre|ul|ol|blockquote|script|style|h[1-6])\b[^>]*>[\s\S]*?<\/\1>/gi, '\n')
    .replace(/^\s*(?:#{1,6}\s|\||<|!\[|[-*_]{3,}\s*$|[-*+]\s|\d+\.\s|>).*$|^[^\n]*\|[^\n]*\n(?=\s*[-:| ]+\|)/gm, ''));
  return prose.trim().split(/\r?\n\s*\r?\n/, 1)[0]!.trim();
}
const rangePoints = (n: number, min: number, max: number, low: number, high: number, points: number) =>
  n >= min && n <= max ? points : n >= low && n <= high ? points / 2 : 0;
const isoDate = z.union([z.iso.date(), z.iso.datetime({ offset: true })]);

export function evaluateSeoGeoReadiness(d: SeoGeoDraftAuditInput) {
  const actionItems: string[] = [];
  function check(points: number, max: number, fix: string) {
    if (points < max) actionItems.push(fix);
    return points;
  }
  const lead = leadParagraph(d.bodyEn), leadWordCount = englishWords(lead);
  const concrete = /\b\d+(?:[.,]\d+)?\s*(?:nits?|cd\/m[²2]|mm|cm|m|ft|k?Hz|k?Wh?|VAC|VDC|V|mA|A|%|°C|hours?|yrs?|years?|px|kg|lbs|IP\d{2})(?!\w)|\b(?:v\d+\.\d+|UL\s*\d+|IEC\s*\d+|NEMA|NTCIP|under|at\s+\d|measured|according to)\b/i.test(lead);
  const fluff = /^(?:in today['’]?s|in the fast-paced|in recent years|led displays have revolutionized|welcome to|when it comes to|as we all know)\b/i.test(lead);
  const answerFirst = check(rangePoints(leadWordCount, 40, 130, 25, 170, 12), 12, '用 40–130 个英文词在首段直接回答买家问题。')
    + check(concrete ? 8 : 0, 8, '在首段标明可核验的参数、版本或适用工况。')
    + check(leadWordCount >= 15 && !fluff ? 5 : 0, 5, '以具体结论开篇，删除套话并写足 15 个英文词。');
  const table = /\|[^\n]+\|[ \t]*\r?\n[ \t]*\|[| :\t-]+\|[ \t]*\r?\n[ \t]*\|[^\n]+\|/.test(d.bodyEn)
    || [...d.bodyEn.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)].some(m => (m[1].match(/<tr\b/gi)?.length ?? 0) >= 2);
  const steps = /(?:^|\n)\s*1\.\s+.+(?:\r?\n\s*2\.\s+.+)/.test(d.bodyEn);
  const bullets = /(?:^|\n)\s*[-*]\s+.+(?:\r?\n\s*[-*]\s+.+){2,}/.test(d.bodyEn);
  const citabilityBlocks = check(table || (steps && bullets) ? 10 : steps || bullets ? 7 : 0, 10, '添加参数对照表，或同时提供操作步骤与规格清单。')
    + check(d.evidence.length >= 2 ? 10 : d.evidence.length * 6, 10, '补齐两处可回查的原文逐字引证。')
    + check(d.figures.length ? 5 : 0, 5, '配置一张能解释参数或步骤的配图。');

  const title = d.titleEn.trim(), meta = d.metaDescriptionEn.trim();
  const headings = [...d.bodyEn.matchAll(/^##[ \t]+(.+)$/gm)].map(m => m[1]!.trim());
  const buyerHeading = headings.some(h => /\?$|^(?:how|what|why|when|which|should|can|where|checklist|step)\b/i.test(h));
  const lengths = d.figures.map(f => englishWords(f.alt_en));
  const altPoints = !lengths.length ? 0 : lengths.every(n => n >= 10 && n <= 18) ? 4 : lengths.every(n => n >= 5 && n <= 24) ? 2 : 0;
  const onPageHygiene = check(rangePoints(title.length, 35, 70, 25, 85, 6), 6, '将英文标题调整为 35–70 个字符。')
    + check(rangePoints(meta.length, 90, 165, 60, 190, 6), 6, '将英文页面描述调整为 90–165 个字符。')
    + check(buyerHeading ? 4 : headings.length ? 2 : 0, 4, '用买家问句或步骤标题组织二级标题。')
    + check(altPoints, 4, '为每张配图写 10–18 个英文词的替代文本。');

  const text = [title, d.bodyEn, meta].join('\n');
  const cjkLeak = /[\u3400-\u9fff]/.test(text.replace(/https?:\/\/[^\s<>)"']+/gi, ''));
  const prose = text.replace(/(\]\()\/[^)]*\)/g, '$1)').replace(/(https?:\/\/[^\s/<>)"']+)\/[^\s<>)"']*/gi, '$1');
  const brandLeak = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i.test(prose);
  const source = httpUrl(d.sourceUrl);
  const exaggerated = /(?:\b(?:best in the world|number one manufacturer|beats all competitors|100% guaranteed)|#1 led manufacturer)\b/i.test(prose);
  const guardrails = check(cjkLeak ? 0 : 8, 8, '清理英文标题、正文或描述中的汉字。')
    + check(brandLeak ? 0 : 6, 6, '删除英文公开字段中的跨品牌或内部品牌字样。')
    + check(source && d.evidence.length && !exaggerated ? 6 : 0, 6, '核对来源链接与引文，删除未经归属的最高级断言。');
  const published = isoDate.safeParse(d.publishedAt);
  const schemaCopyable = !brandLeak && !cjkLeak;
  const schemaReadiness = schemaCopyable
    ? check(title.length >= 10 ? 3 : 0, 3, '补足 Schema 英文标题至 10 个字符。')
      + check(meta.length >= 50 ? 3 : 0, 3, '补足 Schema 英文描述至 50 个字符。')
      + check(source ? 2 : 0, 2, '填写有效的 HTTP(S) 原文链接。')
      + check(d.evidence.length || httpUrl(d.existingUrl ?? '') ? 2 : 0, 2, '补充引证或有效旧页链接。')
    : check(0, 10, '修复英文护栏问题后再复制结构化数据。');
  const org = { '@type': 'Organization', name: 'Chipshow', url: 'https://www.chipshow.com' };
  const jsonLd: Record<string, unknown> = schemaCopyable ? {
    '@context': 'https://schema.org', '@type': d.isNewsBrief ? 'NewsArticle' : 'TechArticle',
    headline: title, description: meta, inLanguage: 'en', author: org, publisher: org,
    ...(published.success && { datePublished: published.data }),
    ...(source && { citation: d.sourceUrl }),
    ...(d.existingUrl && /^https:\/\//i.test(d.existingUrl) && chipshowPageOwnership(d.existingUrl) === 'own' && { url: d.existingUrl }),
  } : {};
  return { answerFirst, citabilityBlocks, onPageHygiene, guardrails, schemaReadiness,
    total: answerFirst + citabilityBlocks + onPageHygiene + guardrails + schemaReadiness,
    cjkLeak, brandLeak, schemaCopyable, jsonLd, leadWordCount, actionItems };
}

export function parseMicros(value: string | null | undefined): bigint | null {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(value?.trim() ?? '');
  if (!match) return null;
  const fraction = match[2] ?? '';
  return BigInt(match[1]!) * 1_000_000n + BigInt(fraction.padEnd(6, '0').slice(0, 6)) + (fraction.charAt(6) >= '5' ? 1n : 0n);
}
export function formatMicros(micros: bigint): string {
  const digits = micros.toString().padStart(7, '0');
  return digits.slice(0, -6) + '.' + digits.slice(-6);
}
export type HonestCostStatus = 'none' | 'actual_only' | 'includes_estimate' | 'unspecified_basis' | 'unverified';
export type OrphanReceiptCategory = 'zero_draft_task' | 'blocked_task' | 'unlinked_pitch' | 'unlinked_other';
export type GlobalReceiptAttemptInput = {
  receiptId: number; attempt: number; attemptCount?: number; purpose: string; subject: string | null;
  service: string; model: string | null; status: 'pending' | 'received' | 'failed' | 'unknown';
  cost: string | null; currency: string | null; costBasis: 'actual' | 'estimated' | null;
};
export type GlobalReceiptLinks = {
  draftIds: ReadonlySet<string>; tasks: ReadonlyMap<string, { state: string; draftCount: number }>;
  recommendations: ReadonlyMap<string, { taskId: string | null; draftCount: number }>;
};
export type CostBucket = { attemptCount: number; unverifiedAttempts: number; status: HonestCostStatus;
  byCurrency: Record<string, { actual: string; estimated: string; unspecified: string; total: string }> };
type Tally = { attemptCount: number; unverifiedAttempts: number;
  hasUnspecified: boolean; hasEstimate: boolean;
  amounts: Map<string, { actual: bigint; estimated: bigint; unspecified: bigint }> };
function tally(): Tally { return { attemptCount: 0, unverifiedAttempts: 0, hasUnspecified: false, hasEstimate: false, amounts: new Map() }; }
function countCost(bucket: Tally, a: GlobalReceiptAttemptInput, micros: bigint | null) {
  const count = a.attemptCount ?? 1;
  bucket.attemptCount += count;
  if (micros === null || !a.currency) { bucket.unverifiedAttempts += count; return; }
  bucket.hasUnspecified ||= a.costBasis == null;
  bucket.hasEstimate ||= a.costBasis === 'estimated';
  const amounts = bucket.amounts.get(a.currency) ?? { actual: 0n, estimated: 0n, unspecified: 0n };
  amounts[a.costBasis ?? 'unspecified'] += micros;
  bucket.amounts.set(a.currency, amounts);
}
function summarize(bucket: Tally): CostBucket {
  const status = !bucket.attemptCount ? 'none' : bucket.unverifiedAttempts > 0 ? 'unverified'
    : bucket.hasUnspecified ? 'unspecified_basis' : bucket.hasEstimate ? 'includes_estimate' : 'actual_only';
  return { attemptCount: bucket.attemptCount, unverifiedAttempts: bucket.unverifiedAttempts, status,
    byCurrency: Object.fromEntries([...bucket.amounts].map(([currency, a]) => [currency, {
      actual: formatMicros(a.actual), estimated: formatMicros(a.estimated), unspecified: formatMicros(a.unspecified),
      total: formatMicros(a.actual + a.estimated + a.unspecified),
    }])) };
}
function orphanCategory(subject: string | null, links: GlobalReceiptLinks): OrphanReceiptCategory | null {
  const [kind, id] = (subject ?? '').split(':');
  if (!id) return 'unlinked_other';
  switch (kind) {
    case 'studio-draft': case 'studio-revision': return links.draftIds.has(id) ? null : 'unlinked_other';
    case 'studio-pitch': case 'studio-recommendation': return links.recommendations.get(id)?.draftCount ? null : 'unlinked_pitch';
    case 'studio-task': case 'studio-fragment': {
      const task = links.tasks.get(id);
      return task?.draftCount ? null : task?.state === 'blocked' ? 'blocked_task' : 'zero_draft_task';
    }
    default: return 'unlinked_other';
  }
}
export function summarizeGlobalStudioReceipts(attempts: readonly GlobalReceiptAttemptInput[], links: GlobalReceiptLinks) {
  const all = tally(), linked = tally(), orphan = tally(), pipeline = tally();
  const categories = { zero_draft_task: tally(), blocked_task: tally(), unlinked_pitch: tally(), unlinked_other: tally() };
  const purposes = new Map<string, Tally>(), seen = new Set<string>();
  const items = new Map<string, { category: OrphanReceiptCategory; subject: string; purpose: string; bucket: Tally }>();
  for (const a of attempts) {
    const key = `${a.receiptId}:${a.attempt}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const micros = parseMicros(a.cost);
    if (!a.purpose.startsWith('studio_') && !a.subject?.startsWith('studio-')) {
      const purpose = purposes.get(a.purpose) ?? tally();
      purposes.set(a.purpose, purpose);
      countCost(pipeline, a, micros);
      countCost(purpose, a, micros);
      continue;
    }
    countCost(all, a, micros);
    const category = orphanCategory(a.subject, links);
    if (!category) { countCost(linked, a, micros); continue; }
    countCost(orphan, a, micros);
    countCost(categories[category], a, micros);
    const subject = a.subject ?? '(无 subject)', group = JSON.stringify([category, subject, a.purpose]);
    const item = items.get(group) ?? { category, subject, purpose: a.purpose, bucket: tally() };
    countCost(item.bucket, a, micros);
    items.set(group, item);
  }
  const orphanItems = [...items.values()].sort((a, b) => b.bucket.attemptCount - a.bucket.attemptCount)
    .slice(0, 50).map(({ bucket, ...item }) => ({ ...item, ...summarize(bucket) }));
  return { allStudio: summarize(all), draftLinkedStudio: summarize(linked),
    orphanStudio: { ...summarize(orphan), byCategory: Object.fromEntries(Object.entries(categories).map(([k,v]) => [k, summarize(v)])) as Record<OrphanReceiptCategory, CostBucket>, orphanItems },
    nonStudioPipeline: { ...summarize(pipeline), byPurpose: Object.fromEntries([...purposes].map(([k,v]) => [k, summarize(v)])) as Record<string, CostBucket> } };
}

export type SignalKind = 'gsc' | 'semrush';
export type SignalRow = { id: string; query: string; page: string; position: number; period: string | null;
  ownership: ReturnType<typeof chipshowPageOwnership>; lane: StrategicLaneKey; matchedQuestionId: string | null; matchedRecommendationId: string | null };
export type GscRow = SignalRow & { impressions: number | null; clicks: number | null; ctr: number | null;
  opportunityKind: 'striking_distance' | 'low_ctr' | 'defend_top3' | 'deep_rank'; lowCtrHighImpression: boolean };
export type SemrushRow = SignalRow & { volume: number | null; competitorGap: boolean };
export type SearchBatch = { id: string; kind: SignalKind; row_count: number; created_at: string };
type SearchPanel<T> = { totalRows: number; latestPeriod: string | null; rows: T[]; batches: SearchBatch[] };
export type DraftAudit = Pick<SeoGeoDraftAuditInput, 'draftId'|'taskId'|'version'|'status'|'updatedAt'|'titleEn'|'titleZh'>
  & ReturnType<typeof evaluateSeoGeoReadiness>;
export const seoGeoBoardOptions = z.object({
  view: z.enum(['discover', 'preflight', 'ops', 'outcomes', 'all']).optional(),
  draftId: z.string().min(1).max(120).optional(),
  window: z.enum(['7d', '30d', 'all']).optional(),
});
export type SeoGeoBoardOptions = z.infer<typeof seoGeoBoardOptions>;
export type DraftOption = Pick<SeoGeoDraftAuditInput, 'draftId'|'titleEn'|'titleZh'|'version'|'status'>;
export type PersonaJudgment = { draftId: string; personaId: string; rating: number; rationale: string; buyerReactionPreview: string; recordedAt: string };
export type SeoGeoBoardResponse = {
  geoPersonas: GeoPersona[];
  geoPersonasCustomized: boolean;
  draftOptions: DraftOption[];
  selectedDraftPersonaInput: (DraftOption & {bodyEn: string}) | null;
  personaJudgments: PersonaJudgment[];
  conversionReadiness?: CommercialConversionReadiness | null;
  llmsTxtEntry?: string | null;
  cadConversionCalloutEn?: string | null;
  d6ComplianceSummary?: D6ComplianceSummary | null;
  projectMaterialCheck?: ProjectBidMaterialCheck | null;
  preBidChecklistEn?: string | null;
  rfiClarificationBlockEn?: string | null;
  outcomesSummary?: GeoOutcomesSummary;
  outcomesPanel?: GeoOutcomesPanel;
  baselineSeedPresent: boolean;
  demand: { recordCount: number; groupCount: number; roleCount: number; batchCount: number };
  questions: { totalQuestions: number; activeQuestions: number; boundExistingUrlCount: number; geoGapCount: number; byLane: Record<StrategicLaneKey, number> };
  recommendations: { pendingCount: number; weeklyLimit: number | null; lookbackDays: number | null; adoptedCount: number;
    rejectedCount: number; adoptionRate: number | null; updateOpportunityCount: number; updatesCompletedCount: number; manualTotalCount: number };
  drafts: { totalCount: number; draftCount: number; inReviewCount: number; approvedCount: number; wordpressShadowDeliveredCount: number };
  social: { totalCount: number; linkedinCount: number; facebookCount: number; approvedCount: number; enCount: number; zhCount: number };
  connectors: { id: 'gsc_api'|'ga4_api'|'bing_api'|'semrush_csv'; label: string; state: 'pending_auth'|'not_connected'|'csv_snapshot';
    badgeText: string; importedBatches: number; importedRows: number }[];
  gscPanel: SearchPanel<GscRow> & { strikingDistanceCount: number; lowCtrHighImpressionCount: number };
  semrushPanel: SearchPanel<SemrushRow> & { competitorGapCount: number; lanes: (typeof CHIPSHOW_STRATEGIC_LANES[number] & {
    ownSignalCount: number; competitorGapCount: number; totalQuestionCount: number; blankGapQuestionCount: number })[] };
  draftAudits: DraftAudit[]; receiptLedger: ReturnType<typeof summarizeGlobalStudioReceipts>;
};
type BoardFunnel = Pick<SeoGeoBoardResponse, 'demand'|'questions'|'recommendations'|'drafts'|'social'|'outcomesSummary'>;
export type ScopedSeoGeoBoard = BoardFunnel & (
  | ({view: 'discover'} & Pick<SeoGeoBoardResponse, 'gscPanel'|'semrushPanel'>)
  | ({view: 'preflight'} & Pick<SeoGeoBoardResponse, 'draftAudits'|'draftOptions'|'selectedDraftPersonaInput'|'personaJudgments'|'geoPersonas'|'geoPersonasCustomized'|'conversionReadiness'|'llmsTxtEntry'|'cadConversionCalloutEn'|'d6ComplianceSummary'|'projectMaterialCheck'|'preBidChecklistEn'|'rfiClarificationBlockEn'>)
  | ({view: 'ops'; gscBatches: SearchBatch[]; semrushBatches: SearchBatch[]} & Pick<SeoGeoBoardResponse, 'baselineSeedPresent'|'connectors'|'receiptLedger'>)
  | ({view: 'outcomes'} & Pick<SeoGeoBoardResponse, 'outcomesPanel'|'draftOptions'>)
);
export type SeedCounts = { inquiry: number; gsc: number; semrush: number; questions: number; recommendations: number; reused: number };
export type WithdrawSeedCounts = { batches: number; questions: number; recommendations: number; settings: number };

export const commercialKbQuery = z.object({
  scope: z.enum(['all', 'fact', 'competitor', 'source', 'reply', 'replacement']).default('all'),
  q: z.string().trim().max(200).default(''),
  page: z.coerce.number().int().positive().default(1),
  cardId: z.string().min(1).max(200).optional(),
}).strict();
export type CommercialKbQuery = z.infer<typeof commercialKbQuery>;
export const COMMERCIAL_KB_PAGE_SIZE = 12;
export type KnowledgeLink = { label: string; url: string };
export type KnowledgeEvidence = {
  id: string; title: string; excerpt: string; status: string; locator: string; links: KnowledgeLink[];
} & (
  | { kind: 'fact'; cfgId: string; item: string; recordType: string; family: string; requestedFamily: string;
      scope: string; permission: string; commercialCopy: string }
  | { kind: 'competitor' | 'source'; organization: string; topic: string; summary: string; accessedAt: string; observation: string }
);
export type KnowledgeCardSummary = { id: string; kind: 'reply' | 'replacement'; title: string; topic: string };
export type KnowledgeCard = KnowledgeCardSummary & {
  body: string; copyIssue: string; attachments: KnowledgeLink[]; attachmentCount: number; nextStep: string;
  referenceCount: number;
  references: { id: string; evidence: KnowledgeEvidence | null }[];
  sourceUrl: string; location: string; originalText: string; reason: string;
};
export type CommercialKbResult = { state: 'missing' | 'invalid' } | {
  state: 'ready'; release: string; asOf: string;
  counts: Record<KnowledgeEvidence['kind'], { total: number; verified: number; archiveOnly: number; unavailable: number }>;
  total: number; rows: KnowledgeEvidence[]; cards: KnowledgeCardSummary[]; card: KnowledgeCard | null;
};
export * from './studio-4k-configurator.ts';
