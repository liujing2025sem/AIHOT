import { z } from 'zod';
import {
  D6_SERIES_BOM_GUARD,
  d5GeoTopicIdSchema,
  EVIDENCE_IDENTITIES,
  evidenceIdentitySchema,
  type EvidenceIdentity,
} from './d6-bridge.ts';

export const CHIPSHOW_WAREHOUSE_STOCK_SERIES = [
  'C-Slim',
  'C-Smart',
  'C-Lite Plus',
  'C-Max',
  'C-Easy',
] as const;
export type ChipshowWarehouseStockSeries = (typeof CHIPSHOW_WAREHOUSE_STOCK_SERIES)[number];

/** Read-only desensitized CRM baseline from crm_win_baseline_20261124.json (ZERO PII). */
export const CHIPSHOW_CRM_WIN_BASELINE = {
  evidenceIdentity: 'FIRST_PARTY_MEASURED' as const,
  asOf: '2026-11-24' as const,
  wonDealsTotal: 1367,
  overseasWonDeals: 1093,
  domesticChinaWonDeals: 274,
  smbSweetSpotMaxSqm: 30,
  smbSweetSpotCount: 1077,
  smbSweetSpotSharePct: 78.79,
  goldenBand5To15SqmCount: 496,
  goldenBand5To15SqmSharePct: 36.28,
  cadAndSizingSupportedWonCount: 85,
  cadAndSizingSupportedWonDenominator: 106,
  cadAndSizingShareOfSupportedWonPct: 80.19,
  localStockOrdersCount: 1640,
  businessOrdersTotal: 4338,
  localStockSharePct: 37.81,
  usWarehouseOrderRefs: 843,
  nlEuWarehouseOrderRefs: 797,
  localStockSeries: CHIPSHOW_WAREHOUSE_STOCK_SERIES,
  novQualifiedInquiriesTotal: 87,
  novUncapturedCrmLeakageCount: 31,
  novUncapturedGradeACount: 15,
} as const;

export const AI_CITATION_PLATFORMS = ['chatgpt', 'perplexity', 'google_aio', 'gemini'] as const;
export type AiCitationPlatform = (typeof AI_CITATION_PLATFORMS)[number];

export const AI_CITATION_STATUSES = ['cited', 'mentioned', 'absent', 'unmeasured'] as const;
export type AiCitationStatus = (typeof AI_CITATION_STATUSES)[number];

export const CHIPSHOW_SITE_CODES = ['global', 'us', 'eu'] as const;
export type ChipshowSiteCode = (typeof CHIPSHOW_SITE_CODES)[number];

const OWNED_HOSTS = ['chipshow.com', 'chipshowledusa.com', 'chipshow.eu'] as const;
function isOwnedChipshowUrl(value: string): boolean {
  const parsed = URL.parse(value);
  if (!parsed || !/^https?:$/i.test(parsed.protocol) || parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
  return OWNED_HOSTS.some(domain => host === domain || host.endsWith('.' + domain));
}

export const chipshowOwnedUrlSchema = z.url().refine(
  isOwnedChipshowUrl,
  'Published URL must belong to chipshow.com, chipshowledusa.com, or chipshow.eu',
);

export const AiCitationSnapshotSchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  platform: z.enum(AI_CITATION_PLATFORMS),
  query: z.string().trim().min(2).max(240),
  status: z.enum(AI_CITATION_STATUSES),
  citedUrl: z.url().nullable().optional(),
  competitorCited: z.string().trim().max(160).nullable().optional(),
  checkedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
  notes: z.string().trim().max(400).optional(),
}).strict();
export type AiCitationSnapshot = z.infer<typeof AiCitationSnapshotSchema>;

export const PublishedGeoOutcomeSchema = z.object({
  id: z.string().trim().min(1).max(120),
  draftId: z.string().trim().min(1).max(120),
  draftVersion: z.int().positive(),
  publishedUrl: chipshowOwnedUrlSchema,
  site: z.enum(CHIPSHOW_SITE_CODES),
  publishedAt: z.iso.date(),
  whatsappShortcode: z.string().trim().max(64).nullable().optional(),
  cadHookEnabled: z.boolean().default(true),
  targetGeoTopicId: d5GeoTopicIdSchema.nullable().optional(),
  linkedSeries: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
  citations: z.array(AiCitationSnapshotSchema).default([]),
  qualifiedInquiriesCount: z.int().nonnegative().nullable().default(null),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
}).strict();
export type PublishedGeoOutcome = z.infer<typeof PublishedGeoOutcomeSchema>;

