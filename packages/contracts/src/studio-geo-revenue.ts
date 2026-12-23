import { ACTIVE_PACK } from '@aihot/site/pack';
import { CHIPSHOW_CRM_WIN_BASELINE, chipshowOwnedUrlSchema } from './commercial-conversion.ts';
export { CHIPSHOW_CRM_WIN_BASELINE, CHIPSHOW_WAREHOUSE_STOCK_SERIES, type ChipshowWarehouseStockSeries, chipshowOwnedUrlSchema } from './commercial-conversion.ts';
import { geoPageKey } from './geo-url.ts';
export { normalizedGeoUrl } from './geo-url.ts';
import { CHIPSHOW_SITE_CODES, productionSite } from './chipshow-sites.ts';
export * from './chipshow-sites.ts';
import { z } from 'zod';
import { d5GeoTopicIdSchema } from './d6-bridge.ts';

export const AI_CITATION_PLATFORMS = ['chatgpt', 'perplexity', 'google_aio', 'gemini'] as const;
export type AiCitationPlatform = (typeof AI_CITATION_PLATFORMS)[number];

export const AI_CITATION_STATUSES = ['cited', 'mentioned', 'absent', 'unmeasured'] as const;
export type AiCitationStatus = (typeof AI_CITATION_STATUSES)[number];

export const GscAggregationGranularity = z.enum(['page_total', 'query_sample']);
export type GscAggregationGranularity = z.infer<typeof GscAggregationGranularity>;
export const DataOriginTag = z.enum(['production_measured', 'isolated_fixture']);
export type DataOriginTag = z.infer<typeof DataOriginTag>;
export const VersionAttributionMode = z.enum(['single_version', 'mixed_versions']);
export type VersionAttributionMode = z.infer<typeof VersionAttributionMode>;

export const geoWindowSchema = z.object({ windowStart: z.iso.date(), windowEnd: z.iso.date() })
  .strict().refine(w => w.windowEnd >= w.windowStart, 'windowEnd must be on or after windowStart');
export type GeoWindow = z.infer<typeof geoWindowSchema>;

export const geoOutcomesFilter = z.object({
  origin: DataOriginTag.optional(), site: z.enum(CHIPSHOW_SITE_CODES).optional(), canonicalUrl: chipshowOwnedUrlSchema.optional(),
  windowStart: z.iso.date().optional(), windowEnd: z.iso.date().optional(),
}).strict().refine(w => w.windowStart === undefined && w.windowEnd === undefined
  || !!w.windowStart && !!w.windowEnd && w.windowEnd >= w.windowStart, 'Supply a complete ordered window');
export type GeoOutcomesFilter = z.infer<typeof geoOutcomesFilter>;

// Owned URLs are already checked by the field schema. Only packs containing preview domains need this distinction.
const hasPreviewSites = ACTIVE_PACK.slot1Identity.ownedSites.some(s => !productionSite('https://' + s.canonicalHost));
const opaqueId = z.string().trim().min(1).max(120);
export const GscPageClickObservationSchema = geoWindowSchema.safeExtend({
  id: opaqueId.optional(), site: z.enum(CHIPSHOW_SITE_CODES), property: z.string().trim().min(1).max(500),
  canonicalUrl: chipshowOwnedUrlSchema, timezone: z.string().trim().min(1).max(100),
  granularity: GscAggregationGranularity, clicks: z.int().nonnegative(), impressions: z.int().nonnegative().optional(),
  sourceBatch: z.string().trim().min(1).max(200), sourceSystem: z.literal('gsc'),
  origin: DataOriginTag.default('production_measured'), observedAt: z.union([z.iso.date(), z.iso.datetime({offset:true})]),
}).refine(v => v.origin === 'isolated_fixture' || !hasPreviewSites || productionSite(v.canonicalUrl)?.geoKey === v.site, '点击观测须对应本站正式页面');
export type GscPageClickObservation = z.infer<typeof GscPageClickObservationSchema>;

export function sameGscScope(a: GscPageClickObservation, b: GscPageClickObservation) {
  return a.property === b.property && a.timezone === b.timezone;
}

