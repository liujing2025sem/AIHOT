import { GEO_PILLARS, aihotSignalScore, type AihotSignalScore, type HubScoreBreakdown } from '@aihot/contracts/geo-hub';

export type HubArticleScoringInput = {
  titleEn?: string;
  tldrEn?: string;
  bodyEn?: string;
  buyerPersona?: string;
  geoIntent?: string;
  keywordHypothesis?: string;
  questionsZh?: readonly string[];
  evidence?: readonly { claim?: string; quote?: string }[];
  mediaLinks?: readonly unknown[];
  figures?: readonly unknown[];
  faqs?: readonly unknown[];
  tableCount?: number;
  wordCount?: number;
  publishedAt?: string | Date;
};

export type HubScore = { geoScore: number; scoreTier: 'A+' | 'A' | 'B' | 'C'; scoreBreakdown: HubScoreBreakdown };

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const text = (value: unknown) => typeof value === 'string' ? value.toLowerCase() : '';
const count = (value: readonly unknown[] | undefined) => value?.length ?? 0;

function tier(score: number): HubScore['scoreTier'] {
  if (score >= 88) return 'A+';
  if (score >= 78) return 'A';
  if (score >= 65) return 'B';
  return 'C';
}

function freshnessScore(publishedAt: string | Date | undefined, now: Date): number {
  if (!publishedAt) return 45;
  const at = new Date(publishedAt).getTime();
  if (!Number.isFinite(at)) return 0;
  const ageMs = now.getTime() - at;
  if (ageMs < 0) return 0;
  const days = ageMs / 86_400_000;
  if (days <= 7) return 100;
  if (days <= 30) return 90;
  if (days <= 90) return 75;
  if (days <= 365) return 55;
  return 30;
}

const ENGINEERING_FACT = /\b\d+(?:[.,]\d+)?\s*(?:mm|cm|m2|m²|m|nits?|cd\/m2|cd\/m²|hz|w\/m2|w\/m²|kw|kwh|v|a|%|px|°c|c)\b/giu;

function engineeringFactCount(value: string): number {
  return [...value.matchAll(ENGINEERING_FACT)].length;
}

function keywordStuffingRatio(body: string, hypothesis: string): number {
  const keyword = hypothesis.trim().toLowerCase();
  if (!keyword || !body.trim()) return 0;
  const words = body.trim().split(/\s+/u).filter(Boolean).length;
  const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
  const hits = [...body.toLowerCase().matchAll(new RegExp(`\\b${escaped}\\b`, 'gu'))].length;
  return words === 0 ? 0 : hits / words;
}

export function scoreHubArticle(article: HubArticleScoringInput, now = new Date()): HubScore {
  const searchable = [article.titleEn, article.tldrEn, article.buyerPersona, article.geoIntent, article.keywordHypothesis].map(text).join(' ');
  const buyingWords = ['buy', 'spec', 'price', 'cost', 'rfp', 'compare', 'recommend', 'solution', 'procurement', '采购', '规格'];
  const intentHits = buyingWords.filter((word) => searchable.includes(word)).length;
  const buyerIntent = clamp(40 + intentHits * 10 + (text(article.buyerPersona) ? 15 : 0) + (text(article.geoIntent) ? 10 : 0));
  const words = article.wordCount ?? (article.bodyEn ? article.bodyEn.trim().split(/\s+/u).filter(Boolean).length : 0);
  const technicalTerms = ['pixel', 'refresh', 'brightness', 'cabinet', 'thermal', 'power', 'ip65', 'ip66', 'certification', 'voltage', 'mm', 'hz', 'nit', 'pixel pitch'];
  const technicalHits = technicalTerms.filter((term) => searchable.includes(term) || text(article.bodyEn).includes(term)).length;
  const body = text(article.bodyEn);
  const quantitativeFacts = engineeringFactCount([searchable, body].join(' '));
  const stuffingRatio = keywordStuffingRatio(body, text(article.keywordHypothesis));
  const stuffingPenalty = stuffingRatio > 0.025 ? Math.min(25, Math.ceil((stuffingRatio - 0.025) * 1000)) : 0;
  const technicalDepth = clamp(25 + Math.min(40, Math.floor(words / 120)) + technicalHits * 4 + Math.min(15, (article.tableCount ?? 0) * 5) + Math.min(15, quantitativeFacts * 2) - stuffingPenalty);
  const evidenceCount = count(article.evidence);
  const verifiedQuotes = (article.evidence ?? []).filter((item) => Boolean(item.quote?.trim()) && (item.quote?.trim().length ?? 0) >= 20).length;
  const primaryCitations = (article.mediaLinks ?? []).filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const record = item as Record<string, unknown>;
    return typeof record.url === 'string' && /^https:\/\//u.test(record.url) && typeof record.organization === 'string' && Boolean(record.organization.trim());
  }).length;
  const citationText = (article.evidence ?? []).reduce((sum, item) => sum + (item.quote?.trim() ? 1 : 0) + (item.claim?.trim() ? 1 : 0), 0);
  const geoCitation = clamp(30 + Math.min(35, evidenceCount * 8) + Math.min(20, citationText * 2) + Math.min(15, count(article.questionsZh) * 3) + Math.min(12, verifiedQuotes * 4) + Math.min(10, primaryCitations * 3));
  const freshness = freshnessScore(article.publishedAt, now);
  const richMedia = clamp(30 + Math.min(25, count(article.mediaLinks) * 6) + Math.min(25, count(article.figures) * 12) + Math.min(20, count(article.faqs) * 5) + Math.min(10, (article.tableCount ?? 0) * 3));
  const scoreBreakdown = { buyerIntent, technicalDepth, geoCitation, freshness, richMedia } satisfies HubScoreBreakdown;
  const geoScore = clamp(buyerIntent * 0.25 + technicalDepth * 0.25 + geoCitation * 0.2 + freshness * 0.15 + richMedia * 0.15);
  return { geoScore, scoreTier: tier(geoScore), scoreBreakdown };
}