export const upsertPublishedGeoOutcomeCommand = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  draftId: z.string().trim().min(1).max(120),
  draftVersion: z.int().positive(),
  publishedUrl: chipshowOwnedUrlSchema,
  site: z.enum(CHIPSHOW_SITE_CODES),
  publishedAt: z.iso.date(),
  whatsappShortcode: z.string().trim().max(64).nullable().optional(),
  cadHookEnabled: z.boolean().default(true),
  targetGeoTopicId: d5GeoTopicIdSchema.nullable().optional(),
  linkedSeries: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
  qualifiedInquiriesCount: z.int().nonnegative().nullable().optional(),
}).strict();
export type UpsertPublishedGeoOutcomeCommand = z.infer<typeof upsertPublishedGeoOutcomeCommand>;

export const recordAiCitationCheckCommand = z.object({
  platform: z.enum(AI_CITATION_PLATFORMS),
  query: z.string().trim().min(2).max(240),
  status: z.enum(['cited', 'mentioned', 'absent']),
  citedUrl: z.url().nullable().optional(),
  competitorCited: z.string().trim().max(160).nullable().optional(),
  checkedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
  notes: z.string().trim().max(400).optional(),
  qualifiedInquiriesCount: z.int().nonnegative().nullable().optional(),
}).strict();
export type RecordAiCitationCheckCommand = z.infer<typeof recordAiCitationCheckCommand>;

export type PublishedGeoOutcomeView = PublishedGeoOutcome & {
  latestApprovedDraftVersion: number | null;
  needsRepublishSync: boolean;
  draftTitleEn: string | null;
  draftTitleZh: string | null;
  platformStatus: Record<AiCitationPlatform, AiCitationStatus>;
};

export type GeoOutcomesSummary = {
  registeredCount: number;
  versionDriftCount: number;
  citationDistribution: Record<AiCitationStatus, number>;
  totalCitationChecks: number;
  measuredInquiryPages: number;
  unmeasuredInquiryPages: number;
  qualifiedInquiriesTotal: number | null;
};

export type GeoOutcomesPanel = {
  summary: GeoOutcomesSummary;
  outcomes: PublishedGeoOutcomeView[];
  crmBaseline: typeof CHIPSHOW_CRM_WIN_BASELINE;
};

export type CommercialConversionCheckId =
  | 'smb_sweet_spot_math'
  | 'cad_layout_hook'
  | 'local_warehouse_spot_stock'
  | 'evidence_and_zero_hype';

export type CommercialConversionCheck = {
  id: CommercialConversionCheckId;
  labelZh: string;
  crmProofZh: string;
  passed: boolean;
  applicable: boolean;
  detailZh: string;
};

export type D6ComplianceSummary = {
  schemaSpec: 'SCHEMA-SPEC-v1.0';
  valid5Tier: boolean;
  detectedIdentities: EvidenceIdentity[];
  legacyIdentitiesFound: string[];
  bomGuardRequired: boolean;
  bomClaimRisk: boolean;
  cjkLeak: boolean;
  brandLeak: boolean;
  hypeLeak: boolean;
};

export type CommercialConversionInput = {
  titleEn: string;
  bodyEn: string;
  metaDescriptionEn?: string;
  linkedSeries?: readonly string[];
  evidenceIdentities?: readonly string[];
  sourceUrl?: string;
};

export type CommercialConversionReadiness = {
  passedCount: number;
  totalChecks: 4;
  scorePct: number;
  detectedStockSeries: ChipshowWarehouseStockSeries[];
  checks: CommercialConversionCheck[];
  d6ComplianceSummary: D6ComplianceSummary;
};

