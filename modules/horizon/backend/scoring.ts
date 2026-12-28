import { GEO_PILLARS, aihotSignalScore, type AihotSignalScore } from '@aihot/contracts/geo-hub';

type HorizonSignal = {
  title: string; excerpt: string; url: string; publishedAt: string; channels: readonly string[];
  comments?: number; readings?: readonly { summary?: string; tags?: readonly string[]; blocks?: readonly unknown[]; references?: readonly unknown[]; score?: number | null }[];
};

const clamp = (value: number) => Math.max(0, Math.min(100, Math.round(value)));
const freshness = (publishedAt: string, now: Date) => {
  const at = Date.parse(publishedAt);
  if (!Number.isFinite(at)) return 0;
  const ageMs = now.getTime() - at;
  if (ageMs < 0) return 0;
  const days = ageMs / 86_400_000;
  return days <= 7 ? 100 : days <= 30 ? 90 : days <= 90 ? 75 : days <= 365 ? 55 : 30;
};

function meaningfulItemCount(items: readonly unknown[] | undefined): number {
  return (items ?? []).filter((item) => {
    if (typeof item === 'string') return item.trim().length > 0;
    if (!item || typeof item !== 'object') return false;
    return Object.values(item).some((value) => typeof value === 'string' && value.trim().length > 0);
  }).length;
}

function pillar(signal: HorizonSignal): string {
  const haystack = [signal.title, signal.excerpt, ...(signal.readings ?? []).flatMap((reading) => [reading.summary, ...(reading.tags ?? [])])].filter(Boolean).join(' ').toLowerCase();
  if (['outdoor', 'dooh', 'stadium', 'weather', 'permit'].some((term) => haystack.includes(term))) return 'P05';
  const rules: Array<[string, string[]]> = [
    ['P01', ['smd', 'cob', 'mip', 'chip', 'optic']], ['P02', ['driver', 'pwm', 'refresh', 'camera', 'gray']], ['P03', ['processor', 'calibration', 'control', 'firmware']],
    ['P04', ['power', 'thermal', 'energy', 'tco', 'watt']], ['P05', ['outdoor', 'dooh', 'weather', 'permit', 'ip65', 'ip66', 'stadium']], ['P06', ['virtual production', 'cinema', 'broadcast', 'rental']],
    ['P07', ['retail', 'transparent', '3d', 'stadium']], ['P08', ['meeting', 'control room', 'fine pitch', 'indoor']], ['P09', ['certification', 'rfp', 'fat', 'sat', 'qa']], ['P10', ['radar', 'buyer', 'procurement', 'trend']],
  ];
  const result = rules.map(([id, terms]) => [id, terms.filter((term) => haystack.includes(term)).length] as const).sort((a, b) => b[1] - a[1]);
  return result[0]![1] ? result[0]![0] : GEO_PILLARS[9].id;
}

function tier(total: number): AihotSignalScore['tier'] {
  return total >= 88 ? 'A+' : total >= 78 ? 'A' : total >= 65 ? 'B' : 'C';
}

export function scoreHorizonSignal(signal: HorizonSignal, now = new Date()): AihotSignalScore {
  const reading = signal.readings?.[0];
  const sourceText = [signal.title, signal.excerpt, reading?.summary, ...(reading?.tags ?? [])].filter(Boolean).join(' ').toLowerCase();
  const blockCount = meaningfulItemCount(reading?.blocks);
  const referenceCount = meaningfulItemCount(reading?.references);
  const buyerIntent = clamp(35 + ['buy', 'spec', 'cost', 'rfp', 'solution', 'recommend', '采购', '项目'].filter((term) => sourceText.includes(term)).length * 10 + Math.min(15, signal.comments ?? 0));
  const technicalDepth = clamp(25 + Math.min(45, sourceText.length / 18) + Math.min(20, blockCount * 5));
  const geoCitation = clamp(30 + Math.min(35, referenceCount * 10) + (signal.url.startsWith('https://') ? 15 : 0));
  const freshnessScore = freshness(signal.publishedAt, now);
  const evidenceRichness = clamp(25 + Math.min(35, referenceCount * 8) + Math.min(30, blockCount * 6) + Math.min(10, signal.channels.length * 2));
  const axes = { buyerIntent, technicalDepth, geoCitation, freshness: freshnessScore, evidenceRichness };
  const total = clamp(buyerIntent * 0.25 + technicalDepth * 0.25 + geoCitation * 0.2 + freshnessScore * 0.15 + evidenceRichness * 0.15);
  return aihotSignalScore.parse({ total, tier: tier(total), pillarId: pillar(signal), axes, reason: 'AIHOT rules score buyer relevance, technical depth, GEO citation opportunity, freshness and evidence richness.', label: 'AIHOT规则分' });
}
