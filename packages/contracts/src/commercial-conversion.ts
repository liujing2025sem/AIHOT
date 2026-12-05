import { type EvidenceIdentity, type VerificationStatus, d5GeoTopicIdSchema, evidenceIdentitySchema } from './d6-bridge.ts';
import { type ProjectBidMaterialCheck } from './project-bid-contract.ts';
import { z } from 'zod';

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
  sourceRef: 'crm_win_baseline_20261124.json' as const,
  queryBasisZh: '脱敏 CRM 历史结构快照（三项分母独立统计，禁止混用同一分母；仅用于内容优先级参考，增量转化效果须以发布后询盘回流实测为准）' as const,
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
  denominators: [
    {
      id: 'smb_sweet_spot' as const,
      labelZh: '<=30㎡ 中小工程',
      numerator: 1077,
      denominator: 1367,
      denominatorLabelZh: '笔真实赢单',
      sharePct: 78.79,
      summaryZh: '1,077 / 1,367 笔真实赢单 (78.79%)',
      usageZh: '优先展示 5–30㎡ 中小项目尺寸与配置算例',
    },
    {
      id: 'cad_layout_support' as const,
      labelZh: 'CAD 排布与选型支持',
      numerator: 85,
      denominator: 106,
      denominatorLabelZh: '笔已填技术支持赢单',
      sharePct: 80.19,
      summaryZh: '85 / 106 笔已填技术支持赢单 (80.19%)',
      usageZh: '提供工程接口清单与图纸协同入口',
    },
    {
      id: 'local_warehouse_stock' as const,
      labelZh: '美/荷本地现货仓调拨',
      numerator: 1640,
      denominator: 4338,
      denominatorLabelZh: '笔业务订单',
      sharePct: 37.81,
      summaryZh: '1,640 / 4,338 笔业务订单 (37.81%)',
      usageZh: '仅在适用现货系列与区域标注库存核查提示',
    },
  ],
} as const;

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

export type CommercialConversionCheckId =
  | 'smb_sweet_spot_math'
  | 'cad_layout_hook'
  | 'local_warehouse_spot_stock'
  | 'evidence_and_zero_hype';

export type CommercialConversionCheckKind = 'content_hint' | 'structured_evidence';

export type MaterialReuseMode =
  | 'link_and_summary'
  | 'verbatim_permitted'
  | 'benchmark_internal_only'
  | 'restricted_verify_license';

export type StructuredEvidenceRef = {
  id: string;
  identity: EvidenceIdentity;
  sourceUrl?: string | null;
  publisher?: string | null;
  artifactType?: string | null;
  verificationStatus?: VerificationStatus;
  reuseMode?: MaterialReuseMode;
  attributionRequired?: boolean;
  attributionText?: string | null;
  claim?: string;
  quote?: string;
  modelScope?: string | null;
  standardEdition?: string | null;
  verifiedAt?: string | null;
};

export type CommercialConversionCheck = {
  id: CommercialConversionCheckId;
  kind: CommercialConversionCheckKind;
  labelZh: string;
  crmProofZh: string;
  passed: boolean;
  applicable: boolean;
  detailZh: string;
};

export type D6EvidenceStatus = 'verified_refs' | 'benchmark_only' | 'unassessed' | 'invalid';

export type D6ComplianceSummary = {
  schemaSpec: 'SCHEMA-SPEC-v1.0';
  valid5Tier: boolean;
  enumFormatValid: boolean;
  hasStructuredEvidence: boolean;
  evidenceStatus: D6EvidenceStatus;
  validHttpSourceUrl: boolean | null;
  structuredRefCount: number;
  benchmarkOnlyRefCount: number;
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
  structuredEvidenceRefs?: readonly StructuredEvidenceRef[];
  sourceUrl?: string;
  evaluatedByServer?: boolean;
};
export type CommercialConversionReadiness = {
  passedCount: number;
  applicableCount: number;
  missingCount: number;
  notApplicableCount: number;
  totalChecks: 4;
  scorePct: number;
  evaluatedByServer: boolean;
  detectedStockSeries: ChipshowWarehouseStockSeries[];
  checks: CommercialConversionCheck[];
  d6ComplianceSummary: D6ComplianceSummary;
  projectMaterialCheck?: ProjectBidMaterialCheck;
  preBidChecklistEn?: string;
  rfiClarificationBlockEn?: string;
};