const CJK_RE = /[\u3400-\u9fff]/;
const BRAND_LEAK_RE = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i;
const HYPE_RE = /\b(?:best in the world|number one manufacturer|beats all competitors|100% guaranteed|revolutionary|game-changing|unmatched quality|world['’]?s best)\b|#1 led manufacturer/i;
const LEGACY_IDENTITY_RE = /\b(?:UPSTREAM_COMPONENT|COMPETITOR_PEER_REF|REGULATORY_STANDARD_REF|INDUSTRY_MEDIA_REF)\b/g;
const LOCKED_IDENTITY_RE = /\b(?:FIRST_PARTY_MEASURED|SPEC_CATALOG_BOUND|UPSTREAM_SUPPLIER_REF|EXTERNAL_AUTHORITY_REF|BENCHMARK_ONLY)\b/g;

function stripUrls(text: string): string {
  return text.replace(/(\]\()\/[^)]*\)/g, '$1)').replace(/https?:\/\/[^\s<>)"']+/gi, ' ');
}

function detectStockSeries(text: string, linkedSeries: readonly string[] = []): ChipshowWarehouseStockSeries[] {
  const corpus = [text, ...linkedSeries].join(' ');
  return CHIPSHOW_WAREHOUSE_STOCK_SERIES.filter(series => {
    const escaped = series.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i').test(corpus);
  });
}

function hasSmbSweetSpotMath(text: string): boolean {
  for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:[-–to]+\s*(\d+(?:\.\d+)?)\s*)?(?:sqm|sq\.?\s*m|m²|m2)\b/gi)) {
    const first = Number(m[1]);
    if (first > 0 && first <= 30) return true;
  }
  for (const m of text.matchAll(/\b(\d+(?:\.\d+)?)\s*(?:m\s*)?[x×]\s*(\d+(?:\.\d+)?)\s*m\b/gi)) {
    const area = Number(m[1]) * Number(m[2]);
    if (area > 0 && area <= 30) return true;
  }
  return /(?:<=|≤|under|below|up to)\s*30\s*(?:sqm|sq\.?\s*m|m²|m2)\b/i.test(text);
}

function hasCadLayoutHook(text: string): boolean {
  const hasCadTerm = /\b(?:cad|dwg|layout drawing|cabinet layout|steel[- ]load|structural load|submittal drawing|mounting drawing|power[- ]sheet|breaker sizing)\b/i.test(text);
  const hasActionable = /\b(?:request|send|share|confirm|size|layout|cabinet(?:\s+net)?\s+weight|steel\s+structure|project\s+dimensions|width\s*[x×]\s*height|pitch)\b/i.test(text);
  return hasCadTerm && hasActionable;
}

function hasLocalWarehouseSignal(text: string): boolean {
  return /\b(?:us\s+warehouse|eu\s+warehouse|netherlands\s+warehouse|us\/eu\s+(?:local\s+)?(?:warehouse|stock)|us\/nl|local\s+stock|spot[- ]stock|local\s+inventory|fast\s+dispatch)\b/i.test(text);
}

export function evaluateD6ComplianceSummary(input: CommercialConversionInput): D6ComplianceSummary {
  const prose = stripUrls([input.titleEn, input.bodyEn, input.metaDescriptionEn ?? ''].join('\n'));
  const cjkLeak = CJK_RE.test(prose);
  const brandLeak = BRAND_LEAK_RE.test(prose);
  const hypeLeak = HYPE_RE.test(prose);
  const rawIdentities = [
    ...(input.evidenceIdentities ?? []),
    ...(prose.match(LOCKED_IDENTITY_RE) ?? []),
  ];
  const detectedIdentities: EvidenceIdentity[] = [];
  const legacyIdentitiesFound = new Set<string>(prose.match(LEGACY_IDENTITY_RE) ?? []);
  for (const id of rawIdentities) {
    const parsed = evidenceIdentitySchema.safeParse(id);
    if (parsed.success) {
      if (!detectedIdentities.includes(parsed.data)) detectedIdentities.push(parsed.data);
    } else {
      legacyIdentitiesFound.add(id);
    }
  }
  const bomGuardRequired = detectedIdentities.includes('UPSTREAM_SUPPLIER_REF');
  const bomClaimRisk = bomGuardRequired && /\b(?:standard\s+bom|default\s+equipped\s+across\s+all\s+chipshow|built\s+into\s+every\s+chipshow)\b/i.test(prose);
  return {
    schemaSpec: 'SCHEMA-SPEC-v1.0',
    valid5Tier: legacyIdentitiesFound.size === 0 && !bomClaimRisk,
    detectedIdentities,
    legacyIdentitiesFound: [...legacyIdentitiesFound],
    bomGuardRequired,
    bomClaimRisk,
    cjkLeak,
    brandLeak,
    hypeLeak,
  };
}