// One site, page and date window. Samples give a timezone but never replace a page total.
export function pageClickEvidence(rows: GscPageClickObservation[]) {
  let latest: GscPageClickObservation | null = null;
  let total: GscPageClickObservation | null = null;
  let conflict = false;
  for (const row of rows) {
    if (!latest || Date.parse(row.observedAt) > Date.parse(latest.observedAt)) latest = row;
    if (row.granularity !== 'page_total') continue;
    if (total && !sameGscScope(total, row)) conflict = true;
    if (!total || Date.parse(row.observedAt) > Date.parse(total.observedAt)) total = row;
  }
  return { total: conflict ? null : total, conflict, timezone: latest?.timezone ?? 'UTC' };
}

export const qualifiedInquiryCommand = geoWindowSchema.safeExtend({
  confirmationId: opaqueId.regex(/^[a-z0-9][a-z0-9_.:-]*$/i, 'Opaque confirmation ID required').optional(), channelEventType: z.literal('sales_confirmed_crm_qualified', {error:'NOT_QUALIFIED_INQUIRY'}),
  inquiryCoverage: z.enum(['unmeasured', 'covered']).optional(), covered: z.boolean().optional(),
  count: z.int().nonnegative().nullable(), origin: DataOriginTag.optional(),
}).refine(c => {
  const covered = c.inquiryCoverage === undefined ? c.covered : c.inquiryCoverage === 'covered';
  return covered !== undefined && (c.covered === undefined || covered === c.covered) && covered === (c.count !== null);
}, 'Declare coverage explicitly and supply a count only for a covered window');

