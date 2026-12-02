import { compareNoticeTime, compareNoticeHistory, noticeDeadlineLabel, noticeVersionsSchema, resolveCurrentNoticeClauses, type NoticeVersions, type NoticeClauses } from './tender-notice.ts';
export { compareTenderNoticeVersions, noticeDeadlineLabel } from './tender-notice.ts';
import { z } from 'zod';
import {
  D6_SERIES_BOM_GUARD,
  d5GeoTopicIdSchema,
  EVIDENCE_IDENTITIES,
  evidenceIdentitySchema,
  type EvidenceIdentity,
  type VerificationStatus,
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

export const PROJECT_BID_RULES_VERSION = 'bid-material-check/v1' as const;

export const PROJECT_JURISDICTIONS = ['US', 'CA', 'US_CA', 'EU', 'UK', 'EU_UK', 'GLOBAL', 'UNKNOWN'] as const;
export type ProjectJurisdiction = (typeof PROJECT_JURISDICTIONS)[number];

export const PROJECT_SCENARIOS = [
  'roadway_vms',
  'outdoor_dooh',
  'commercial_indoor',
  'stadium_rental',
  'unknown',
] as const;
export type ProjectScenario = (typeof PROJECT_SCENARIOS)[number];

export const PROJECT_MOUNTING_TYPES = [
  'fixed_installation',
  'standalone_apparatus',
  'retrofit_existing_structure',
  'unknown',
] as const;
export type ProjectMountingType = (typeof PROJECT_MOUNTING_TYPES)[number];

export type ProjectRequirementCategory =
  | 'en_12966_roadway_vms'
  | 'ul_safety_certification'
  | 'emc_compliance_scope'
  | 'ntcip_1203_protocol'
  | 'power_structural_interface'
  | 'service_access_clearance'
  | 'regional_warehouse_lead_time'
  | 'addenda_and_submittal_alignment'
  | 'witness_testing_and_handover';

export const projectCardSchema=z.object({
  id:z.string().trim().min(1).max(200),kind:z.enum(['reply','replacement']),title:z.string().max(300),
  evidenceIds:z.array(z.string().max(200)).max(40),
});
export type ProjectCard=z.infer<typeof projectCardSchema>;
export type ProjectContextInput = {
  tenderNoticeVersions?: NoticeVersions;
  knowledgeCards?: ProjectCard[];
  replyCardId?: string;
  replacementCardId?: string;
  projectRef?: string | null;
  lotRef?: string | null;
  jurisdiction?: ProjectJurisdiction | null;
  scenario?: ProjectScenario | null;
  mountingType?: ProjectMountingType | null;
  proposedSeries?: readonly string[];
  proposedModel?: string | null;
  displaySizeSqm?: number | null;
  dimensionsLabel?: string | null;
  requestedStandards?: readonly string[];
  supplyVoltageSpec?: string | null;
  serviceAccessSide?: 'front' | 'rear' | 'front_and_rear' | 'unknown' | null;
  tenderRevision?: string | null;
  submissionDeadline?: string | null;
  clarificationDeadline?: string | null;
  addendumUpdatedAt?: string | null;
  addendumAffectedCategories?: readonly ProjectRequirementCategory[];
  addendumSummary?: string | null;
  requiresLocalStock?: boolean | null;
  ntcipRequiredVersion?: string | null;
  ntcipRequiredFeatures?: readonly string[];
};

export type BoundProjectMaterial = {
  id: string;
  category: ProjectRequirementCategory;
  title: string;
  evidenceIdentity: EvidenceIdentity;
  verificationStatus?: VerificationStatus;
  sourceUrl?: string | null;
  publisher?: string | null;
  reuseMode?: MaterialReuseMode;
  attributionNote?: string | null;
  coveredModels?: readonly string[];
  standardCode?: string | null;
  standardEdition?: string | null;
  ulListingKind?: 'component_recognition_ru' | 'full_display_listing' | 'unverified' | null;
  ulJurisdictionScope?: 'US' | 'CA' | 'US_CA' | 'UNKNOWN' | null;
  emcScope?: 'apparatus_only' | 'fixed_installation_documented' | 'unverified' | null;
  ntcipSupportedFeatures?: readonly string[];
  hasControllerTestEvidence?: boolean;
  includesPeakAndTypicalPower?: boolean;
  voltageGridScope?: 'US_60HZ' | 'EU_50HZ' | 'DUAL' | 'UNKNOWN' | null;
  includesClearanceDimensions?: boolean;
  separatesCabinetWeightFromPeStamp?: boolean;
  verifiedAt?: string | null;
  conflictsWithTender?: boolean;
  conflictDetail?: string | null;
  performanceClasses?: readonly string[];
  articleId?: string | null;
  articleRevision?: number | null;
};

export const PROJECT_REQUIREMENT_CATEGORIES = [
  'en_12966_roadway_vms',
  'ul_safety_certification',
  'emc_compliance_scope',
  'ntcip_1203_protocol',
  'power_structural_interface',
  'service_access_clearance',
  'regional_warehouse_lead_time',
  'addenda_and_submittal_alignment',
  'witness_testing_and_handover',
] as const;

export const projectContextInputSchema = z.object({
  tenderNoticeVersions: noticeVersionsSchema.optional(),
  knowledgeCards:z.array(projectCardSchema).max(80).optional(),
  replyCardId: z.string().trim().min(1).max(200).optional(),
  replacementCardId: z.string().trim().min(1).max(200).optional(),
  projectRef: z.string().trim().max(260).nullable().optional(),
  lotRef: z.string().trim().max(200).nullable().optional(),
  jurisdiction: z.enum(PROJECT_JURISDICTIONS).nullable().optional(),
  scenario: z.enum(PROJECT_SCENARIOS).nullable().optional(),
  mountingType: z.enum(PROJECT_MOUNTING_TYPES).nullable().optional(),
  proposedSeries: z.array(z.string().trim().min(1).max(80)).max(12).optional(),
  proposedModel: z.string().trim().max(120).nullable().optional(),
  displaySizeSqm: z.number().positive().max(100_000).nullable().optional(),
  dimensionsLabel: z.string().trim().max(120).nullable().optional(),
  requestedStandards: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
  supplyVoltageSpec: z.string().trim().max(120).nullable().optional(),
  serviceAccessSide: z.enum(['front', 'rear', 'front_and_rear', 'unknown']).nullable().optional(),
  tenderRevision: z.string().trim().max(200).nullable().optional(),
  submissionDeadline: z.string().trim().max(200).nullable().optional(),
  clarificationDeadline: z.string().trim().max(200).nullable().optional(),
  addendumUpdatedAt: z.string().trim().max(64).nullable().optional(),
  addendumAffectedCategories: z.array(z.enum(PROJECT_REQUIREMENT_CATEGORIES)).max(9).optional(),
  addendumSummary: z.string().trim().max(400).nullable().optional(),
  requiresLocalStock: z.boolean().nullable().optional(),
  ntcipRequiredVersion: z.string().trim().max(80).nullable().optional(),
  ntcipRequiredFeatures: z.array(z.string().trim().min(1).max(160)).max(24).optional(),
}).strict();

export const boundProjectMaterialSchema = z.object({
  id: z.string().trim().min(1).max(120),
  category: z.enum(PROJECT_REQUIREMENT_CATEGORIES),
  title: z.string().trim().min(1).max(300),
  evidenceIdentity: evidenceIdentitySchema,
  verificationStatus: z.enum(['verified_primary', 'verified_secondary', 'archive_only', 'unverified']).optional(),
  sourceUrl: z.string().trim().max(2000).nullable().optional(),
  publisher: z.string().trim().max(240).nullable().optional(),
  reuseMode: z.enum(['verbatim_permitted', 'link_and_summary', 'restricted_verify_license', 'benchmark_internal_only']).optional(),
  attributionNote: z.string().trim().max(500).nullable().optional(),
  coveredModels: z.array(z.string().trim().min(1).max(120)).max(24).optional(),
  standardCode: z.string().trim().max(120).nullable().optional(),
  standardEdition: z.string().trim().max(120).nullable().optional(),
  performanceClasses: z.array(z.string().trim().min(1).max(40)).max(16).optional(),
  ulListingKind: z.enum(['component_recognition_ru', 'full_display_listing', 'unverified']).nullable().optional(),
  ulJurisdictionScope: z.enum(['US', 'CA', 'US_CA', 'UNKNOWN']).nullable().optional(),
  emcScope: z.enum(['apparatus_only', 'fixed_installation_documented', 'unverified']).nullable().optional(),
  ntcipSupportedFeatures: z.array(z.string().trim().min(1).max(160)).max(32).optional(),
  hasControllerTestEvidence: z.boolean().optional(),
  includesPeakAndTypicalPower: z.boolean().optional(),
  voltageGridScope: z.enum(['US_60HZ', 'EU_50HZ', 'DUAL', 'UNKNOWN']).nullable().optional(),
  includesClearanceDimensions: z.boolean().optional(),
  separatesCabinetWeightFromPeStamp: z.boolean().optional(),
  verifiedAt: z.string().trim().max(64).nullable().optional(),
  conflictsWithTender: z.boolean().optional(),
  conflictDetail: z.string().trim().max(400).nullable().optional(),
  articleId: z.string().trim().min(1).max(120).nullable().optional(),
  articleRevision: z.number().int().positive().nullable().optional(),
}).strict();

export type ProjectBidCheckInput = {
  context?: ProjectContextInput | null;
  materials?: readonly BoundProjectMaterial[];
  rulesVersion?: string;
};

export type BidEvaluationTier =
  | 'no_project_context'
  | 'requirements_without_materials'
  | 'requirements_with_materials';

export type RequirementApplicability = 'applicable' | 'not_applicable' | 'unknown';
export type RequirementEvidenceStatus = 'covered' | 'missing' | 'conflicting' | 'needs_review';
export type RequirementActionBucket = 'resolve_before_submittal' | 'owner_confirm' | 'ready' | 'not_applicable';

export type ProjectRequirementEvaluation = {
  id: ProjectRequirementCategory;
  labelZh: string;
  labelEn: string;
  applicability: RequirementApplicability;
  applicabilityReasonZh: string;
  applicabilityReasonEn: string;
  evidence: RequirementEvidenceStatus | null;
  actionBucket: RequirementActionBucket;
  detailZh: string;
  detailEn: string;
  addendumFlagged: boolean;
  matchedMaterialIds: string[];
  missingDoc: string;
  missingDocEn: string;
  blockedStep: string;
  blockedStepEn: string;
  askWhom: string;
  askWhomEn: string;
  deadline: string;
  deadlineEn: string;
  rfiQuestionEn: string;
  priority: number;
};

export type ProjectBidGap = {
  id: ProjectRequirementCategory;
  missingDoc: string;
  blockedStep: string;
  askWhom: string;
  deadline: string;
  reason: string;
};

export type ProjectBidCounts = {
  resolveBeforeSubmittal: number;
  ownerConfirm: number;
  ready: number;
  notApplicable: number;
};

export type ProjectBidMaterialCheck = {
  tenderNoticeVersions?: NoticeVersions;
  knowledgeCards?: ProjectCard[];
  replyCardId?: string;
  replacementCardId?: string;
  rulesVersion: typeof PROJECT_BID_RULES_VERSION;
  tier: BidEvaluationTier;
  tierNoteZh: string;
  tierNoteEn: string;
  projectRef: string | null;
  jurisdiction: ProjectJurisdiction;
  scenario: ProjectScenario;
  addendumAlertZh: string | null;
  counts: ProjectBidCounts;
  items: ProjectRequirementEvaluation[];
  topGaps: ProjectBidGap[];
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

const CJK_RE = /[\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]/;
const BRAND_LEAK_RE = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i;
const HYPE_RE = /\b(?:best in the world|number one manufacturer|beats all competitors|100% guaranteed|revolutionary|game-changing|unmatched quality|world['’]?s best)\b|#1 led manufacturer/i;
const LEGACY_IDENTITY_RE = /\b(?:UPSTREAM_COMPONENT|COMPETITOR_PEER_REF|REGULATORY_STANDARD_REF|INDUSTRY_MEDIA_REF)\b/g;

const PRE_NEGATION_RE = /\b(?:not|no|no\s+longer|none|neither|nor|cannot|can['’]t|do\s+not|don['’]t|does\s+not|doesn['’]t|will\s+not|won['’]t|is\s+not|isn['’]t|are\s+not|aren['’]t|without|never|excluded|excluding|unassessed|unavailable|out\s+of\s+stock|unable\s+to|lack(?:s|ing)?)\b/i;
const POST_NEGATION_RE = /\b(?:is\s+not|are\s+not|isn['’]t|aren['’]t|has\s+not|have\s+not|was\s+not|were\s+not|no\s+longer|cannot|can['’]t|never|excluded|unassessed|unavailable|out\s+of\s+stock|not\s+(?:available|applicable|supported|in\s+(?:local\s+)?stock|offered|included|supplied|provided|assessed|verified|confirmed))\b/i;

function isSafeHttpUrl(value: string | null | undefined): boolean {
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
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'gi');
}

function detectStockSeries(text: string, linkedSeries: readonly string[] = []): ChipshowWarehouseStockSeries[] {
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

function parseTimestampMs(value: string | null | undefined): number | null {
  if (!value) return null;
  const trimmed = value.trim();
  const ms = Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? `${trimmed}T00:00:00Z` : /(?:Z|[+-]\d\d:\d\d)$/i.test(trimmed) ? trimmed : trimmed+'Z');
  return Number.isFinite(ms) ? ms : null;
}

function currentNoticeContext(ctx: ProjectContextInput | null): ProjectContextInput | null {
  if (!ctx?.tenderNoticeVersions?.length) return ctx;
  const current = resolveCurrentNoticeClauses(ctx.tenderNoticeVersions);
  const base = current.deadline === undefined ? ctx.submissionDeadline : current.deadline;
  const oldZone = ctx.tenderNoticeVersions.flatMap(v => v.clauses.timezone ? [v.clauses.timezone] : [])
    .find(zone => base?.endsWith(' '+zone) || base?.endsWith(' ('+zone+')'));
  let deadline = base?.trim();
  if (deadline && current.timezone !== undefined) {
    const nextZone = current.timezone?.trim() ?? '';
    if (!nextZone || (oldZone && oldZone.toLowerCase() !== nextZone.toLowerCase())) {
      if (oldZone) {
        deadline = deadline.endsWith(' ('+oldZone+')')
          ? deadline.slice(0, -(oldZone.length+3))
          : deadline.slice(0, -(oldZone.length+1));
      } else if (!nextZone) {
        deadline = deadline.replace(/\s+\(?(?:UTC|GMT|[EPCM][DS]T|CET|CEST)\)?$/i,'');
      }
    } else if (!oldZone && !deadline.endsWith(')')) {
      deadline = deadline.replace(/\s+(?:UTC|GMT|[EPCM][DS]T|CET|CEST)$/i,'');
    }
    deadline = nextZone ? noticeDeadlineLabel(deadline, nextZone) : deadline;
  }
  return {...ctx,
    submissionDeadline: deadline || null,
    ...(current.lot !== undefined ? {lotRef:current.lot} : {}),
  };
}

function exportedRevision(ctx: ProjectContextInput | null, fallback: string) {
  const latest = ctx?.tenderNoticeVersions?.at(-1);
  if (latest && (!ctx?.addendumUpdatedAt || compareNoticeTime(latest.issuedAt,ctx.addendumUpdatedAt) >= 0))
    return 'Notice revised ' + latest.issuedAt + ' (confirm acknowledgement of this version)';
  return sanitizePublicEnglish(ctx?.tenderRevision ?? (ctx?.addendumUpdatedAt ? 'Addendum ' + ctx.addendumUpdatedAt : '')) || fallback;
}

type ClauseUpdate = { issuedAt: string; summary: string; revised?: boolean; required?: boolean };
function latestClauseUpdates(ctx: ProjectContextInput) {
  const updates=new Map<ProjectRequirementCategory,ClauseUpdate>();
  if (ctx.addendumUpdatedAt && parseTimestampMs(ctx.addendumUpdatedAt)!==null) {
    for (const id of ctx.addendumAffectedCategories?.length ? ctx.addendumAffectedCategories : PROJECT_REQUIREMENT_CATEGORIES)
      updates.set(id,{issuedAt:ctx.addendumUpdatedAt,summary:ctx.addendumSummary?.trim() ?? ''});
  }
  const history = ctx.tenderNoticeVersions ? compareNoticeHistory(ctx.tenderNoticeVersions) : [];
  const finalActive = history.length ? new Set(history.at(-1)!.activeRequirements) : null;
  for (const diff of history) {
    const active = new Set(diff.activeRequirements);
    for (const id of diff.impactedRequirementIds) {
      const prior=updates.get(id);
      if (prior && compareNoticeTime(prior.issuedAt,diff.issuedAt)>0) continue;
      const summary=diff.changes.filter(c=>c.requirement===id).map(c=>c.label+'：'+(c.after??'已撤回')).join('；');
      updates.set(id,{issuedAt:diff.issuedAt,summary,revised:true,required:active.has(id)});
    }
  }
  if (finalActive && ctx.tenderNoticeVersions?.length) {
    const baseIssuedAt = ctx.tenderNoticeVersions[0].issuedAt;
    for (const id of finalActive) {
      if (!updates.has(id)) {
        updates.set(id,{issuedAt:baseIssuedAt,summary:'当前有效公告条款明确要求。',revised:false,required:true});
      }
    }
  }
  return updates;
}

function hasMeaningfulProjectContext(ctx: ProjectContextInput | null | undefined): ctx is ProjectContextInput {
  if (!ctx) return false;
  return Boolean(
    ctx.tenderNoticeVersions?.length || ctx.projectRef?.trim()
    || (ctx.jurisdiction && ctx.jurisdiction !== 'UNKNOWN')
    || (ctx.scenario && ctx.scenario !== 'unknown')
    || (ctx.mountingType && ctx.mountingType !== 'unknown')
    || (ctx.proposedSeries && ctx.proposedSeries.length > 0)
    || ctx.proposedModel?.trim()
    || (ctx.requestedStandards && ctx.requestedStandards.length > 0)
    || ctx.supplyVoltageSpec?.trim()
    || ctx.addendumUpdatedAt?.trim()
    || ctx.submissionDeadline?.trim()
    || ctx.tenderRevision?.trim()
    || ctx.requiresLocalStock != null,
  );
}

function standardRequested(standards: readonly string[] | undefined, pattern: RegExp): boolean {
  return (standards ?? []).some(s => pattern.test(s));
}

function modelMatchesScope(
  material: BoundProjectMaterial,
  proposedModel: string | null | undefined,
  proposedSeries: readonly string[] | undefined,
): boolean {
  if (!material.coveredModels || material.coveredModels.length === 0) return false;
  const covered = material.coveredModels.map(v => v.trim().toLowerCase()).filter(Boolean);
  if (covered.length === 0) return false;

  const exactModel = proposedModel?.trim().toLowerCase();
  if (exactModel) {
    return covered.some(c => c === exactModel || exactModel.startsWith(`${c}-`) || exactModel.startsWith(`${c} `));
  }

  const seriesTargets = (proposedSeries ?? []).map(v => v.trim().toLowerCase()).filter(Boolean);
  if (seriesTargets.length === 0) return true;
  return seriesTargets.some(s => covered.some(c => c === s || c.startsWith(`${s}-`) || c.startsWith(`${s} `)));
}

function isUsOrCa(j: ProjectJurisdiction): boolean {
  return j === 'US' || j === 'CA' || j === 'US_CA';
}

function isEuOrUk(j: ProjectJurisdiction): boolean {
  return j === 'EU' || j === 'UK' || j === 'EU_UK';
}

type RequirementDef = {
  id: ProjectRequirementCategory;
  priority: number;
  labelZh: string;
  labelEn: string;
  defaultMissingDoc: string;
  defaultMissingDocEn: string;
  defaultBlockedStep: string;
  defaultBlockedStepEn: string;
  defaultAskWhom: string;
  defaultAskWhomEn: string;
  defaultDeadline: string;
  defaultDeadlineEn: string;
  defaultRfiEn: string;
};

const REQUIREMENT_DEFS: readonly RequirementDef[] = [
  {
    id: 'en_12966_roadway_vms',
    priority: 1,
    labelZh: 'EN 12966 道路可变信息标志（VMS）合规',
    labelEn: 'EN 12966 Roadway VMS Compliance',
    defaultMissingDoc: '对应型号 EN 12966 招标指定版本与性能等级测试报告（含 DoP / 光学与环境等级）',
    defaultMissingDocEn: 'Model-specific EN 12966 test report & DoP for tender-specified edition and performance classes',
    defaultBlockedStep: '技术标资格预审与欧洲交通业主验收',
    defaultBlockedStepEn: 'Technical tender qualification and European highway authority approval',
    defaultAskWhom: 'Chipshow 合规工程团队 + 欧洲本地交通集成商',
    defaultAskWhomEn: 'Chipshow Compliance Engineering + Local EU Traffic Integrator',
    defaultDeadline: '标书技术澄清截止前',
    defaultDeadlineEn: 'Before tender technical clarification deadline',
    defaultRfiEn: 'Please confirm whether EN 12966 applies to this lot, the exact mandatory edition (e.g., EN 12966:2014+A1:2018), required optical/environmental performance classes, and confirm that supporting gantry/foundation design remains outside display hardware scope.',
  },
  {
    id: 'ul_safety_certification',
    priority: 1,
    labelZh: 'UL / cUL 整屏安全认证范围（北美）',
    labelEn: 'UL / cUL Full-Display Safety Certification Scope (NA)',
    defaultMissingDoc: '对应型号整屏 UL 48 / UL 62368-1 列名证书（区分上游器件 UL Component Recognition RU/E-file 与美/加适用范围）',
    defaultMissingDocEn: 'Model-specific full-display UL 48 / UL 62368-1 listing certificate (distinct from UL Component Recognition RU/E-file; confirming US/CA scope)',
    defaultBlockedStep: '北美 AHJ 电气审查与工程挂牌验收',
    defaultBlockedStepEn: 'North American AHJ electrical inspection and final sign permit sign-off',
    defaultAskWhom: 'Chipshow 认证合规团队 + 北美持牌安装商',
    defaultAskWhomEn: 'Chipshow Certification Desk + Local NA Sign Installer / AHJ Liaison',
    defaultDeadline: '投标封标与 UL 送审前',
    defaultDeadlineEn: 'Prior to bid submittal and permit review',
    defaultRfiEn: 'Please confirm whether the procuring authority requires a full-display listing (UL 48 / UL 62368-1, including cUL for Canada where applicable) or accepts UL Recognized Components (RU/E-file) with field inspection by the local AHJ.',
  },
  {
    id: 'emc_compliance_scope',
    priority: 2,
    labelZh: 'EMC 电磁兼容范围（设备级 vs 固定安装现场责任）',
    labelEn: 'EMC Compliance Scope (Apparatus vs. Fixed-Installation Site Responsibility)',
    defaultMissingDoc: '对应区域设备级 EMC 报告（FCC Part 15 / CE EN 55032）及固定安装现场布线/接地 EMC 责任界定',
    defaultMissingDocEn: 'Regional apparatus EMC report (FCC Part 15 / CE EN 55032) plus fixed-installation site EMC & grounding responsibility boundary',
    defaultBlockedStep: '现场电气并网、抗干扰审查与竣工验收',
    defaultBlockedStepEn: 'Site electrical commissioning, EMC sign-off, and final handover',
    defaultAskWhom: '业主/总包电气工程师 + Chipshow 合规团队',
    defaultAskWhomEn: 'Owner / GC Electrical Engineer + Chipshow Compliance Engineering',
    defaultDeadline: '深化设计图纸确认前',
    defaultDeadlineEn: 'Before detailed electrical submittal sign-off',
    defaultRfiEn: 'Please confirm the required EMC standard (FCC Part 15 Class A/B or CE EMC Directive EN 55032/55035) and clarify the engineering responsibility split between display apparatus compliance and fixed-installation site cabling, earthing, and surge protection.',
  },
  {
    id: 'ntcip_1203_protocol',
    priority: 2,
    labelZh: 'NTCIP 1203 动态信息标志通信协议与实机测试',
    labelEn: 'NTCIP 1203 DMS Protocol Version, Feature Subset & Controller Test',
    defaultMissingDoc: 'NTCIP 1203 指定版本、项目选定功能子集/PRL 映射及主控实机联调测试记录',
    defaultMissingDocEn: 'NTCIP 1203 specified edition, project PRL / supported feature subset, and controller lab test log',
    defaultBlockedStep: '交通监控中心（TMC）协议对接与现场 FAT/SAT',
    defaultBlockedStepEn: 'Traffic Management Center (TMC) protocol integration and FAT/SAT acceptance',
    defaultAskWhom: '交通集成商控制系统工程师 + Chipshow 控制系统团队',
    defaultAskWhomEn: 'ITS Control Integrator + Chipshow Control Systems Engineering',
    defaultDeadline: '标书技术偏离表提交前',
    defaultDeadlineEn: 'Before technical compliance schedule submission',
    defaultRfiEn: 'Please specify the exact NTCIP 1203 edition (e.g., v03), mandatory Protocol Requirements List (PRL) feature subset, communications interface, and required controller witness-test evidence for TMC acceptance.',
  },
  {
    id: 'power_structural_interface',
    priority: 1,
    labelZh: '供电配电（峰值/典型功耗与电压制式）与钢构 PE/SE 盖章边界',
    labelEn: 'Branch Power (Peak vs. Typical & Regional Voltage) & Local PE/SE Structural Stamp Boundary',
    defaultMissingDoc: '对应电压制式（美 120/208/240/277V 60Hz 或欧 230/400V 50Hz）峰值/典型功耗表 + 箱体净重清单（明确本地持牌 PE/SE 钢构计算与盖章归属）',
    defaultMissingDocEn: 'Regional voltage (US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz) peak vs. typical load sheet + cabinet net weight schedule separating local licensed PE/SE structural stamping',
    defaultBlockedStep: '现场配电容量复核、钢结构荷载计算与施工报建',
    defaultBlockedStepEn: 'Branch feeder sizing, structural wind-load calculation, and building permit filing',
    defaultAskWhom: '业主/总包机电与结构工程师（PE/SE）',
    defaultAskWhomEn: 'Owner / GC Electrical Designer & Local Licensed PE/SE Structural Engineer',
    defaultDeadline: '进场前深化设计冻结节点',
    defaultDeadlineEn: 'Prior to pre-site interface freeze and permit submittal',
    defaultRfiEn: 'Please confirm available site supply voltage, phase, feeder connection point, and confirm that branch circuit breaker/cable sizing and wind-load/supporting steel structure engineering with local PE/SE stamping are carried out by the project licensed engineers based on display cabinet net weight and load sheets.',
  },
  {
    id: 'service_access_clearance',
    priority: 3,
    labelZh: '前/后维护检修空间与箱体排布接口',
    labelEn: 'Front / Rear Service Access Clearance & Cabinet Layout Interface',
    defaultMissingDoc: '标注前/后维护方式与最小检修净距（mm/in）的箱体排布 CAD 图纸',
    defaultMissingDocEn: 'Cabinet layout CAD drawing specifying front/rear service access direction and minimum maintenance clearance (mm/in)',
    defaultBlockedStep: '立面预留空间审查、钢架深度定型与后期运维',
    defaultBlockedStepEn: 'Facade recess sizing, steel frame depth lock, and post-handover servicing',
    defaultAskWhom: '总包建筑师 / 本地安装商',
    defaultAskWhomEn: 'General Contractor Architect / Local Installation Partner',
    defaultDeadline: '钢结构加工下料前',
    defaultDeadlineEn: 'Before structural steel fabrication release',
    defaultRfiEn: 'Please confirm required service access orientation (front-only, rear walkway, or dual access) and available structural clearance in mm/inches behind or in front of the display envelope.',
  },
  {
    id: 'regional_warehouse_lead_time',
    priority: 3,
    labelZh: '美/荷本地现货仓适用范围与交期核实',
    labelEn: 'US / EU (Netherlands) Local Warehouse Applicability & Lead-Time Confirmation',
    defaultMissingDoc: '美/荷本地仓实时库存锁定单或标准排产+海运/空运交期确认',
    defaultMissingDocEn: 'Live US/EU (Netherlands) warehouse inventory allocation note or factory production & freight lead-time confirmation',
    defaultBlockedStep: '项目工期排程与合同违约交期风险评估',
    defaultBlockedStepEn: 'Project delivery schedule lock and liquidated-damages risk review',
    defaultAskWhom: 'Chipshow 美/荷仓调度与供应链团队',
    defaultAskWhomEn: 'Chipshow US/EU Warehouse Logistics & Supply Desk',
    defaultDeadline: '商务报价锁价前',
    defaultDeadlineEn: 'Prior to commercial price and schedule lock',
    defaultRfiEn: 'Please confirm the target on-site delivery window and whether phased local warehouse dispatch (applicable only to stocked series subject to live inventory) or factory build-to-order shipping is acceptable.',
  },
  {
    id: 'addenda_and_submittal_alignment',
    priority: 2,
    labelZh: '标书最新补遗（Addenda）版本对齐与原时区截止核对',
    labelEn: 'Latest Acknowledged Addenda & Original Time-Zone Submission Cutoff Alignment',
    defaultMissingDoc: '标书当前版本号、全部已确认补遗（Addenda）清单及带原始时区的澄清/截标时间',
    defaultMissingDocEn: 'Current tender revision, acknowledged addenda register, and clarification/submission cutoffs with original time zone',
    defaultBlockedStep: '避免按作废技术条款报价导致废标或漏项',
    defaultBlockedStepEn: 'Preventing non-responsive submittal against superseded tender clauses',
    defaultAskWhom: '招标代理 / 总包投标经理',
    defaultAskWhomEn: 'Procuring Entity / GC Bid Manager',
    defaultDeadline: '补遗澄清截止前',
    defaultDeadlineEn: 'Before official tender clarification cutoff',
    defaultRfiEn: 'Please confirm the latest issued addendum number and release date, confirm whether any optical, structural, electrical, or certification clause has been amended, and verify the submission deadline time zone.',
  },
  {
    id: 'witness_testing_and_handover',
    priority: 4,
    labelZh: '出厂/现场验收见证、竣工资料与备品备件边界',
    labelEn: 'Witness Testing, As-Built Handover Pack & Spare Parts Boundary',
    defaultMissingDoc: '出厂检验（FAT）/现场验收（SAT）见证要求、运维培训及备件清单约定',
    defaultMissingDocEn: 'FAT/SAT witness testing scope, as-built documentation list, operator training, and spare parts ratio',
    defaultBlockedStep: '竣工验收签字与质保尾款结算',
    defaultBlockedStepEn: 'Final acceptance sign-off and retention release',
    defaultAskWhom: '业主项目经理 / 本地集成商',
    defaultAskWhomEn: 'Owner Project Manager / Local Integrator',
    defaultDeadline: '合同技术协议签署前',
    defaultDeadlineEn: 'Prior to technical schedule sign-off',
    defaultRfiEn: 'Please clarify factory/site witness testing expectations, required handover drawings and configuration records, and spare module/PSU/receiving-card ratios.',
  },
];

function resolveApplicability(
  def: RequirementDef,
  ctx: ProjectContextInput,
  jurisdiction: ProjectJurisdiction,
  scenario: ProjectScenario,
): { applicability: RequirementApplicability; reasonZh: string; reasonEn: string } {
  const reqStd = ctx.requestedStandards;
  const stockMatch = detectStockSeries(ctx.proposedModel ?? '', ctx.proposedSeries);

  switch (def.id) {
    case 'en_12966_roadway_vms': {
      if (scenario === 'roadway_vms') {
        if (isEuOrUk(jurisdiction) || standardRequested(reqStd, /\ben\s*12966\b/i)) {
          return {
            applicability: 'applicable',
            reasonZh: '道路/高速 VMS 场景且属于欧/英辖区或标书明确引用 EN 12966，须逐项核验指定版本与性能等级。',
            reasonEn: 'Applicable: roadway VMS scope in EU/UK or tender citing EN 12966.',
          };
        }
        if (isUsOrCa(jurisdiction)) {
          return {
            applicability: 'not_applicable',
            reasonZh: '北美道路 VMS 未引用 EN 12966（通常适用 NTCIP 1203 / MUTCD / UL 48）。',
            reasonEn: 'Not applicable: North American roadway VMS without EN 12966 citation.',
          };
        }
        return {
          applicability: 'unknown',
          reasonZh: '道路 VMS 场景尚未明确国家/辖区，须确认项目属于欧/英还是北美体系后再判定 EN 12966 适用性。',
          reasonEn: 'Unknown: roadway VMS jurisdiction not specified; confirm EU/UK vs. North America scope for EN 12966.',
        };
      }
      if (scenario === 'commercial_indoor' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental') {
        const misCited = standardRequested(reqStd, /\ben\s*12966\b/i);
        return {
          applicability: 'not_applicable',
          reasonZh: misCited
            ? 'EN 12966 仅适用于道路/高速可变信息标志（VMS），不适用于室内零售或普通商业显示；标书疑似误引，建议通过 RFI 澄清豁免。'
            : 'EN 12966 仅适用于道路/高速可变信息标志（VMS），普通商业/室内/DOOH 显示项目不适用。',
          reasonEn: misCited
            ? 'Not applicable: EN 12966 applies strictly to roadway Variable Message Traffic Signs, not commercial/indoor displays; clarify via RFI.'
            : 'Not applicable: EN 12966 applies strictly to roadway/highway VMS only.',
        };
      }
      return isUsOrCa(jurisdiction) && !standardRequested(reqStd, /\ben\s*12966\b/i)
        ? {
          applicability: 'not_applicable',
          reasonZh: '北美辖区且未引用 EN 12966，默认不适用。',
          reasonEn: 'Not applicable in US/CA without EN 12966 requirement.',
        }
        : {
          applicability: 'unknown',
          reasonZh: '尚未确认项目是否属于道路交通 VMS 场景，须先确认应用类别再判定 EN 12966 适用性。',
          reasonEn: 'Unknown: confirm whether application is roadway traffic VMS before assessing EN 12966.',
        };
    }

    case 'ul_safety_certification': {
      if (isUsOrCa(jurisdiction) || standardRequested(reqStd, /\bc?ul\b|\bul\s*(?:48|62368)/i)) {
        return {
          applicability: 'applicable',
          reasonZh: '北美（US/CA）项目或标书指定 UL/cUL 安全认证，须核验整屏列名（UL 48 / UL 62368-1）而非仅器件 RU 认可。',
          reasonEn: 'Applicable: US/CA jurisdiction or UL/cUL listed in tender.',
        };
      }
      if (isEuOrUk(jurisdiction)) {
        return {
          applicability: 'not_applicable',
          reasonZh: '欧/英辖区且标书未要求 UL 认证（适用 CE LVD / EN 62368-1 等欧标体系）。',
          reasonEn: 'Not applicable: EU/UK project without UL requirement.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '项目所属国家/辖区未明确，须先确认是否进入北美（US/CA）市场。',
        reasonEn: 'Unknown: confirm project country/jurisdiction for US/CA UL scope.',
      };
    }

    case 'emc_compliance_scope': {
      if (isUsOrCa(jurisdiction) || isEuOrUk(jurisdiction) || standardRequested(reqStd, /\b(?:emc|fcc|en\s*55032|ce\s*emc)\b/i)) {
        return {
          applicability: 'applicable',
          reasonZh: '需按项目辖区（FCC Part 15 或 CE EN 55032）及安装形式（单机设备 vs 固定安装）分别界定 EMC 合规与现场责任。',
          reasonEn: 'Applicable: regional EMC apparatus compliance and fixed-installation responsibility boundary required.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未明确目标国家/辖区，须确认适用 FCC、CE EMC 或本地电磁兼容规范。',
        reasonEn: 'Unknown: confirm regional EMC regime (FCC Part 15 vs. CE EN 55032).',
      };
    }

    case 'ntcip_1203_protocol': {
      if (scenario === 'roadway_vms') {
        if (isUsOrCa(jurisdiction) || standardRequested(reqStd, /\bntcip\b/i)) {
          return {
            applicability: 'applicable',
            reasonZh: '交通动态信息标志（DMS/VMS）须核验 NTCIP 1203 指定版本、支持功能子集（PRL）及控制器联调测试证据。',
            reasonEn: 'Applicable: roadway DMS requiring NTCIP 1203 version, PRL feature subset, and controller test evidence.',
          };
        }
        if (isEuOrUk(jurisdiction)) {
          return {
            applicability: 'not_applicable',
            reasonZh: '欧/英道路 VMS 未指定 NTCIP 1203 协议。',
            reasonEn: 'Not applicable: EU/UK roadway VMS without NTCIP 1203 requirement.',
          };
        }
        return {
          applicability: 'unknown',
          reasonZh: '道路 VMS 场景尚未明确国家/辖区，须确认是否适用北美 NTCIP 1203 协议。',
          reasonEn: 'Unknown: roadway VMS jurisdiction not specified; confirm whether NTCIP 1203 protocol applies.',
        };
      }
      if (scenario === 'commercial_indoor' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental') {
        return {
          applicability: 'not_applicable',
          reasonZh: 'NTCIP 1203 仅适用于道路交通动态信息标志（DMS），普通商显/广告/室内项目不适用。',
          reasonEn: 'Not applicable: NTCIP 1203 applies only to roadway Dynamic Message Signs.',
        };
      }
      return isEuOrUk(jurisdiction) && !standardRequested(reqStd, /\bntcip\b/i)
        ? {
          applicability: 'not_applicable',
          reasonZh: '欧/英辖区且未要求 NTCIP 1203。',
          reasonEn: 'Not applicable in EU/UK without NTCIP citation.',
        }
        : {
          applicability: 'unknown',
          reasonZh: '尚未明确是否属于道路交通 DMS 项目，须先确认场景再判定 NTCIP 1203 适用性。',
          reasonEn: 'Unknown: confirm whether roadway DMS protocol integration is required.',
        };
    }

    case 'power_structural_interface':
      return {
        applicability: 'applicable',
        reasonZh: '所有 LED 工程项目均须核对支路供电制式（峰值/典型功耗与电压）、箱体净重与本地持牌 PE/SE 结构盖章边界。',
        reasonEn: 'Applicable: mandatory electrical load/voltage and local PE/SE structural boundary check for every installation.',
      };

    case 'service_access_clearance':
      return {
        applicability: 'applicable',
        reasonZh: '进场前须明确前/后维护方向与最小检修净距（mm/in），避免钢架施工后无法检修。',
        reasonEn: 'Applicable: front/rear maintenance access clearance required before steel fabrication.',
      };

    case 'regional_warehouse_lead_time': {
      if (ctx.requiresLocalStock === true || stockMatch.length > 0) {
        return {
          applicability: 'applicable',
          reasonZh: stockMatch.length > 0
            ? `拟报系列（${stockMatch.join(' / ')}）属于美/荷仓常规现货范围，须锁定实时库存与交期。`
            : '项目明确要求本地仓现货交付，须核对拟报型号是否在美/荷现货目录内。',
          reasonEn: 'Applicable: local US/EU warehouse stock requested or stocked series proposed.',
        };
      }
      if ((ctx.proposedSeries && ctx.proposedSeries.length > 0) || ctx.proposedModel?.trim()) {
        return {
          applicability: 'not_applicable',
          reasonZh: '拟报定制/非现货系列且未要求本地仓调拨，本项目不适用现货核查（不扣分）。',
          reasonEn: 'Not applicable: build-to-order / non-stock series with no local stock requirement.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未确定拟报系列与交期要求，须确认是否需要美/荷本地仓现货调拨。',
        reasonEn: 'Unknown: confirm proposed display series and delivery schedule.',
      };
    }

    case 'addenda_and_submittal_alignment': {
      if (ctx.tenderNoticeVersions?.length || ctx.addendumUpdatedAt || ctx.tenderRevision || ctx.submissionDeadline || ctx.clarificationDeadline) {
        return {
          applicability: 'applicable',
          reasonZh: '已存在标书版本、补遗更新或截标时间，所有绑定证据须与最新补遗保持一致。',
          reasonEn: 'Applicable: tender revision, addendum date, or submission deadline requires alignment.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '尚未录入标书最新补遗（Addenda）与原始时区截标时间，请向集成商/总包核实。',
        reasonEn: 'Unknown: confirm latest tender revision, acknowledged addenda, and cutoff time zone.',
      };
    }

    case 'witness_testing_and_handover': {
      if (scenario === 'roadway_vms' || scenario === 'outdoor_dooh' || scenario === 'stadium_rental' || (ctx.displaySizeSqm != null && ctx.displaySizeSqm > 30)) {
        return {
          applicability: 'applicable',
          reasonZh: '户外/交通或中大型工程通常涉及出厂/现场见证测试、竣工图与备件约定。',
          reasonEn: 'Applicable: outdoor, roadway, or large-format project requiring handover & witness testing alignment.',
        };
      }
      return {
        applicability: 'unknown',
        reasonZh: '请与业主/集成商确认是否需要出厂/现场见证验收及备件比例。',
        reasonEn: 'Unknown: confirm whether witness testing and spare parts ratios are specified.',
      };
    }
  }
}

function isTrustedBoundMaterial(m: BoundProjectMaterial): boolean {
  return m.verificationStatus === 'verified_primary' || m.verificationStatus === 'verified_secondary';
}

function extractEn12966Requirements(requestedStandards: readonly string[] = []) {
  const editions = new Set<string>();
  const classes = new Set<string>();
  let group: 'en12966' | 'other' | undefined;
  let unresolved = false;
  // A new standard identifier starts a group. Entries such as "Classes: L3 and R2"
  // or "2014+A1:2018" modify that group until the next standard identifier.
  const identifier = /\b(?:EN|IEC|ISO|DIN|UL|CSA|ASTM|NFPA|FCC|NTCIP|BS|ANSI|IEEE)\s*(?:Part\s+)?(?:[A-Z][- ]?)?\d{2,}(?:-\d+)*\b/gi;
  const modifiers = (value: string) => {
    if (group !== 'en12966' || !value.trim()) return;
    const residue = value.replace(/\b(?:19|20)\d{2}(?:\s*\+\s*A\d+\s*:\s*\d{4})?\b/gi, edition => {
      editions.add(edition.replace(/\s+/g, '').toUpperCase());
      return ' ';
    }).replace(/\b(?:L[1-3](?:\(T\))?|R[1-3]|C[12]|B[1-7]|T[1-3]|D[1-4]|P[1-3]|WL[1-9]|DSL[1-4])(?![a-z0-9])/gi, code => {
      classes.add(code.toUpperCase());
      return ' ';
    }).replace(/\b(?:edition|rev(?:ision)?|performance|VMS|class(?:es)?|and)\b|[\s:.,/;&+()-]/gi, '');
    if (residue) unresolved = true;
  };
  for (const entry of requestedStandards) {
    let start = 0;
    for (const match of entry.matchAll(identifier)) {
      modifiers(entry.slice(start, match.index));
      group = /^EN\s*12966(?:-\d+)?$/i.test(match[0]) ? 'en12966' : 'other';
      start = match.index + match[0].length;
    }
    modifiers(entry.slice(start));
  }
  return { requiredEditionTokens: [...editions], requiredClasses: [...classes], unresolved };
}

function ulScopeMatchesJurisdiction(
  scope: BoundProjectMaterial['ulJurisdictionScope'],
  jurisdiction: ProjectJurisdiction,
  requestedStandards?: readonly string[],
): boolean {
  const culRequested = standardRequested(requestedStandards, /\bc[ -]?ul\b/i);
  const needsCa = jurisdiction === 'CA' || jurisdiction === 'US_CA' || culRequested;
  const needsUs = jurisdiction === 'US' || jurisdiction === 'US_CA' || (standardRequested(requestedStandards, /\bul\s*(?:48|62368)/i) && jurisdiction !== 'CA');
  if (needsCa && needsUs) return scope === 'US_CA';
  if (needsCa) return scope === 'CA' || scope === 'US_CA';
  if (needsUs) return scope === 'US' || scope === 'US_CA';
  return Boolean(scope && scope !== 'UNKNOWN');
}

function evaluateBoundEvidenceForItem(
  def: RequirementDef,
  ctx: ProjectContextInput,
  jurisdiction: ProjectJurisdiction,
  materials: readonly BoundProjectMaterial[],
  update?: ClauseUpdate,
): {
  evidence: RequirementEvidenceStatus;
  actionBucket: RequirementActionBucket;
  detailZh: string;
  detailEn: string;
  matchedMaterialIds: string[];
  addendumFlagged: boolean;
} {
  const categoryMaterials = materials.filter(m => m.category === def.id);
  const nonBenchmark = categoryMaterials.filter(
    m => m.evidenceIdentity !== 'BENCHMARK_ONLY' && m.reuseMode !== 'benchmark_internal_only',
  );

  if (nonBenchmark.length === 0) {
    const onlyBenchmark = categoryMaterials.length > 0;
    const ownerDefault = def.id === 'service_access_clearance' || def.id === 'witness_testing_and_handover';
    return {
      evidence: update?.revised ? 'needs_review' : 'missing',
      actionBucket: ownerDefault ? 'owner_confirm' : 'resolve_before_submittal',
      detailZh: update?.revised ? '【补遗重核】'+update.issuedAt+' '+update.summary : onlyBenchmark
        ? '仅绑定了 BENCHMARK_ONLY 竞品对标参考，不构成我方项目实证；请补充对应配置的有效证明材料。'
        : `尚未绑定可核验材料：${def.defaultMissingDoc}。`,
      detailEn: onlyBenchmark
        ? 'Only BENCHMARK_ONLY competitor reference attached (cannot substantiate compliance); bind verified project evidence.'
        : `Missing bound documentation: ${def.defaultMissingDocEn}.`,
      matchedMaterialIds: [],
      addendumFlagged: Boolean(update?.revised),
    };
  }

  const requiresModelMatch = Boolean(ctx.proposedModel || (ctx.proposedSeries && ctx.proposedSeries.length > 0))
    && def.id !== 'addenda_and_submittal_alignment'
    && def.id !== 'witness_testing_and_handover';
  const eligible = requiresModelMatch
    ? nonBenchmark.filter(m => modelMatchesScope(m, ctx.proposedModel, ctx.proposedSeries))
    : nonBenchmark;
  const trusted = eligible.filter(isTrustedBoundMaterial);
  const matchedMaterialIds = eligible.map(m => m.id);

  // Start conservatively at needs_review; every category must explicitly prove verified coverage on matching material(s).
  let evidence: RequirementEvidenceStatus = 'needs_review';
  let actionBucket: RequirementActionBucket = 'resolve_before_submittal';
  let detailZh = `已绑定 ${eligible.length} 份材料，尚待按项目范围完成核验。`;
  let detailEn = `${eligible.length} bound document(s) require verification against project requirements.`;
  let coveringMaterials: BoundProjectMaterial[] = trusted;

  // Explicit conflict or model mismatch checks first
  const explicitConflict = (eligible.length > 0 ? eligible : nonBenchmark).find(m => m.conflictsWithTender);
  if (explicitConflict) {
    evidence = 'conflicting';
    actionBucket = 'resolve_before_submittal';
    detailZh = explicitConflict.conflictDetail?.trim()
      ? `材料与标书条款冲突：${explicitConflict.conflictDetail}`
      : `材料“${explicitConflict.title}”与当前标书条款存在冲突，须立即整改或通过 RFI 澄清。`;
    detailEn = `Bound material "${sanitizePublicEnglish(explicitConflict.title)}" conflicts with tender clause; resolve or submit RFI.`;
  } else if (requiresModelMatch && eligible.length === 0) {
    evidence = 'conflicting';
    actionBucket = 'resolve_before_submittal';
    detailZh = `已绑定材料未覆盖拟报型号/配置（${ctx.proposedModel ?? ctx.proposedSeries?.join('/') ?? '待确认'}），严禁以其他型号证书替代。`;
    detailEn = 'Bound certificate/sheet does not cover the proposed display model or configuration; model-matched evidence is required.';
  } else {
    // Category-specific real-world engineering & jurisdiction boundaries evaluated atomically per model-matched certificate
    switch (def.id) {
      case 'en_12966_roadway_vms': {
        const { requiredEditionTokens, requiredClasses, unresolved } = extractEn12966Requirements(ctx.requestedStandards);
        const matchesEdition = (m: BoundProjectMaterial): boolean => {
          const ed = (m.standardEdition ?? '').replace(/\s+/g, '').toUpperCase();
          if (!ed) return false;
          if (requiredEditionTokens.length === 0) return true;
          return requiredEditionTokens.every(tok => ed.includes(tok));
        };
        const matchesClasses = (m: BoundProjectMaterial): boolean => {
          if (requiredClasses.length === 0) {
            return (m.performanceClasses?.length ?? 0) > 0
              || /\b(?:L[1-3]|R[1-3]|C[12]|B[1-7]|T[1-3]|D[1-4]|P[1-3]|WL[1-9])\b/i.test(`${m.standardEdition ?? ''} ${m.title}`);
          }
          const haystack = [
            ...(m.performanceClasses ?? []),
            m.standardEdition ?? '',
            m.standardCode ?? '',
            m.title,
          ].join(' ').toUpperCase();
          return requiredClasses.every(cls => new RegExp(`(?<![A-Z0-9])${cls.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Z0-9])`).test(haystack));
        };
        const editionConflict = requiredEditionTokens.length > 0
          && eligible.some(m => Boolean(m.standardEdition?.trim()))
          && !eligible.some(matchesEdition);
        const verifiedCovering = unresolved ? [] : trusted.filter(m => matchesEdition(m) && matchesClasses(m));
        coveringMaterials = verifiedCovering;

        if (editionConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `EN 12966 证书版本与标书要求（${requiredEditionTokens.join(' / ')}）不一致，禁止用旧版证书替代。`;
          detailEn = `Conflict: bound EN 12966 edition does not match tender-specified edition (${requiredEditionTokens.join(' / ')}).`;
        } else if (verifiedCovering.length > 0) {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已绑定对应型号且已核验的 EN 12966 指定版本及性能等级证据（支撑结构/基础另列工程接口）。';
          detailEn = 'Model-matched, verified EN 12966 edition and performance class confirmed (support gantry/foundation separate).';
        } else {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '缺少已核验的对应型号 EN 12966 指定版本与性能等级（如 L/R/C/T 等级）证明（支撑龙门架/基础另列工程接口）。';
          detailEn = 'Missing verified model-matched EN 12966 edition and required optical/environmental performance classes; support structure remains separate.';
        }
        break;
      }

      case 'ul_safety_certification': {
        const verifiedFull = trusted.filter(m => m.ulListingKind === 'full_display_listing');
        const anyFull = eligible.filter(m => m.ulListingKind === 'full_display_listing');
        const hasRuOnly = eligible.some(m => m.ulListingKind === 'component_recognition_ru' || m.evidenceIdentity === 'UPSTREAM_SUPPLIER_REF');
        const verifiedScopeOk = verifiedFull.filter(m => ulScopeMatchesJurisdiction(m.ulJurisdictionScope, jurisdiction, ctx.requestedStandards));
        coveringMaterials = verifiedScopeOk;

        if (anyFull.length === 0 && hasRuOnly) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '拟报型号仅提交了上游器件 UL Component Recognition（RU / E-file），不能等同于整屏 UL 48 / UL 62368-1 列名认证；须补整屏证书或 RFI 确认 AHJ 验收口径。';
          detailEn = 'Conflict: only UL Component Recognition (RU/E-file) provided for the proposed model; cannot substitute for full-display UL 48 / UL 62368-1 listing.';
        } else if (verifiedFull.length === 0 && anyFull.length > 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '拟报型号的整屏 UL 列名证书尚未完成核验（verificationStatus=unverified），暂不可视为已覆盖。';
          detailEn = 'Needs review: full-display UL listing certificate for the proposed model is unverified.';
        } else if (verifiedFull.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = 'UL 认证类型（整屏列名 vs 器件认可）尚未核实，须补充对应型号的 UL 48 / UL 62368-1 范围文件。';
          detailEn = 'Needs review: confirm model-matched UL listing type (full display UL 48 / UL 62368-1 vs. component recognition).';
        } else if (verifiedScopeOk.length === 0) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `对应型号的整屏 UL 证书辖区范围与本项目（${jurisdiction}）不匹配（如加拿大项目缺少 cUL 覆盖），须核实美/加认证范围。`;
          detailEn = `Conflict: model-matched UL listing jurisdiction scope does not cover ${jurisdiction} (verify US vs. cUL Canada scope).`;
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = `已绑定对应型号且已核验的整屏 UL 列名证书并覆盖 ${jurisdiction} 辖区。`;
          detailEn = `Model-matched, verified full-display UL listing confirmed for ${jurisdiction} scope.`;
        }
        break;
      }

      case 'emc_compliance_scope': {
        const isFcc = (m: BoundProjectMaterial) => /\bfcc\b/i.test(m.standardCode ?? '');
        const isCeEmc = (m: BoundProjectMaterial) => /\b(?:ce|55032|55035|emc\s*directive)\b/i.test(m.standardCode ?? '');
        const hasFcc = eligible.some(isFcc);
        const hasCeEmc = eligible.some(isCeEmc);
        const matchesRegionStd = (m: BoundProjectMaterial) =>
          isUsOrCa(jurisdiction)
            ? isFcc(m)
            : isEuOrUk(jurisdiction)
              ? isCeEmc(m)
              : Boolean(m.standardCode?.trim());
        const isFixed = ctx.mountingType === 'fixed_installation' || ctx.mountingType === 'retrofit_existing_structure' || !ctx.mountingType || ctx.mountingType === 'unknown';
        const verifiedRegion = trusted.filter(matchesRegionStd);
        const verifiedCovering = verifiedRegion.filter(m =>
          isFixed
            ? m.emcScope === 'fixed_installation_documented'
            : (m.emcScope === 'apparatus_only' || m.emcScope === 'fixed_installation_documented'),
        );
        coveringMaterials = verifiedCovering;

        if (isUsOrCa(jurisdiction) && !hasFcc && hasCeEmc) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '北美项目仅绑定了 CE EMC 报告，缺少 FCC Part 15 适用范围文件。';
          detailEn = 'Conflict: CE EMC report attached for a North American project; FCC Part 15 documentation required.';
        } else if (isEuOrUk(jurisdiction) && !hasCeEmc && hasFcc) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '欧/英项目仅绑定了 FCC 报告，缺少 CE EMC 指令（EN 55032）适用范围文件。';
          detailEn = 'Conflict: FCC report attached for an EU/UK project; CE EMC (EN 55032) documentation required.';
        } else if (verifiedRegion.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '缺少已核验的区域设备级 EMC 标准文件（如 FCC Part 15 或 CE EN 55032），暂不可视为已覆盖。';
          detailEn = 'Needs review: missing verified regional EMC report (FCC Part 15 or CE EN 55032) for the proposed model.';
        } else if (verifiedCovering.length === 0) {
          const apparatusOnly = verifiedRegion.some(m => m.emcScope === 'apparatus_only');
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = apparatusOnly
            ? '当前仅有设备级 EMC 报告（FCC Part 15 / CE EN 55032），固定安装项目的现场布线、接地与整机 EMC 工程责任须由业主/本地集成商书面确认。'
            : '尚未明确设备级合规与固定安装现场 EMC 工程责任划分，须与总包/电气工程师确认。';
          detailEn = 'Apparatus EMC report alone does not cover fixed-installation site EMC; confirm cabling, earthing, and site EMC owner.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已匹配区域 EMC 规范并界定设备合规与安装现场工程责任。';
          detailEn = 'Regional EMC standard and fixed-installation responsibility boundary verified.';
        }
        break;
      }

      case 'ntcip_1203_protocol': {
        const reqVer = ctx.ntcipRequiredVersion?.trim().toLowerCase();
        const reqFeatures = (ctx.ntcipRequiredFeatures ?? []).map(f => f.trim().toLowerCase()).filter(Boolean);
        const versionMismatch = reqVer && eligible.every(
          m => m.standardEdition?.trim() && m.standardEdition.trim().toLowerCase() !== reqVer,
        );
        const matchesNtcip = (m: BoundProjectMaterial): boolean => {
          const ed = m.standardEdition?.trim().toLowerCase();
          if (!ed) return false;
          if (reqVer && ed !== reqVer) return false;
          const supported = new Set((m.ntcipSupportedFeatures ?? []).map(f => f.trim().toLowerCase()));
          if (reqFeatures.length > 0 ? !reqFeatures.every(req => supported.has(req)) : supported.size === 0) return false;
          return m.hasControllerTestEvidence === true;
        };
        const missingReqFeatures = reqFeatures.length > 0
          && !eligible.some(m => {
            const supported = new Set((m.ntcipSupportedFeatures ?? []).map(f => f.trim().toLowerCase()));
            return reqFeatures.every(req => supported.has(req));
          });
        const verifiedCovering = trusted.filter(matchesNtcip);
        coveringMaterials = verifiedCovering;

        if (versionMismatch) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `NTCIP 1203 版本与标书要求（${ctx.ntcipRequiredVersion}）不一致，须核对协议版本兼容性。`;
          detailEn = `Conflict: bound NTCIP 1203 edition does not match required ${ctx.ntcipRequiredVersion}.`;
        } else if (missingReqFeatures) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '绑定的 NTCIP 1203 功能子集（PRL）未完整覆盖项目要求的必选对象，须核实控制器支持清单。';
          detailEn = 'Conflict: bound NTCIP 1203 PRL feature subset does not cover all required project features.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '仅提及 NTCIP 1203 或未核验不算通过：须同时备齐已核验的指定版本、支持功能子集（PRL）及控制器实机测试证据。';
          detailEn = 'Needs review: NTCIP 1203 requires verified edition, supported PRL feature subset, and controller test evidence.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已备齐已核验的 NTCIP 1203 指定版本、支持功能子集（PRL）与控制器实机测试证据。';
          detailEn = 'Verified NTCIP 1203 edition, supported PRL feature subset, and controller test evidence confirmed.';
        }
        break;
      }

      case 'power_structural_interface': {
        const expectedGrid = isUsOrCa(jurisdiction) ? 'US_60HZ' : isEuOrUk(jurisdiction) ? 'EU_50HZ' : null;
        const gridMatches = (m: BoundProjectMaterial) =>
          !expectedGrid || m.voltageGridScope === expectedGrid || m.voltageGridScope === 'DUAL';
        const gridConflict = expectedGrid != null && eligible.every(
          m => m.voltageGridScope && m.voltageGridScope !== 'UNKNOWN' && m.voltageGridScope !== 'DUAL' && m.voltageGridScope !== expectedGrid,
        );
        const verifiedCovering = trusted.filter(
          m => gridMatches(m) && m.includesPeakAndTypicalPower === true && m.separatesCabinetWeightFromPeStamp === true,
        );
        coveringMaterials = verifiedCovering;

        if (gridConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = expectedGrid === 'US_60HZ'
            ? '供电资料为欧标 230/400V 50Hz，与北美 120/208/240/277V 60Hz 项目电网制式冲突。'
            : '供电资料为美标 60Hz，与欧/英 230/400V 50Hz 项目电网制式冲突。';
          detailEn = expectedGrid === 'US_60HZ'
            ? 'Conflict: EU 50Hz power sheet attached for a US/CA 120/208/240/277V 60Hz project.'
            : 'Conflict: US 60Hz power sheet attached for an EU/UK 230/400V 50Hz project.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '须同时提供已核验的区域电压制式峰值/典型功耗对比，并在图纸上清晰区分箱体净重与本地持牌 PE/SE 钢结构计算盖章边界。';
          detailEn = 'Needs review: provide verified regional-voltage peak & typical power load and explicitly separate cabinet net weight from local licensed PE/SE structural stamping.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已匹配区域电压制式、峰值/典型功耗与箱体净重/PE-SE 盖章责任边界。';
          detailEn = 'Regional voltage, peak vs. typical load, and cabinet net weight vs. local PE/SE stamp boundary verified.';
        }
        break;
      }

      case 'service_access_clearance': {
        const verifiedCovering = trusted.filter(m => m.includesClearanceDimensions === true);
        coveringMaterials = verifiedCovering;
        if (verifiedCovering.length === 0 || !ctx.serviceAccessSide || ctx.serviceAccessSide === 'unknown') {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '须在排布图上标明前/后维护方向及最小检修净距（mm/in），并由总包/安装商确认现场预留空间。';
          detailEn = 'Needs review: confirm front/rear service direction and minimum clearance dimensions (mm/in) with local installer.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已确认前/后维护方向及最小检修净距图纸。';
          detailEn = 'Front/rear service access orientation and clearance dimensions verified.';
        }
        break;
      }

      case 'regional_warehouse_lead_time': {
        const stockMatch = detectStockSeries(ctx.proposedModel ?? '', ctx.proposedSeries);
        const verifiedCovering = trusted.filter(m => Boolean(m.verifiedAt?.trim()) || m.evidenceIdentity === 'FIRST_PARTY_MEASURED' || m.evidenceIdentity === 'SPEC_CATALOG_BOUND');
        coveringMaterials = verifiedCovering;
        if (ctx.requiresLocalStock === true && stockMatch.length === 0) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = '项目要求美/荷本地仓现货，但拟报系列不在常规现货目录内，须立即确认替代现货系列或交期方案。';
          detailEn = 'Conflict: local warehouse stock requested, but proposed series is outside US/EU stocked catalog.';
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '美/荷本地仓实时库存或排产交期记录尚未核验，请向供应链核实并补充核验日期。';
          detailEn = 'Needs review: US/EU warehouse allocation or factory lead-time record is unverified.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已绑定美/荷本地仓实时库存或交期核对记录。';
          detailEn = 'US/EU local warehouse allocation or build-to-order lead time documented.';
        }
        break;
      }

      case 'addenda_and_submittal_alignment': {
        const reqAddendumNums = [...(ctx.tenderRevision ?? '').matchAll(/\baddendum\s*#?\s*(\d+)\b/gi)].map(x => Number(x[1]));
        const reqAddendum = reqAddendumNums.length > 0 ? Math.max(...reqAddendumNums) : null;
        const boundAddendumNums = (m: BoundProjectMaterial): number[] => {
          // Read structured version fields only so free-text titles like "Addendum 2 pending review" cannot masquerade as acknowledged Addendum 2.
          const structured = [m.standardEdition ?? '', m.standardCode ?? ''].join(' ');
          return [...structured.matchAll(/\baddendum\s*#?\s*(\d+)\b/gi)].map(x => Number(x[1]));
        };
        const revMatches = (m: BoundProjectMaterial): boolean => {
          if (reqAddendum === null) return Boolean(m.standardEdition?.trim() || m.standardCode?.trim());
          return boundAddendumNums(m).some(n => n >= reqAddendum);
        };
        const revConflict = reqAddendum !== null
          && eligible.some(m => {
            const nums = boundAddendumNums(m);
            return nums.length > 0 && Math.max(...nums) < reqAddendum;
          })
          && !eligible.some(revMatches);
        const verifiedCovering = trusted.filter(
          m => Boolean(m.verifiedAt?.trim()) && revMatches(m),
        );
        coveringMaterials = verifiedCovering;
        if (revConflict) {
          evidence = 'conflicting';
          actionBucket = 'resolve_before_submittal';
          detailZh = `已绑定补遗版本早于标书最新要求（${ctx.tenderRevision}），禁止按旧版补遗报价，须按最新补遗复核。`;
          detailEn = `Conflict: bound addendum record predates required ${sanitizePublicEnglish(ctx.tenderRevision ?? '')}; align with the latest addendum.`;
        } else if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'resolve_before_submittal';
          detailZh = '尚未核验补遗编号/标书版本与核验日期，请登记最新确认补遗（Addenda）与原始时区截标时间。';
          detailEn = 'Needs review: verify acknowledged addendum revision number, verification timestamp, and original time-zone cutoff.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已核验最新补遗版本与原始时区截标对齐记录。';
          detailEn = 'Acknowledged addendum revision and original time-zone submission cutoff verified.';
        }
        break;
      }

      case 'witness_testing_and_handover': {
        const verifiedCovering = trusted.filter(m => Boolean(m.verifiedAt?.trim()));
        coveringMaterials = verifiedCovering;
        if (verifiedCovering.length === 0) {
          evidence = 'needs_review';
          actionBucket = 'owner_confirm';
          detailZh = '出厂/现场见证测试与竣工备件约定尚未核验，请与业主/集成商确认技术协议。';
          detailEn = 'Needs review: FAT/SAT witness testing and spare-parts handover schedule not yet verified.';
        } else {
          evidence = 'covered';
          actionBucket = 'ready';
          detailZh = '已核验出厂/现场验收见证与竣工备件约定。';
          detailEn = 'FAT/SAT witness testing and handover documentation requirements verified.';
        }
        break;
      }
    }
  }

  let addendumFlagged = false;
  if (update) {
    const checkPool = coveringMaterials.length ? coveringMaterials : trusted;
    const fresh = checkPool.some(m => m.verifiedAt && parseTimestampMs(m.verifiedAt)!==null && (compareNoticeTime(m.verifiedAt, update.issuedAt) > 0 || (m.verifiedAt.length > 10 && compareNoticeTime(m.verifiedAt,update.issuedAt) === 0)));
    if (!fresh) {
      addendumFlagged = true;
      if (evidence === 'covered' || (update.revised && evidence !== 'conflicting')) {
        evidence = 'needs_review';
        actionBucket = 'resolve_before_submittal';
        detailZh = '请按最新条款重新核验已绑定材料。';
        detailEn = 'Re-verify the bound material against the revised clause.';
      }
      detailZh = `【补遗重核】${update.issuedAt} 更新${update.summary ? '（'+update.summary+'）' : ''}，尚无按本次更新核验的覆盖材料。${detailZh}`;
      detailEn = `[Addendum Re-check] Updated ${sanitizePublicEnglish(update.issuedAt)}. ${detailEn}`;
    }
  }
  return { evidence, actionBucket, detailZh, detailEn, matchedMaterialIds, addendumFlagged };
}

/**
 * Deterministic Customer-Success Project Material Check (P0-6 & P0-7).
 * Evaluates in 3 explicit tiers, always separating applicability BEFORE evidence,
 * and NEVER emits a misleading total readiness percentage.
 */
export function evaluateProjectBidMaterialCheck(input: ProjectBidCheckInput = {}): ProjectBidMaterialCheck {
  const rawCtx = currentNoticeContext(input.context ?? null);
  const cardRefs = {knowledgeCards:rawCtx?.knowledgeCards,tenderNoticeVersions:rawCtx?.tenderNoticeVersions,replyCardId: rawCtx?.replyCardId, replacementCardId: rawCtx?.replacementCardId};
  const boundEvidence = new Set(rawCtx?.knowledgeCards?.flatMap(card=>card.evidenceIds));
  const materials = [...(input.materials ?? [])].sort((a,b)=>Number(boundEvidence.has(b.id))-Number(boundEvidence.has(a.id)));
  const jurisdiction: ProjectJurisdiction = rawCtx?.jurisdiction ?? 'UNKNOWN';
  const scenario: ProjectScenario = rawCtx?.scenario ?? 'unknown';

  // Tier 1: no_project_context
  if (!hasMeaningfulProjectContext(rawCtx)) {
    const items: ProjectRequirementEvaluation[] = REQUIREMENT_DEFS.map(def => ({
      id: def.id,
      labelZh: def.labelZh,
      labelEn: def.labelEn,
      applicability: 'unknown',
      applicabilityReasonZh: '未录入具体项目国家、场景与标书要求，当前提供通用进场核对模板。',
      applicabilityReasonEn: 'No specific project tender context provided; confirm applicability with the integrator.',
      evidence: 'needs_review',
      actionBucket: 'owner_confirm',
      detailZh: `待收集项目上下文后核对：${def.defaultMissingDoc}。`,
      detailEn: `Collect project context first: ${def.defaultMissingDocEn}.`,
      addendumFlagged: false,
      matchedMaterialIds: [],
      missingDoc: def.defaultMissingDoc,
      missingDocEn: def.defaultMissingDocEn,
      blockedStep: def.defaultBlockedStep,
      blockedStepEn: def.defaultBlockedStepEn,
      askWhom: def.defaultAskWhom,
      askWhomEn: def.defaultAskWhomEn,
      deadline: def.defaultDeadline,
      deadlineEn: def.defaultDeadlineEn,
      rfiQuestionEn: def.defaultRfiEn,
      priority: def.priority,
    }));

    const topGaps: ProjectBidGap[] = [
      {
        id: 'power_structural_interface',
        missingDoc: '项目国家/辖区、应用场景、现场电压制式与钢结构持牌 PE/SE 归属',
        blockedStep: '决定适用安规/EMC/供电与结构接口范围',
        askWhom: '本地集成商 / 总包机电与结构工程师',
        deadline: '启动项目报价与图纸协同前',
        reason: '无具体项目招标要求时无法判定 UL / EN 12966 / 50Hz vs 60Hz 适用性。',
      },
      {
        id: 'addenda_and_submittal_alignment',
        missingDoc: '标书版本号、最新补遗（Addenda）与带原始时区的澄清/截标时间',
        blockedStep: '锁定报价有效期与技术澄清窗口',
        askWhom: '总包投标经理 / 招标代理',
        deadline: '标书澄清截止前',
        reason: '须以最新有效补遗与原始时区截标节点安排资料交付。',
      },
      {
        id: 'service_access_clearance',
        missingDoc: '目标显示尺寸、拟报系列及前/后维护检修空间约束',
        blockedStep: '输出箱体排布 CAD 与美/荷仓现货适用性核对',
        askWhom: '本地安装商 / 业主项目经理',
        deadline: '深化图纸绘制前',
        reason: '确认尺寸、型号与维护方向后方可绑定 D1 配置资料与库存核查。',
      },
    ];

    return {
      rulesVersion: PROJECT_BID_RULES_VERSION, ...cardRefs,
      tier: 'no_project_context',
      tierNoteZh: '无具体项目招标要求，提供通用进场核对模板（先向集成商/总包收集辖区、场景、电压与补遗，再进入逐项材料核对）。',
      tierNoteEn: 'No specific project tender requirements supplied; providing the generic pre-bid & site interface checklist template.',
      projectRef: null,
      jurisdiction: 'UNKNOWN',
      scenario: 'unknown',
      addendumAlertZh: null,
      counts: {
        resolveBeforeSubmittal: 0,
        ownerConfirm: items.length,
        ready: 0,
        notApplicable: 0,
      },
      items,
      topGaps,
    };
  }

  const tier: BidEvaluationTier = materials.length > 0
    ? 'requirements_with_materials'
    : 'requirements_without_materials';

  const updates = latestClauseUpdates(rawCtx);
  const deadlineText = rawCtx.clarificationDeadline?.trim()
    || rawCtx.submissionDeadline?.trim()
    || null;

  const items: ProjectRequirementEvaluation[] = REQUIREMENT_DEFS.map(def => {
    const update = updates.get(def.id);
    const app = update?.required ? {applicability:'applicable', reasonZh:update.summary, reasonEn:'Explicit requirement in the revised notice.'}
      : resolveApplicability(def, rawCtx, jurisdiction, scenario);
    const deadlineZh = deadlineText ? `截止前（${deadlineText}）` : def.defaultDeadline;
    const deadlineEn = deadlineText ? `Before ${formatPublicEnglishDeadline(deadlineText)}` : def.defaultDeadlineEn;

    if (app.applicability === 'not_applicable') {
      return {
        id: def.id,
        labelZh: def.labelZh,
        labelEn: def.labelEn,
        applicability: 'not_applicable',
        applicabilityReasonZh: app.reasonZh,
        applicabilityReasonEn: app.reasonEn,
        evidence: null,
        actionBucket: 'not_applicable',
        detailZh: app.reasonZh,
        detailEn: app.reasonEn,
        addendumFlagged: false,
        matchedMaterialIds: [],
        missingDoc: '本项目不适用',
        missingDocEn: 'Not applicable to this project scope',
        blockedStep: '不阻塞投标',
        blockedStepEn: 'Does not block submittal',
        askWhom: '无需额外动作',
        askWhomEn: 'No action required',
        deadline: '—',
        deadlineEn: 'N/A',
        rfiQuestionEn: def.defaultRfiEn,
        priority: def.priority,
      };
    }

    if (app.applicability === 'unknown') {
      return {
        id: def.id,
        labelZh: def.labelZh,
        labelEn: def.labelEn,
        applicability: 'unknown',
        applicabilityReasonZh: app.reasonZh,
        applicabilityReasonEn: app.reasonEn,
        evidence: 'needs_review',
        actionBucket: 'owner_confirm',
        detailZh: app.reasonZh,
        detailEn: app.reasonEn,
        addendumFlagged: false,
        matchedMaterialIds: [],
        missingDoc: def.defaultMissingDoc,
        missingDocEn: def.defaultMissingDocEn,
        blockedStep: def.defaultBlockedStep,
        blockedStepEn: def.defaultBlockedStepEn,
        askWhom: def.defaultAskWhom,
        askWhomEn: def.defaultAskWhomEn,
        deadline: deadlineZh,
        deadlineEn,
        rfiQuestionEn: def.defaultRfiEn,
        priority: def.priority,
      };
    }

    const ev = evaluateBoundEvidenceForItem(def, rawCtx, jurisdiction, materials, updates.get(def.id));
    return {
      id: def.id,
      labelZh: def.labelZh,
      labelEn: def.labelEn,
      applicability: 'applicable',
      applicabilityReasonZh: app.reasonZh,
      applicabilityReasonEn: app.reasonEn,
      evidence: ev.evidence,
      actionBucket: ev.actionBucket,
      detailZh: ev.detailZh,
      detailEn: ev.detailEn,
      addendumFlagged: ev.addendumFlagged,
      matchedMaterialIds: ev.matchedMaterialIds,
      missingDoc: def.defaultMissingDoc,
      missingDocEn: def.defaultMissingDocEn,
      blockedStep: def.defaultBlockedStep,
      blockedStepEn: def.defaultBlockedStepEn,
      askWhom: def.defaultAskWhom,
      askWhomEn: def.defaultAskWhomEn,
      deadline: deadlineZh,
      deadlineEn,
      rfiQuestionEn: def.defaultRfiEn,
      priority: def.priority,
    };
  });

  const counts: ProjectBidCounts = {
    resolveBeforeSubmittal: items.filter(i => i.actionBucket === 'resolve_before_submittal').length,
    ownerConfirm: items.filter(i => i.actionBucket === 'owner_confirm').length,
    ready: items.filter(i => i.actionBucket === 'ready').length,
    notApplicable: items.filter(i => i.actionBucket === 'not_applicable').length,
  };

  const addendumFlaggedItems = items.filter(i => i.addendumFlagged);
  const addendumAlertZh = addendumFlaggedItems.length > 0
    ? '补遗待重核：'+addendumFlaggedItems.map(item=>{
      const update=updates.get(item.id)!;
      return item.labelZh+'（'+update.issuedAt+(update.summary?' · '+update.summary:'')+'）';
    }).join('、')
    : null;

  const severityRank = (item: ProjectRequirementEvaluation): number => {
    if (item.evidence === 'conflicting') return 0;
    if (item.addendumFlagged) return 1;
    if (item.actionBucket === 'resolve_before_submittal' && item.evidence === 'missing') return 2;
    if (item.actionBucket === 'resolve_before_submittal') return 3;
    if (item.actionBucket === 'owner_confirm') return 4;
    return 9;
  };

  const topGaps: ProjectBidGap[] = items
    .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
    .sort((a, b) => severityRank(a) - severityRank(b) || a.priority - b.priority)
    .slice(0, 3)
    .map(i => ({
      id: i.id,
      missingDoc: i.missingDoc,
      blockedStep: i.blockedStep,
      askWhom: i.askWhom,
      deadline: i.deadline,
      reason: i.detailZh,
    }));

  const tierNoteZh = tier === 'requirements_without_materials'
    ? '已录入项目招标要求但尚未绑定结构化证据材料，以下按“先判适用性、再列缺口”输出项目化缺口清单（不适用项已排除，不计算总百分比）。'
    : '已按项目要求与绑定材料逐项执行“先适用性、后证据范围”双轴核对（不计算误导性总百分比）。';
  const tierNoteEn = tier === 'requirements_without_materials'
    ? 'Project requirements captured without bound materials; showing structured project gaps after applicability filtering.'
    : 'Project requirements evaluated against bound materials using applicability-before-evidence scope rules.';

  return {
    rulesVersion: PROJECT_BID_RULES_VERSION, ...cardRefs,
    tier,
    tierNoteZh,
    tierNoteEn,
    projectRef: rawCtx.projectRef?.trim() || null,
    jurisdiction,
    scenario,
    addendumAlertZh,
    counts,
    items,
    topGaps,
  };
}

const EMAIL_PII_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_PII_RE = /(?:(?<!\d)\+\d{7,15}(?!\d)|(?<!\d)(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)|\d{2,4})[\s.-]\d{3,4}[\s.-]\d{3,4}(?!\d))/g;
const INTERNAL_TOKEN_RE = /(?:\b(?:aihot|unishine|unishineled|hemao)\b|benchmark_only)/gi;
const UNKNOWN_TZ_CUE_RE = /时区未注明|原文未注明时区|时区待核实|timezone\s*(?:unknown|unverified|not\s+stated)|time\s*zone\s*(?:unknown|unverified|not\s+stated)/i;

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

function formatPublicEnglishDeadline(raw: string | null | undefined): string {
  if (!raw?.trim()) return '';
  const tzUnknown = UNKNOWN_TZ_CUE_RE.test(raw);
  const cleaned = sanitizePublicEnglish(raw);
  if (!cleaned) return '';
  if (tzUnknown && !/time\s*zone\s+not\s+stated/i.test(cleaned)) {
    return `${cleaned} (original time zone not stated in source notice; verify before submittal)`;
  }
  return cleaned;
}

export type BidKitExternalReference = {
  id?: string;
  identity: EvidenceIdentity;
  publisher?: string | null;
  sourceUrl?: string | null;
  reuseMode?: MaterialReuseMode;
  attributionRequired?: boolean;
  attributionText?: string | null;
};

export type BidKitExportInput = {
  check?: ProjectBidMaterialCheck | null;
  context?: ProjectContextInput | null;
  linkedSeries?: readonly string[];
  titleEn?: string;
  whatsappShortcode?: string | null;
  externalReferences?: readonly BidKitExternalReference[];
};

const KNOWN_AUTHORITY_ATTRIBUTIONS: readonly { match: RegExp; label: string; note: string }[] = [
  { match: /\boaaa\b/i, label: 'OAAA', note: 'OAAA digital billboard luminance guidance (reference scope only; confirm local sign ordinance).' },
  { match: /\beia\b/i, label: 'U.S. EIA', note: 'U.S. Energy Information Administration commercial electricity reference data (verify local utility tariff).' },
  { match: /\beurostat\b/i, label: 'Eurostat', note: 'Eurostat non-household electricity price statistics (verify national utility tariff).' },
  { match: /\ben\s*12966\b/i, label: 'EN 12966', note: 'EN 12966 roadway VMS standard scope reference only (full standard text is copyright-protected and not reproduced).' },
  { match: /\boregon\s*metro\b/i, label: 'Oregon Metro', note: 'Oregon Metro public procurement reference metadata (link and original summary only).' },
  { match: /\bntcip\s*1203\b/i, label: 'NTCIP 1203', note: 'NTCIP 1203 standard scope reference only (full standard text and MIB/data dictionary follow NTCIP license terms).' },
];

function collectSafeAttributionLines(input: BidKitExportInput): string[] {
  const lines: string[] = [];
  const seen = new Set<string>();

  for (const ref of input.externalReferences ?? []) {
    // Hard guard: BENCHMARK_ONLY / benchmark_internal_only NEVER enters public English copy!
    if (ref.identity === 'BENCHMARK_ONLY' || ref.reuseMode === 'benchmark_internal_only') continue;
    if (ref.identity !== 'EXTERNAL_AUTHORITY_REF' && !ref.attributionRequired && !ref.attributionText) continue;

    const publisher = sanitizePublicEnglish(ref.publisher ?? '');
    const rawNote = ref.attributionText ?? '';
    const knownAuth = KNOWN_AUTHORITY_ATTRIBUTIONS.find(a => a.match.test(publisher) || a.match.test(rawNote));
    const customNote = CJK_RE.test(rawNote)
      ? (knownAuth?.note ?? '')
      : sanitizePublicEnglish(rawNote);
    const safeUrl = ref.sourceUrl && isSafePublicEnglishUrl(ref.sourceUrl) ? ref.sourceUrl.trim() : '';
    const key = (publisher || customNote || safeUrl).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);

    const licenseCaveat = ref.reuseMode === 'restricted_verify_license'
      ? ' (link & original checklist scope only; verify source license before verbatim reuse)'
      : '';
    const parts = [
      publisher ? `${publisher}:` : 'External Authority:',
      customNote || 'Referenced for regulatory/procurement scope only (original checklist; full standard text not mirrored).',
      safeUrl ? `[${safeUrl}]` : '',
    ].filter(Boolean);
    lines.push(`- ${parts.join(' ')}${licenseCaveat}`);
  }

  const standardsCorpus = [
    ...(input.context?.requestedStandards ?? []),
    input.titleEn ?? '',
  ].join(' ');
  for (const auth of KNOWN_AUTHORITY_ATTRIBUTIONS) {
    if (auth.match.test(standardsCorpus) && !seen.has(auth.label.toLowerCase())) {
      const alreadyMentioned = lines.some(l => auth.match.test(l));
      if (!alreadyMentioned) {
        seen.add(auth.label.toLowerCase());
        lines.push(`- ${auth.label}: ${auth.note}`);
      }
    }
  }

  return lines;
}

/**
 * Pure-English buyer-facing Pre-Bid Submittal & Site Interface Checklist (EN).
 * Guaranteed 0 CJK/Kana, 0 internal codenames, 0 PII, 0 BENCHMARK_ONLY leakage.
 */
export function buildPreBidChecklistEn(input: BidKitExportInput = {}): string {
  const check = input.check ?? evaluateProjectBidMaterialCheck({ context: input.context ?? null });
  const ctx = currentNoticeContext(input.context ?? null);
  const projectRef = sanitizePublicEnglish(ctx?.projectRef ?? check.projectRef ?? '') || '[Project / Lot reference to confirm]';
  const revision = exportedRevision(ctx, '[Latest revision / acknowledged addenda to confirm]');
  const submissionDeadline = formatPublicEnglishDeadline(ctx?.submissionDeadline) || '[Submission deadline + original time zone to confirm]';
  const clarificationDeadline = formatPublicEnglishDeadline(ctx?.clarificationDeadline) || '[Clarification cutoff to confirm]';
  const modelParts = [
    sanitizePublicEnglish(ctx?.proposedModel ?? ''),
    ...(ctx?.proposedSeries ?? input.linkedSeries ?? []).map(series => sanitizePublicEnglish(series)),
  ].filter(Boolean);
  const uniqueModels = [...new Set(modelParts)];
  const proposedConfig = uniqueModels.length ? uniqueModels.join(' / ') : '[Proposed display model & configuration to confirm]';
  const matchedStock = detectStockSeries(
    [input.titleEn ?? '', ctx?.proposedModel ?? ''].join(' '),
    [...(ctx?.proposedSeries ?? []), ...(input.linkedSeries ?? [])],
  );
  const voltageNote = sanitizePublicEnglish(ctx?.supplyVoltageSpec ?? '')
    || (isUsOrCa(check.jurisdiction)
      ? 'US/CA 120/208/240/277V 60Hz (verify site feeder)'
      : isEuOrUk(check.jurisdiction)
        ? 'EU/UK 230/400V 50Hz (verify site feeder)'
        : 'US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz (confirm site supply)');
  const accessNote = ctx?.serviceAccessSide && ctx.serviceAccessSide !== 'unknown'
    ? `${ctx.serviceAccessSide.replace(/_/g, ' ')} service access (confirm mm/in clearance on CAD)`
    : 'Confirm front vs. rear service access and minimum clearance (mm/in)';

  const safetyScopeSummary = isUsOrCa(check.jurisdiction)
    ? 'Confirm full-display UL 48 / UL 62368-1 listing (distinct from UL Component Recognition RU/E-file; include cUL for Canada) and FCC Part 15 apparatus vs. fixed-installation site EMC.'
    : isEuOrUk(check.jurisdiction)
      ? `Confirm CE LVD & CE EMC (EN 55032) apparatus vs. fixed-installation site EMC boundary${check.scenario === 'roadway_vms' ? ', plus EN 12966 edition & performance classes (roadway VMS only)' : ' (EN 12966 not applicable outside roadway VMS)'}.`
      : 'Confirm regional safety listing (UL 48 / UL 62368-1 vs. CE LVD), apparatus vs. fixed-installation EMC scope, and roadway-only EN 12966 applicability.';

  const stockLeadSummary = matchedStock.length > 0
    ? `Confirm signal/control routing${check.scenario === 'roadway_vms' ? ' and NTCIP 1203 version/PRL/controller test' : ''}; US/EU (Netherlands) local stock check applies to ${matchedStock.join(', ')} subject to live inventory confirmation.`
    : `Confirm signal/control routing${check.scenario === 'roadway_vms' ? ' and NTCIP 1203 version/PRL/controller test' : ''}; build-to-order factory production and freight lead time apply (do not assume local stock for custom series).`;

  const lines = [
    '# Pre-Bid Submittal & Site Interface Checklist (EN)',
    '',
    `Project / Lot: ${projectRef}`,
    `Tender revision & acknowledged addenda: ${revision}`,
    `Submission deadline (original time zone): ${submissionDeadline}`,
    `Clarification deadline: ${clarificationDeadline}`,
    `Proposed display model & configuration: ${proposedConfig}`,
    '',
    '| Site & Submittal Interface | Verification Scope & Engineering Boundary |',
    '|---|---|',
    `| 1. Branch Power & Voltage | Verify peak vs. typical load (W/sqm), supply voltage & phase (${voltageNote}), connection point, and licensed electrical design owner for feeder/breaker sizing. |`,
    `| 2. Service Access Clearance | ${accessNote}; verify cabinet layout CAD (DWG/PDF), ventilation/louver clearance, and safe maintenance reach. |`,
    '| 3. Structural Load & Local PE/SE Stamp Boundary | Separate display cabinet net weight schedule from supporting steel structure, anchorages, wind-load calculation, and local licensed PE/SE structural stamping. |',
    `| 4. Regional Safety & EMC Scope | ${safetyScopeSummary} |`,
    `| 5. Control Signal & Warehouse Lead-Time Boundary | ${stockLeadSummary} |`,
  ];

  const openItems = check.items
    .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
    .slice(0, 5);
  if (openItems.length > 0) {
    lines.push(
      '',
      '## Open Items to Confirm Before Submittal',
      '| Open Item | Required Document or Clarification | Owner | Due Date |',
      '|---|---|---|---|',
      ...openItems.map(item =>
        `| ${sanitizePublicEnglish(item.labelEn)} | ${sanitizePublicEnglish(item.missingDocEn)} | ${sanitizePublicEnglish(item.askWhomEn)} | ${sanitizePublicEnglish(item.deadlineEn)} |`,
      ),
    );
  }

  const attributionLines = collectSafeAttributionLines(input);
  if (attributionLines.length > 0) {
    lines.push(
      '',
      '## Reference & Attribution Scope',
      ...attributionLines,
    );
  }

  const shortcode = sanitizePublicEnglish(input.whatsappShortcode ?? '');
  lines.push(
    '',
    `Next step: Share the project reference, tender clauses, acknowledged addenda, and site interface details through the Chipshow project enquiry channel${shortcode ? ` (Reference: ${shortcode})` : ''} to prepare a configuration-matched drawing and submittal pack.`,
  );

  return lines.join('\n');
}

/**
 * Pure-English RFI Clarification Block (EN) ready for EU/NA integrators to paste into tender addenda Q&A.
 * Guaranteed 0 CJK, 0 internal codenames, 0 PII, 0 BENCHMARK_ONLY leakage.
 */
export function buildRfiClarificationBlockEn(input: BidKitExportInput = {}): string {
  const check = input.check ?? evaluateProjectBidMaterialCheck({ context: input.context ?? null });
  const ctx = currentNoticeContext(input.context ?? null);
  const projectRef = sanitizePublicEnglish(ctx?.projectRef ?? check.projectRef ?? '') || '[Project / Tender Reference]';
  const revision = exportedRevision(ctx, '[Current Tender Revision / Addendum]');

  const questions: string[] = [];
  const pushQ = (q: string) => {
    const clean = sanitizePublicEnglish(q);
    if (clean && !questions.includes(clean)) questions.push(clean);
  };

  if (check.tier === 'no_project_context') {
    pushQ('Safety & EMC Scope: Please confirm the mandatory full-display safety listing (e.g., UL 48 / UL 62368-1 including cUL where applicable, or CE LVD) versus accepted UL Recognized Components (RU/E-file), and clarify the EMC responsibility split between display apparatus compliance (FCC Part 15 / CE EN 55032) and fixed-installation site wiring/earthing.');
    pushQ('Traffic / Standard Edition Scope: If any lot involves roadway Variable Message Signs (VMS/DMS), please specify the exact EN 12966 edition/performance classes or NTCIP 1203 version, required PRL feature subset, and controller test evidence; for non-roadway commercial displays, please confirm roadway VMS standards do not apply.');
    pushQ('Branch Power & Electrical Design Boundary: Please confirm site supply voltage, phase, frequency (US 120/208/240/277V 60Hz vs. EU 230/400V 50Hz), feeder connection point, and confirm that final circuit breaker and cable sizing is performed by the licensed project electrical engineer.');
    pushQ('Structural Load & Local PE/SE Stamp Boundary: Please confirm that the display manufacturer provides cabinet net weight and mounting interface drawings while wind-load engineering, supporting steel fabrication, and local licensed PE/SE structural stamping remain within the local structural/GC scope.');
    pushQ('Addenda, Service Clearance & Handover: Please confirm the latest acknowledged addendum, submission deadline with original time zone, required front/rear maintenance clearance (mm/in), and witness-testing/spare-parts deliverables.');
  } else {
    // Include RFI questions for all unresolved applicable/unknown items (and mis-cited EN 12966!)
    const prioritized = check.items
      .filter(i => i.actionBucket === 'resolve_before_submittal' || i.actionBucket === 'owner_confirm')
      .sort((a, b) => Number(b.evidence === 'conflicting') - Number(a.evidence === 'conflicting') || Number(b.addendumFlagged) - Number(a.addendumFlagged) || a.priority - b.priority);

    for (const item of prioritized.slice(0, 5)) {
      pushQ(`${item.labelEn}: ${item.rfiQuestionEn}`);
    }

    // If EN 12966 was mis-cited on a non-roadway project, proactively add an RFI waiver clarification!
    const enItem = check.items.find(i => i.id === 'en_12966_roadway_vms');
    if (enItem?.applicability === 'not_applicable' && standardRequested(ctx?.requestedStandards, /\ben\s*12966\b/i)) {
      pushQ('EN 12966 Scope Clarification: Because EN 12966 covers roadway Variable Message Traffic Signs only, please confirm via addendum that EN 12966 is waived for this commercial/non-roadway display lot.');
    }

    // Ensure at least 3 high-value RFI items even if most items are already covered
    if (questions.length < 3) {
      for (const fallbackId of ['power_structural_interface', 'emc_compliance_scope', 'addenda_and_submittal_alignment'] as const) {
        const item = check.items.find(i => i.id === fallbackId);
        if (item) pushQ(`${item.labelEn}: ${item.rfiQuestionEn}`);
        if (questions.length >= 3) break;
      }
    }
  }

  const lines = [
    '# Pre-Bid RFI Clarification Block (EN)',
    `Project / Tender Reference: ${projectRef}`,
    `Referenced Document / Addendum: ${revision}`,
    '',
    'To the Procuring Entity / General Contractor:',
    'Prior to finalizing our technical submittal and site interface drawings, please clarify the following items in the next tender addendum:',
    '',
    ...questions.map((q, idx) => `${idx + 1}. ${q}`),
  ];

  const attributionLines = collectSafeAttributionLines(input);
  if (attributionLines.length > 0) {
    lines.push(
      '',
      'Reference & Attribution Scope:',
      ...attributionLines,
    );
  }

  return lines.join('\n');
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

export { EVIDENCE_IDENTITIES, evidenceIdentitySchema, D6_SERIES_BOM_GUARD };