export function evaluateCommercialConversionReadiness(input: CommercialConversionInput): CommercialConversionReadiness {
  const combined = [input.titleEn, input.bodyEn, input.metaDescriptionEn ?? ''].join('\n');
  const detectedStockSeries = detectStockSeries(combined, input.linkedSeries);
  const d6ComplianceSummary = evaluateD6ComplianceSummary(input);

  const smbPassed = hasSmbSweetSpotMath(combined);
  const cadPassed = hasCadLayoutHook(combined);
  const stockApplicable = detectedStockSeries.length > 0;
  const stockPassed = stockApplicable && hasLocalWarehouseSignal(combined);
  const hasSourceOrIdentity =
    d6ComplianceSummary.detectedIdentities.length > 0
    || Boolean(input.sourceUrl && URL.parse(input.sourceUrl))
    || /\b(?:en\s*12966|ul\s*48|eia\b|eurostat|oaaa|datasheet|spec\s+catalog|catalog\s+bound)\b/i.test(combined);
  const hygienePassed =
    !d6ComplianceSummary.cjkLeak
    && !d6ComplianceSummary.brandLeak
    && !d6ComplianceSummary.hypeLeak
    && d6ComplianceSummary.valid5Tier
    && hasSourceOrIdentity;

  const checks: CommercialConversionCheck[] = [
    {
      id: 'smb_sweet_spot_math',
      labelZh: '5–30㎡ 中小工程参数例',
      crmProofZh: '1,367 赢单中 78.79% 为 <=30㎡（5–15㎡ 占 36.28%）',
      passed: smbPassed,
      applicable: true,
      detailZh: smbPassed
        ? '已包含 <=30㎡ 真实中小项目尺寸/面积核算示例。'
        : '建议补充 6×3m（18㎡）、8×3m（24㎡）或 4×2.5m（10㎡）等 <=30㎡ 选型算例。',
    },
    {
      id: 'cad_layout_hook',
      labelZh: 'CAD 排布与荷载转化钩子',
      crmProofZh: '已填工程支持赢单中 80.19% 为画图/选型支持',
      passed: cadPassed,
      applicable: true,
      detailZh: cadPassed
        ? '已提供 CAD/箱体排布图、钢构荷载或配电清单索取钩子。'
        : '建议增加英文 CAD 排布与箱体净重/钢构荷载核对引导块。',
    },
    {
      id: 'local_warehouse_spot_stock',
      labelZh: '美仓/荷仓现货交付信号',
      crmProofZh: '4,338 业务订单中 37.81% 调拨美/荷本地仓现货',
      passed: stockPassed,
      applicable: stockApplicable,
      detailZh: stockPassed
        ? `已为现货系列（${detectedStockSeries.join(' / ')}）标注美/荷本地仓交付信号。`
        : stockApplicable
          ? `已识别现货系列（${detectedStockSeries.join(' / ')}），建议补充 US/EU 本地仓现货核查提示。`
          : '仅适用于美/荷仓现货系列（C-Slim / C-Smart / C-Lite Plus / C-Max / C-Easy）；未匹配系列切勿虚标现货。',
    },
    {
      id: 'evidence_and_zero_hype',
      labelZh: '5 级证据身份与零夸大合规',
      crmProofZh: '遵循 SCHEMA-SPEC-v1.0 五级证据与零污染红线',
      passed: hygienePassed,
      applicable: true,
      detailZh: hygienePassed
        ? '0 汉字、0 跨品牌泄露、0 夸大断言且符合 5 级证据枚举。'
        : '存在汉字/品牌/夸大用词、旧枚举残留或缺少权威来源归属，请先修正。',
    },
  ];

  const passedCount = checks.filter(c => c.passed).length;
  return {
    passedCount,
    totalChecks: 4,
    scorePct: passedCount * 25,
    detectedStockSeries,
    checks,
    d6ComplianceSummary,
  };
}