export function normalizedCitationQuery(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function formatQualifiedInquiries(count: number | null): string {
  if (count === null) return '未测';
  return count === 0 ? '0 条（已覆盖核查）' : `${count} 条`;
}

export const AiCitationSnapshotSchema = z.object({
  id: opaqueId.optional(),
  sampleCount: z.int().positive().default(1),
  origin: DataOriginTag.optional(),
  platform: z.enum(AI_CITATION_PLATFORMS),
  query: z.string().trim().min(2).max(240),
  status: z.enum(AI_CITATION_STATUSES),
  citedUrl: z.url().nullable().optional(),
  competitorCited: z.string().trim().max(160).nullable().optional(),
  checkedAt: z.union([z.iso.date(), z.iso.datetime({ offset: true })]),
  notes: z.string().trim().max(400).optional(),
}).strict();
export type AiCitationSnapshot = z.infer<typeof AiCitationSnapshotSchema>;

export const recordAiCitationCheckCommand = AiCitationSnapshotSchema.omit({ id: true }).extend({
  status: AiCitationSnapshotSchema.shape.status.exclude(['unmeasured']),
});
export type RecordAiCitationCheckCommand = z.infer<typeof recordAiCitationCheckCommand>;

const publishableUrl = (v: { origin: DataOriginTag; site: string; publishedUrl: string }) =>
  v.origin === 'isolated_fixture' || !hasPreviewSites || productionSite(v.publishedUrl)?.geoKey === v.site;

const publicationFields = {
  draftId: opaqueId,
  draftVersion: z.int().positive(),
  publishedUrl: chipshowOwnedUrlSchema,
  site: z.enum(CHIPSHOW_SITE_CODES),
  publishedAt: z.iso.date(),
  origin: DataOriginTag.default('production_measured'),
  publishReceiptId: opaqueId.optional(),
  whatsappShortcode: z.string().trim().max(64).nullable().optional(),
  cadHookEnabled: (CHIPSHOW_CRM_WIN_BASELINE ? z.boolean().default(true) : z.literal(false).default(false)),
  targetGeoTopicId: d5GeoTopicIdSchema.nullable().optional(),
  linkedSeries: z.array(z.string().trim().min(1).max(40)).max(8).default([]),
};

export const PublishedGeoOutcomeSchema = z.strictObject({
  id: opaqueId,
  ...publicationFields,
  citations: z.array(AiCitationSnapshotSchema).default([]),
  qualifiedInquiriesCount: z.int().nonnegative().nullable().default(null),
  versionHistory: z.array(z.object({draftVersion:z.int().positive(), publishedAt:z.iso.date(), publishReceiptId:opaqueId.optional()}).strict()).optional(),
  updatedAt: z.iso.datetime({ offset: true }).optional(),
}).refine(publishableUrl, '预部署域名不能登记为已发布官网');
export type PublishedGeoOutcome = z.infer<typeof PublishedGeoOutcomeSchema>;

// Counts, history and citations can be written only by their evidence workflows.
export const upsertPublishedGeoOutcomeCommand = z.strictObject({
  id: opaqueId.optional(),
  ...publicationFields,
  qualifiedInquiriesCount: z.null().optional(),
}).refine(publishableUrl, '预部署域名不能登记为已发布官网')
  .refine(v => !v.linkedSeries.length || v.linkedSeries.every(s => ACTIVE_PACK.slot5Delivery.warehouseStockSeries.includes(s)
    || ACTIVE_PACK.slot5Delivery.canonicalProductSeries.includes(s)), '登记的产品系列不属于本站');
export type UpsertPublishedGeoOutcomeCommand = z.infer<typeof upsertPublishedGeoOutcomeCommand>;

type GeoPageMetrics = {
  googleOrganicClicks: number | null;
  clickObservation: GscPageClickObservation | null;
  clickConflict?: boolean;
  versionAttribution: VersionAttributionMode;
  inquiryCoverage: 'covered' | 'unmeasured';
  confirmationIds: string[];
  publicationState: 'published_verified' | 'draft_unreleased' | 'unverified_registration';
};
export type PublishedGeoOutcomeView = PublishedGeoOutcome & Partial<GeoPageMetrics> & {
  latestApprovedDraftVersion: number | null;
  needsRepublishSync: boolean;
  draftTitleEn: string | null;
  draftTitleZh: string | null;
  platformStatus: Record<AiCitationPlatform, AiCitationStatus>;
};

export type ReconciledGeoOutcome = PublishedGeoOutcomeView & GeoPageMetrics;

export type GeoOutcomesSummary = {
  googleOrganicClicksTotal?: number | null;
  clickConflict?: boolean;
  googleOrganicClicksByPage?: Record<string, number>;
  registeredCount: number;
  versionDriftCount: number;
  citationDistribution: Record<AiCitationStatus, number>;
  citationChecksByStatus?: Record<Exclude<AiCitationStatus,'unmeasured'>,number>;
  citationSampleCount?: number;
  totalCitationChecks: number;
  measuredInquiryPages: number;
  unmeasuredInquiryPages: number;
  qualifiedInquiriesTotal: number | null;
};

export type GeoOutcomesPanel = {
  origin?: DataOriginTag;
  window?: GeoWindow | null;
  availableWindows?: GeoWindow[];
  summary: GeoOutcomesSummary;
  outcomes: ReconciledGeoOutcome[];
  crmBaseline: typeof CHIPSHOW_CRM_WIN_BASELINE;
};
export function summarizeGeoOutcomes(
  outcomes: readonly PublishedGeoOutcomeView[],
): GeoOutcomesSummary {
  const citationDistribution: Record<AiCitationStatus, number> = { cited: 0, mentioned: 0, absent: 0, unmeasured: 0 };
  const citationKeys = new Set<string>();
  const checksByPage = new Map<string,AiCitationSnapshot[]>();
  const citationChecksByStatus = {cited:0, mentioned:0, absent:0};
  let citationSampleCount = 0;
  let totalCitationChecks = 0;
  let versionDriftCount = 0;
  let measuredInquiryPages = 0;
  let unmeasuredInquiryPages = 0;
  let inquirySum = 0;
  const clicksByPage = new Map<string,number>();
  let reference: GscPageClickObservation | undefined;
  let clickConflict = false;
  const inquiryPages = new Map<string,number | null>();

  for (const item of outcomes) {
    if (item.needsRepublishSync) versionDriftCount++;
    const url = geoPageKey(item.publishedUrl);
    for (const check of item.citations) {
      if (check.status === 'unmeasured') continue;
      const key = JSON.stringify([item.site, url, check.platform, normalizedCitationQuery(check.query),
        check.checkedAt, check.status, check.sampleCount]);
      if (citationKeys.has(key)) continue;
      citationKeys.add(key);
      totalCitationChecks++;
      citationChecksByStatus[check.status]++;
      citationSampleCount += check.sampleCount;
    }
    // Legacy reports tracked coverage per registration. Reconciled reports track each canonical page once.
    const page = item.inquiryCoverage === undefined ? item.id : JSON.stringify([item.site, url]);
    const checks = checksByPage.get(page);
    if (checks) checks.push(...item.citations);
    else checksByPage.set(page,[...item.citations]);
    if (item.clickConflict) clickConflict = true;
    const observation = item.clickObservation;
    if (observation?.granularity === 'page_total') {
      reference ??= observation;
      if (!sameGscScope(reference, observation)) clickConflict = true;
      const key = JSON.stringify([item.site, url, observation.windowStart, observation.windowEnd]);
      clicksByPage.set(key, observation.clicks);
    }
    if (!inquiryPages.has(page) || item.qualifiedInquiriesCount !== null) inquiryPages.set(page, item.qualifiedInquiriesCount);
  }
  for (const checks of checksByPage.values()) {
    for (const status of Object.values(latestPlatformCitationStatus(checks))) citationDistribution[status]++;
  }
  for (const count of inquiryPages.values()) {
    if (count === null) unmeasuredInquiryPages++;
    else {
      measuredInquiryPages++;
      inquirySum += count;
    }
  }

  return {
    ...(outcomes.length ? {
      citationChecksByStatus, citationSampleCount,
      ...(clickConflict && { clickConflict: true }),
      googleOrganicClicksTotal: !clickConflict && clicksByPage.size ? [...clicksByPage.values()].reduce((sum, clicks) => sum + clicks, 0) : null,
      googleOrganicClicksByPage: Object.fromEntries(clicksByPage),
    } : {}),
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
  citations: readonly z.input<typeof AiCitationSnapshotSchema>[],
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

export { compareTenderNoticeVersions, noticeDeadlineLabel } from './tender-notice.ts';
export { EVIDENCE_IDENTITIES, evidenceIdentitySchema, D6_SERIES_BOM_GUARD } from './d6-bridge.ts';
export {
  isSafePublicEnglishUrl,
  sanitizePublicEnglish,
  type CommercialConversionCheckId,
  type CommercialConversionCheckKind,
  type MaterialReuseMode,
  type StructuredEvidenceRef,
  type CommercialConversionCheck,
  type D6EvidenceStatus,
  type D6ComplianceSummary,
  type CommercialConversionInput,
  type CommercialConversionReadiness,
  evaluateD6ComplianceSummary,
  evaluateCommercialConversionReadiness,
  type LlmsTxtEntryInput,
  buildLlmsTxtEntry,
  type CadConversionCalloutInput,
  buildCadConversionCalloutEn
} from './commercial-conversion.ts';
export {
  PROJECT_BID_RULES_VERSION,
  PROJECT_JURISDICTIONS,
  type ProjectJurisdiction,
  PROJECT_SCENARIOS,
  type ProjectScenario,
  PROJECT_MOUNTING_TYPES,
  type ProjectMountingType,
  type ProjectRequirementCategory,
  projectCardSchema,
  type ProjectCard,
  type ProjectContextInput,
  type BoundProjectMaterial,
  PROJECT_REQUIREMENT_CATEGORIES,
  projectContextInputSchema,
  boundProjectMaterialSchema,
  type ProjectBidCheckInput,
  type BidEvaluationTier,
  type RequirementApplicability,
  type RequirementEvidenceStatus,
  type RequirementActionBucket,
  type ProjectRequirementEvaluation,
  type ProjectBidGap,
  type ProjectBidCounts,
  type ProjectBidMaterialCheck
} from './project-bid-contract.ts';
export {
  evaluateProjectBidMaterialCheck,
  type BidKitExternalReference,
  type BidKitExportInput,
  buildPreBidChecklistEn,
  buildRfiClarificationBlockEn
} from './project-bid-review.ts';