export const CJK_RE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
const BRAND_LEAK_RE = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i;
const HYPE_RE = /\b(?:best in the world|number one manufacturer|beats all competitors|100% guaranteed|revolutionary|game-changing|unmatched quality|world['’]?s best)\b|#1 led manufacturer/i;
const LEGACY_IDENTITY_RE = /\b(?:UPSTREAM_COMPONENT|COMPETITOR_PEER_REF|REGULATORY_STANDARD_REF|INDUSTRY_MEDIA_REF)\b/g;

const PRE_NEGATION_RE = /\b(?:not|no|no\s+longer|none|neither|nor|cannot|can['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|is\s+not|isn['’]t|are\s+not|aren['’]t|without|never|excluded|excluding|unassessed|unavailable|out\s+of\s+stock|unable\s+to|lack(?:s|ing)?)\b/i;
const POST_NEGATION_RE = /\b(?:is\s+not|are\s+not|isn['’]t|aren['’]t|has\s+not|have\s+not|was\s+not|were\s+not|no\s+longer|cannot|can['’]t|never|excluded|unassessed|unavailable|out\s+of\s+stock|not\s+(?:available|applicable|supported|in\s+(?:local\s+)?stock|offered|included|supplied|provided|assessed|verified|confirmed))\b/i;

export function isSafeHttpUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  const parsed = URL.parse(value.trim());
  return Boolean(parsed && /^https?:$/i.test(parsed.protocol) && !parsed.username && !parsed.password);
}

function stripUrls(text: string): string {
  return text
    .replace(/(\]\()\/[^)]*\)/g, '$1)')
    .replace(/\b[a-z][a-z0-9+.-]*:\/\/[^\s<>)"']+/gi, ' ');
}

function splitIntoClauses(text: string): string[] {
  return text
    .split(/(?:\r?\n|[!?;\u3002]+|(?<!\b(?:sq|ft|in|no|vs|approx|e\.g|i\.e|u\.s))(?<!\d)\.(?=\s|$))+/i)
    .map(part => part.trim())
    .filter(Boolean);
}

function isMatchNegated(clause: string, index: number, length: number): boolean {
  const rawPre = clause.slice(Math.max(0, index - 60), index);
  const lastComma = rawPre.lastIndexOf(',');
  const pre = lastComma >= 0 ? rawPre.slice(lastComma + 1) : rawPre;
  const rawPost = clause.slice(index + length, Math.min(clause.length, index + length + 50));
  const nextComma = rawPost.indexOf(',');
  const post = nextComma >= 0 ? rawPost.slice(0, nextComma) : rawPost;
  return PRE_NEGATION_RE.test(pre) || POST_NEGATION_RE.test(post);
}

function hasPositivePatternInClause(clause: string, pattern: RegExp, predicate?: (m: RegExpExecArray) => boolean): boolean {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  let m: RegExpExecArray | null;
  while ((m = re.exec(clause)) !== null) {
    if (predicate && !predicate(m)) continue;
    if (!isMatchNegated(clause, m.index, m[0].length)) return true;
  }
  return false;
}

function hasPositivePattern(clauses: readonly string[], pattern: RegExp, predicate?: (m: RegExpExecArray) => boolean): boolean {
  return clauses.some(clause => hasPositivePatternInClause(clause, pattern, predicate));
}

function seriesPattern(series: ChipshowWarehouseStockSeries): RegExp {
  const escaped = series.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  // C-MAX-A is a separate indoor catalog series with no warehouse stock evidence.
  const suffix = series === 'C-Max' ? '(?!-A\\b)' : '';
  return new RegExp(`(?<![a-z0-9])${escaped}${suffix}(?![a-z0-9])`, 'gi');
}

export function detectStockSeries(text: string, linkedSeries: readonly string[] = []): ChipshowWarehouseStockSeries[] {
  const cleanText = stripUrls(text);
  const clauses = splitIntoClauses(cleanText);
  const linkedCorpus = linkedSeries.join(' ');
  return CHIPSHOW_WAREHOUSE_STOCK_SERIES.filter(series => {
    const pattern = seriesPattern(series);
    if (linkedCorpus && new RegExp(pattern.source, 'i').test(linkedCorpus)) return true;
    return hasPositivePattern(clauses, pattern);
  });
}

function hasSmbSweetSpotMath(text: string): boolean {
  const clauses = splitIntoClauses(stripUrls(text));
  if (hasPositivePattern(
    clauses,
    /\b(\d+(?:\.\d+)?)\s*(?:(?:-|–|\bto\b)\s*(\d+(?:\.\d+)?)\s*)?(?:sqm|sq\.?\s*m|m²|m2)\b/gi,
    m => {
      const first = Number(m[1]);
      if (!(first > 0)) return false;
      if (m[2] !== undefined) {
        const second = Number(m[2]);
        return second > 0 && first <= second && second <= 30;
      }
      return first <= 30;
    },
  )) return true;
  if (hasPositivePattern(
    clauses,
    /\b(\d+(?:\.\d+)?)\s*(?:m\s*)?[x×]\s*(\d+(?:\.\d+)?)\s*m\b/gi,
    m => {
      const area = Number(m[1]) * Number(m[2]);
      return area > 0 && area <= 30;
    },
  )) return true;
  return hasPositivePattern(clauses, /(?:<=|≤|under|below|up to)\s*30\s*(?:sqm|sq\.?\s*m|m²|m2)\b/gi);
}

function hasCadLayoutHook(text: string): boolean {
  const clauses = splitIntoClauses(stripUrls(text));
  const cadTermRe = /\b(?:cad|dwg|layout drawing|cabinet layout|steel[- ]load|structural load|submittal drawing|mounting drawing|power[- ]sheet|breaker sizing|branch-circuit planning)\b/gi;
  const actionableRe = /\b(?:request|send|share|confirm|size|layout|cabinet(?:\s+net)?\s+weight|steel\s+structure|project\s+dimensions|width\s*[x×]\s*height|pitch)\b/gi;
  return clauses.some(clause =>
    hasPositivePatternInClause(clause, cadTermRe) && hasPositivePatternInClause(clause, actionableRe),
  );
}

function hasLocalWarehouseSignal(text: string, matchedSeries: readonly ChipshowWarehouseStockSeries[]): boolean {
  const warehouse = /\b(?:us(?:\/eu)?(?:\s+local)?\s+warehouse|eu\s+warehouse|netherlands\s+warehouse|local\s+(?:warehouse|stock|inventory)|us\/(?:eu|nl)\s+(?:stock|inventory))\b/i;
  const supply = /\b(?:in\s+stock|stock(?:ed)?|spot[- ]stock|available|inventory|fast\s+dispatch)\b/i;
  const otherSeries = /\b(?:other|another|different)\s+series\b/i;
  const seriesIn = (part: string) => matchedSeries.some(series => seriesPattern(series).test(part));
  return splitIntoClauses(stripUrls(text)).some(sentence => {
    // A fact requires its own named series, warehouse and affirmative supply statement.
    // Keep qualifications of the same stock with it; another warehouse is a separate fact.
    // Commas can introduce a location within a claim. Split independent
    // coordinated statements, keeping lists of series and locations together.
    const parts: string[] = [];
    const predicate = (part: string) => supply.test(part) || /\b(?:is|are|was|were|has|have|can|will|vary|varies|differ|differs|only)\b/i.test(part);
    for (const segment of sentence.split(/,\s*(?:(?:and|but|whereas|while)\s+)?|\s+(?:and|but|whereas|while)\s+/i)) {
      const last = parts.at(-1);
      if (!last || (predicate(last) && (predicate(segment) || /^not\s+(?:the\s+)?(?:US|EU|Netherlands)\s+warehouse/i.test(segment)))) parts.push(segment);
      else parts[parts.length - 1] += ' ' + segment;
    }
    return parts.some((part, index) => {
      if (!seriesIn(part) || !warehouse.test(part) || !supply.test(part)) return false;
      if (PRE_NEGATION_RE.test(part) || POST_NEGATION_RE.test(part) || otherSeries.test(part) || /\bmade to order\b/i.test(part)) return false;
      for (const next of parts.slice(index + 1)) {
        if (warehouse.test(next) || seriesIn(next)) break;
        // An elliptical restriction or a reference to "that stock" still describes this fact.
        if (/^(?:(?:which|no longer|it|they|only|except|for|with|without)\b|(?:that|this|the)\s+(?:stock|inventory|supply)\b)/i.test(next.trim())
            && (otherSeries.test(next) || PRE_NEGATION_RE.test(next))) return false;
      }
      return true;
    });
  });
}

const VERIFIED_REF_STATUSES = new Set<VerificationStatus>(['verified_primary', 'verified_secondary']);

export function evaluateD6ComplianceSummary(input: CommercialConversionInput): D6ComplianceSummary {
  const prose = stripUrls([input.titleEn, input.bodyEn, input.metaDescriptionEn ?? ''].join('\n'));
  const cjkLeak = CJK_RE.test(prose);
  const brandLeak = BRAND_LEAK_RE.test(prose);
  const hypeLeak = HYPE_RE.test(prose);
  const validHttpSourceUrl = input.sourceUrl === undefined || input.sourceUrl === ''
    ? null
    : isSafeHttpUrl(input.sourceUrl);

  const detectedIdentities: EvidenceIdentity[] = [];
  const legacyIdentitiesFound = new Set<string>(prose.match(LEGACY_IDENTITY_RE) ?? []);

  let structuredRefCount = 0;
  let benchmarkOnlyRefCount = 0;

  // Bare enum strings check schema validity & BOM guards only; they never count as verified structured evidence.
  for (const id of input.evidenceIdentities ?? []) {
    const parsed = evidenceIdentitySchema.safeParse(id);
    if (parsed.success) {
      if (!detectedIdentities.includes(parsed.data)) detectedIdentities.push(parsed.data);
      if (parsed.data === 'BENCHMARK_ONLY') benchmarkOnlyRefCount++;
    } else {
      legacyIdentitiesFound.add(id);
    }
  }

  for (const ref of input.structuredEvidenceRefs ?? []) {
    if (ref.sourceUrl && !isSafeHttpUrl(ref.sourceUrl)) continue;
    const parsed = evidenceIdentitySchema.safeParse(ref.identity);
    if (!parsed.success) {
      legacyIdentitiesFound.add(String(ref.identity));
      continue;
    }
    if (!detectedIdentities.includes(parsed.data)) detectedIdentities.push(parsed.data);
    if (parsed.data === 'BENCHMARK_ONLY' || ref.reuseMode === 'benchmark_internal_only') {
      benchmarkOnlyRefCount++;
      continue;
    }
    const statusVerified = ref.verificationStatus !== undefined && VERIFIED_REF_STATUSES.has(ref.verificationStatus);
    const hasCitationPayload = Boolean(ref.claim?.trim() && ref.quote?.trim()) && Boolean(ref.sourceUrl && isSafeHttpUrl(ref.sourceUrl));
    if (statusVerified && hasCitationPayload) {
      structuredRefCount++;
    }
  }

  const bomGuardRequired = detectedIdentities.includes('UPSTREAM_SUPPLIER_REF');
  const bomClaimRisk = bomGuardRequired && /\b(?:standard\s+bom|default\s+equipped\s+across\s+all\s+chipshow|built\s+into\s+every\s+chipshow)\b/i.test(prose);
  const enumFormatValid = legacyIdentitiesFound.size === 0 && !bomClaimRisk;
  const hasStructuredEvidence = structuredRefCount > 0 && validHttpSourceUrl !== false;
  const evidenceStatus: D6EvidenceStatus = !enumFormatValid
    ? 'invalid'
    : hasStructuredEvidence
      ? 'verified_refs'
      : benchmarkOnlyRefCount > 0
        ? 'benchmark_only'
        : 'unassessed';

  return {
    schemaSpec: 'SCHEMA-SPEC-v1.0',
    valid5Tier: enumFormatValid && hasStructuredEvidence,
    enumFormatValid,
    hasStructuredEvidence,
    evidenceStatus,
    validHttpSourceUrl,
    structuredRefCount,
    benchmarkOnlyRefCount,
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
  const stockPassed = stockApplicable && hasLocalWarehouseSignal(combined, detectedStockSeries);
  const hygienePassed =
    !d6ComplianceSummary.cjkLeak
    && !d6ComplianceSummary.brandLeak
    && !d6ComplianceSummary.hypeLeak
    && d6ComplianceSummary.enumFormatValid
    && d6ComplianceSummary.hasStructuredEvidence;

  const [smbDenom, cadDenom, stockDenom] = CHIPSHOW_CRM_WIN_BASELINE.denominators;

  const checks: CommercialConversionCheck[] = [
    {
      id: 'smb_sweet_spot_math',
      kind: 'content_hint',
      labelZh: '5–30㎡ 中小工程参数例（内容线索）',
      crmProofZh: `${smbDenom.labelZh}：${smbDenom.summaryZh}`,
      passed: smbPassed,
      applicable: true,
      detailZh: smbPassed
        ? '内容线索命中：已包含正向 <=30㎡ 中小项目尺寸/面积核算示例（仅作内容提示，非工程认证）。'
        : '内容线索缺失：未检测到正向 <=30㎡ 选型算例（或处于否定语境），建议补充 6×3m（18㎡）或 4×2.5m（10㎡）正向算例。',
    },
    {
      id: 'cad_layout_hook',
      kind: 'content_hint',
      labelZh: 'CAD 排布与荷载转化钩子（内容线索）',
      crmProofZh: `${cadDenom.labelZh}：${cadDenom.summaryZh}`,
      passed: cadPassed,
      applicable: true,
      detailZh: cadPassed
        ? '内容线索命中：已提供正向 CAD/箱体排布图或钢构荷载分离协同引导。'
        : '内容线索缺失：未检测到正向 CAD 排布或箱体净重/钢构荷载引导（或已被否定），建议补充英文 CAD 转化块。',
    },
    {
      id: 'local_warehouse_spot_stock',
      kind: 'content_hint',
      labelZh: '美仓/荷仓现货交付信号（内容线索）',
      crmProofZh: `${stockDenom.labelZh}：${stockDenom.summaryZh}`,
      passed: stockPassed,
      applicable: stockApplicable,
      detailZh: stockPassed
        ? `内容线索命中：已为现货系列（${detectedStockSeries.join(' / ')}）标注正向美/荷本地仓核查提示。`
        : stockApplicable
          ? `已识别现货系列（${detectedStockSeries.join(' / ')}），但未见正向 US/EU 本地仓现货核查信号（或明确声明无现货）。`
          : '本项目/稿件未涉及美/荷仓常规现货系列（C-Slim / C-Smart / C-Lite Plus / C-Max / C-Easy），不适用项不计入扣分。',
    },
    {
      id: 'evidence_and_zero_hype',
      kind: 'structured_evidence',
      labelZh: '服务端结构化出处与零污染校验',
      crmProofZh: '遵循 SCHEMA-SPEC-v1.0 五级证据与零污染红线（仅采信服务端结构化出处，不以正文关键词或非 HTTP URL 充数）',
      passed: hygienePassed,
      applicable: true,
      detailZh: hygienePassed
        ? `服务端结构化证据通过：0 汉字、0 跨品牌泄露、0 夸大断言，已绑定 ${d6ComplianceSummary.structuredRefCount} 项有效 5 级出处。`
        : d6ComplianceSummary.validHttpSourceUrl === false
          ? '来源链接不是合法 HTTP(S) 地址（如 ftp:// 或含凭据），服务端已拒绝采信。'
          : d6ComplianceSummary.evidenceStatus === 'benchmark_only'
            ? '仅绑定了 BENCHMARK_ONLY 竞品对标参考，不能作为 Chipshow 自身能力实证，请补充我方/权威结构化出处。'
            : !d6ComplianceSummary.hasStructuredEvidence
              ? '未绑定服务端结构化出处（正文提及标准名词或裸 URL 不算验证通过），状态为未评估。'
              : '存在汉字/品牌/夸大用词、旧枚举残留或 BOM 越权风险，请先修正。',
    },
  ];

  const applicableChecks = checks.filter(c => c.applicable);
  const passedCount = applicableChecks.filter(c => c.passed).length;
  const applicableCount = applicableChecks.length;
  const notApplicableCount = checks.length - applicableCount;
  const missingCount = applicableCount - passedCount;

  return {
    passedCount,
    applicableCount,
    missingCount,
    notApplicableCount,
    totalChecks: 4,
    scorePct: applicableCount > 0 ? Math.round((passedCount / applicableCount) * 100) : 0,
    evaluatedByServer: Boolean(input.evaluatedByServer),
    detectedStockSeries,
    checks,
    d6ComplianceSummary,
  };
}
export type LlmsTxtEntryInput = {
  titleEn: string;
  url?: string | null;
  summaryEn: string;
  linkedSeries?: readonly string[];
  geoTopicId?: string | null;
};

/** Pure deterministic 1-line llms.txt generator (strictly 0 CJK/Kana, 0 AIHOT/Unishine/Hemao, 0 PII, 0 BENCHMARK_ONLY). */
export function buildLlmsTxtEntry(input: LlmsTxtEntryInput): string {
  const title = sanitizePublicEnglish(input.titleEn) || 'Chipshow Commercial LED Engineering Guide';
  const summary = sanitizePublicEnglish(input.summaryEn, 220)
    || 'Engineering sizing, compliance, and submittal checklist for commercial LED displays.';
  const targetUrl = input.url && isOwnedChipshowUrl(input.url) && isSafePublicEnglishUrl(input.url)
    ? input.url.trim()
    : 'https://www.chipshow.com/guides/pending-slug/';
  const series = (input.linkedSeries ?? []).map(series => sanitizePublicEnglish(series)).filter(Boolean);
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

/** Pure deterministic English CAD & Steel-Load Conversion Callout (strictly 0 CJK/Kana, 0 AIHOT/Unishine/Hemao, 0 PII, 0 BENCHMARK_ONLY). */
export function buildCadConversionCalloutEn(input: CadConversionCalloutInput = {}): string {
  const matchedStock = detectStockSeries(input.titleEn ?? '', input.linkedSeries);
  const exampleSize = sanitizePublicEnglish(input.exampleSizeSqm ?? '') || '6 m x 3 m (18 sqm) or 4 m x 2.5 m (10 sqm)';
  const shortcode = sanitizePublicEnglish(input.whatsappShortcode ?? '');
  const lines = [
    '## Request a Project CAD Layout & Submittal Pack',
    `Planning a commercial LED screen around ${exampleSize} (or any custom width x height up to 30 sqm and beyond)? Share your target viewing distance, mounting method, and local voltage so our engineering team can prepare:`,
    '- Cabinet layout CAD drawing (DWG/PDF) with exact pixel matrix and service clearance',
    '- Cabinet net weight vs. required steel-structure load separation for structural review (local PE/SE stamp by project structural engineer)',
    '- Catalog power-draw summary (typical vs. peak W/sqm) and branch-circuit planning inputs for your licensed electrical engineer',
  ];
  if (matchedStock.length && input.includeWarehouseNote !== false) {
    lines.push(`- US/EU (Netherlands) local warehouse spot-stock check for matching series (${matchedStock.join(', ')}) subject to live inventory confirmation`);
  }
  if (shortcode) {
    lines.push(`- Fast engineering desk reference code: ${shortcode}`);
  }
  return lines.join('\n');
}

const EMAIL_PII_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_PII_RE = /(?:(?<!\d)\+\d{7,15}(?!\d)|(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\d))/g;
const INTERNAL_TOKEN_RE = /(?:\b(?:aihot|unishine|unishineled|hemao)\b|benchmark_only)/gi;

function decodePublicField(value: string): string | null {
  // Inspect nested redirect targets without rewriting their public URL.
  for (let depth = 0; depth < 5; depth++) {
    const decoded = value.replace(/(?:%[\da-f]{2})+/gi, encoded => {
      try { return decodeURIComponent(encoded); } catch { return encoded; }
    });
    if (decoded === value) return value;
    value = decoded;
  }
  return /%[\da-f]{2}/i.test(value) ? null : value;
}

/** Public English URL safety check: valid HTTP(S), no credentials, no CJK/Kana, no PII, no internal codenames/BENCHMARK_ONLY (raw or percent-encoded). */
export function isSafePublicEnglishUrl(value: string | null | undefined): boolean {
  if (!isSafeHttpUrl(value)) return false;
  const raw = value!.trim();
  const decoded = decodePublicField(raw);
  if (decoded === null) return false;
  for (const sample of [raw, decoded]) {
    if (CJK_RE.test(sample)) return false;
    if (EMAIL_PII_RE.test(sample)) { EMAIL_PII_RE.lastIndex = 0; return false; }
    EMAIL_PII_RE.lastIndex = 0;
    if (PHONE_PII_RE.test(sample)) { PHONE_PII_RE.lastIndex = 0; return false; }
    PHONE_PII_RE.lastIndex = 0;
    if (INTERNAL_TOKEN_RE.test(sample)) { INTERNAL_TOKEN_RE.lastIndex = 0; return false; }
    INTERNAL_TOKEN_RE.lastIndex = 0;
  }
  return true;
}

function scrubPublicText(value: string): string {
  const decoded = decodePublicField(value);
  if (decoded === null) return '';
  const cleaned = decoded
    .replace(EMAIL_PII_RE, '')
    .replace(PHONE_PII_RE, '')
    .replace(/[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+/g, ' ')
    .replace(INTERNAL_TOKEN_RE, '');
  return cleaned === decoded ? value : cleaned;
}

/** Only prose may mix a URL with punctuation. Structured reference URLs are
 * validated separately and inserted verbatim by their builder. */
export function sanitizePublicEnglish(value: string, limit = Infinity): string {
  const parts: string[] = [];
  let offset = 0;
  let length = 0;
  const prose = (raw: string) => {
    const clean = scrubPublicText(raw).replace(/\(\s*(?:contact|tel|phone|email)?[\s/:,-]*\)/gi, '').slice(0, Math.max(0, limit - length));
    length += clean.length;
    parts.push(clean);
  };
  for (const match of value.matchAll(/([([]?)(https?:\/\/[^\s<>"']+)/gi)) {
    prose(value.slice(offset, match.index));
    const opening = match[1];
    const closing = opening === '(' ? ')' : opening === '[' ? ']' : '';
    const wrapped = closing !== '' && match[2].endsWith(closing);
    const url = wrapped ? match[2].slice(0, -1) : match[2];
    if (length < limit && isSafePublicEnglishUrl(url)) {
      parts.push(match[0]);
      length += match[0].length;
    }
    offset = match.index + match[0].length;
  }
  prose(value.slice(offset));
  return parts.join('').replace(/\s+/g, ' ').trim();
}