function sanitizePublicEnglish(value: string): string {
  return value
    .replace(/[\u3000-\u303f\u3400-\u9fff\uff00-\uffef]+/g, ' ')
    .replace(/\b(?:aihot|unishine|unishineled|hemao)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export type LlmsTxtEntryInput = {
  titleEn: string;
  url?: string | null;
  summaryEn: string;
  linkedSeries?: readonly string[];
  geoTopicId?: string | null;
};

/** Pure deterministic 1-line llms.txt generator (strictly 0 CJK, 0 AIHOT/Unishine/Hemao). */
export function buildLlmsTxtEntry(input: LlmsTxtEntryInput): string {
  const title = sanitizePublicEnglish(input.titleEn) || 'Chipshow Commercial LED Engineering Guide';
  const summary = sanitizePublicEnglish(input.summaryEn).slice(0, 220)
    || 'Engineering sizing, compliance, and submittal checklist for commercial LED displays.';
  const targetUrl = input.url && isOwnedChipshowUrl(input.url)
    ? input.url.trim()
    : 'https://www.chipshow.com/guides/pending-slug/';
  const series = (input.linkedSeries ?? []).map(sanitizePublicEnglish).filter(Boolean);
  const metaParts = [
    ...(series.length ? [`Series: ${series.join(', ')}`] : []),
    ...(input.geoTopicId && d5GeoTopicIdSchema.safeParse(input.geoTopicId).success ? [`Topic: ${input.geoTopicId}`] : []),
  ];
  const suffix = metaParts.length ? ` (${metaParts.join('; ')})` : '';
  return `- [${title}](${targetUrl}): ${summary}${suffix}`;
}

export type CadConversionCalloutInput = {
  titleEn?: string;
  linkedSeries?: readonly string[];
  exampleSizeSqm?: string;
  whatsappShortcode?: string | null;
  includeWarehouseNote?: boolean;
};

/** Pure deterministic English CAD & Steel-Load Conversion Callout (strictly 0 CJK, 0 AIHOT/Unishine/Hemao). */
export function buildCadConversionCalloutEn(input: CadConversionCalloutInput = {}): string {
  const matchedStock = detectStockSeries(input.titleEn ?? '', input.linkedSeries);
  const exampleSize = sanitizePublicEnglish(input.exampleSizeSqm ?? '') || '6 m x 3 m (18 sqm) or 4 m x 2.5 m (10 sqm)';
  const shortcode = sanitizePublicEnglish(input.whatsappShortcode ?? '');
  const lines = [
    '## Request a Project CAD Layout & Submittal Pack',
    `Planning a commercial LED screen around ${exampleSize} (or any custom width x height up to 30 sqm and beyond)? Share your target viewing distance, mounting method, and local voltage so our engineering team can prepare:`,
    '- Cabinet layout CAD drawing (DWG/PDF) with exact pixel matrix and service clearance',
    '- Cabinet net weight vs. required steel-structure load separation for structural review',
    '- Circuit breaker sizing and catalog power-draw summary (average vs. max W/sqm)',
  ];
  if (matchedStock.length && input.includeWarehouseNote !== false) {
    lines.push(`- US/EU (Netherlands) local warehouse spot-stock check for matching series (${matchedStock.join(', ')}) subject to live inventory confirmation`);
  }
  if (shortcode) {
    lines.push(`- Fast engineering desk reference code: ${shortcode}`);
  }
  return lines.join('\n');
}

export function summarizeGeoOutcomes(
  outcomes: readonly PublishedGeoOutcomeView[],
): GeoOutcomesSummary {
  const citationDistribution: Record<AiCitationStatus, number> = { cited: 0, mentioned: 0, absent: 0, unmeasured: 0 };
  let totalCitationChecks = 0;
  let versionDriftCount = 0;
  let measuredInquiryPages = 0;
  let unmeasuredInquiryPages = 0;
  let inquirySum = 0;

  for (const item of outcomes) {
    if (item.needsRepublishSync) versionDriftCount++;
    totalCitationChecks += item.citations.length;
    for (const platform of AI_CITATION_PLATFORMS) {
      citationDistribution[item.platformStatus[platform]]++;
    }
    if (item.qualifiedInquiriesCount === null) {
      unmeasuredInquiryPages++;
    } else {
      measuredInquiryPages++;
      inquirySum += item.qualifiedInquiriesCount;
    }
  }

  return {
    registeredCount: outcomes.length,
    versionDriftCount,
    citationDistribution,
    totalCitationChecks,
    measuredInquiryPages,
    unmeasuredInquiryPages,
    qualifiedInquiriesTotal: measuredInquiryPages > 0 ? inquirySum : null,
  };
}

function checkedAtEpochMs(value: string): number {
  return Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value);
}

export function latestPlatformCitationStatus(
  citations: readonly AiCitationSnapshot[],
): Record<AiCitationPlatform, AiCitationStatus> {
  const result: Record<AiCitationPlatform, AiCitationStatus> = {
    chatgpt: 'unmeasured',
    perplexity: 'unmeasured',
    google_aio: 'unmeasured',
    gemini: 'unmeasured',
  };
  const latestMs: Partial<Record<AiCitationPlatform, number>> = {};
  for (const snap of citations) {
    const ms = checkedAtEpochMs(snap.checkedAt);
    if (latestMs[snap.platform] === undefined || ms >= latestMs[snap.platform]!) {
      latestMs[snap.platform] = ms;
      result[snap.platform] = snap.status;
    }
  }
  return result;
}

export { EVIDENCE_IDENTITIES, D6_SERIES_BOM_GUARD };