type HorizonSignalLike = {
  title: string;
  excerpt: string;
  url: string;
  publishedAt: string;
  channels: readonly string[];
  comments?: number;
  readings?: readonly { score?: number | null; summary?: string; tags?: readonly string[]; blocks?: readonly unknown[]; references?: readonly unknown[] }[];
};

function bestPillar(signal: HorizonSignalLike): string {
  const haystack = [signal.title, signal.excerpt, ...(signal.readings ?? []).flatMap((reading) => [reading.summary, ...(reading.tags ?? [])])].join(' ').toLowerCase();
  if (['outdoor', 'dooh', 'stadium', 'weather', 'permit'].some((term) => haystack.includes(term))) return 'P05';
  const rules: Array<[string, string[]]> = [
    ['P01', ['smd', 'cob', 'mip', 'chip', 'optic']], ['P02', ['driver', 'pwm', 'refresh', 'camera', 'gray']], ['P03', ['processor', 'calibration', 'control', 'firmware']],
    ['P04', ['power', 'thermal', 'energy', 'tco', 'watt']], ['P05', ['outdoor', 'dooh', 'weather', 'permit', 'ip65', 'ip66', 'stadium']], ['P06', ['virtual production', 'cinema', 'broadcast', 'rental']],
    ['P07', ['retail', 'transparent', '3d', 'stadium']], ['P08', ['meeting', 'control room', 'fine pitch', 'indoor']], ['P09', ['certification', 'rfp', 'fat', 'sat', 'qa']], ['P10', ['radar', 'buyer', 'procurement', 'trend']],
  ];
  const ranked = rules.map(([id, terms]) => [id, terms.reduce((n, term) => n + (haystack.includes(term) ? 1 : 0), 0)] as const).sort((a, b) => b[1] - a[1]);
  return ranked[0]![1] > 0 ? ranked[0]![0] : GEO_PILLARS[9].id;
}

export function scoreHorizonSignal(signal: HorizonSignalLike, now = new Date()): AihotSignalScore {
  const reading = signal.readings?.[0];
  const sourceText = [signal.title, signal.excerpt, reading?.summary, ...(reading?.tags ?? [])].filter(Boolean).join(' ');
  const buyerIntent = clamp(35 + (['buy', 'spec', 'cost', 'rfp', 'solution', 'recommend', '采购', '项目'].filter((word) => sourceText.toLowerCase().includes(word)).length * 10) + Math.min(15, signal.comments ?? 0));
  const technicalDepth = clamp(25 + Math.min(45, sourceText.length / 18) + Math.min(20, (reading?.blocks?.length ?? 0) * 5));
  const geoCitation = clamp(30 + Math.min(35, (reading?.references?.length ?? 0) * 10) + (signal.url.startsWith('https://') ? 15 : 0));
  const freshness = freshnessScore(signal.publishedAt, now);
  const evidenceRichness = clamp(25 + Math.min(35, (reading?.references?.length ?? 0) * 8) + Math.min(30, (reading?.blocks?.length ?? 0) * 6) + Math.min(10, signal.channels.length * 2));
  const axes = { buyerIntent, technicalDepth, geoCitation, freshness, evidenceRichness };
  const total = clamp(buyerIntent * 0.25 + technicalDepth * 0.25 + geoCitation * 0.2 + freshness * 0.15 + evidenceRichness * 0.15);
  const upstream = reading?.score;
  const reason = `AIHOT rules combine buyer relevance, technical depth, citation opportunity, freshness and evidence richness${upstream === null || upstream === undefined ? '' : '; upstream Horizon score retained separately'}.`;
  return aihotSignalScore.parse({ total, tier: tier(total), pillarId: bestPillar(signal), axes, reason, label: 'AIHOT规则分' });
}
