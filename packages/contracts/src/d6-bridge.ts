import { z } from 'zod';
import {
  commercialBasisSchema,
  D6_SCORING_CALIBRATION,
  routingFallbackReasonSchema,
  routingTierSchema,
  tasteBasisSchema,
} from './editorial-value-score.ts';

export const SCHEMA_SPEC_VERSION = 'SCHEMA-SPEC-v1.0' as const;
export const D6_FIXED_DRIVE_INDEX_FILENAME = 'D6_AIHOT_LATEST_DRIVE_INDEX.json' as const;
export const D6_SERIES_BOM_GUARD = 'application_domain_reference_only_not_bom_claim' as const;

/** Commander SCHEMA-SPEC-v1.0 Ruling 2: Locked 5-tier case-sensitive evidence_identity enum. */
export const EVIDENCE_IDENTITIES = [
  'FIRST_PARTY_MEASURED',
  'SPEC_CATALOG_BOUND',
  'UPSTREAM_SUPPLIER_REF',
  'EXTERNAL_AUTHORITY_REF',
  'BENCHMARK_ONLY',
] as const;
export type EvidenceIdentity = (typeof EVIDENCE_IDENTITIES)[number];
export const evidenceIdentitySchema = z.enum(EVIDENCE_IDENTITIES);

const LEGACY_EVIDENCE_IDENTITY_MAP: Record<string, EvidenceIdentity> = {
  FIRST_PARTY_MEASURED: 'FIRST_PARTY_MEASURED',
  SPEC_CATALOG_BOUND: 'SPEC_CATALOG_BOUND',
  UPSTREAM_SUPPLIER_REF: 'UPSTREAM_SUPPLIER_REF',
  UPSTREAM_COMPONENT: 'UPSTREAM_SUPPLIER_REF',
  EXTERNAL_AUTHORITY_REF: 'EXTERNAL_AUTHORITY_REF',
  REGULATORY_STANDARD_REF: 'EXTERNAL_AUTHORITY_REF',
  INDUSTRY_MEDIA_REF: 'EXTERNAL_AUTHORITY_REF',
  BENCHMARK_ONLY: 'BENCHMARK_ONLY',
  COMPETITOR_PEER_REF: 'BENCHMARK_ONLY',
};

export function normalizeEvidenceIdentity(value: string): EvidenceIdentity {
  const mapped = LEGACY_EVIDENCE_IDENTITY_MAP[value];
  if (!mapped) throw new RangeError(`Unsupported evidence_identity: ${value}`);
  return mapped;
}

export const KB_SUB_DOMAINS = ['D1', 'D2', 'D3', 'D4', 'D5', 'D6'] as const;
export type KbSubDomain = (typeof KB_SUB_DOMAINS)[number];

export const RECORD_STATUSES = ['ACTIVE', 'HOLD', 'NEEDS_FIRST_PARTY_EVIDENCE', 'DEPRECATED'] as const;
export type RecordStatus = (typeof RECORD_STATUSES)[number];

export const MATERIAL_REUSE_MODES = [
  'verbatim_permitted', 'link_and_summary', 'restricted_verify_license', 'benchmark_internal_only',
] as const;
export type MaterialReuseMode = (typeof MATERIAL_REUSE_MODES)[number];

export const VERIFICATION_STATUSES = ['verified_primary', 'verified_secondary', 'archive_only', 'unverified'] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

export const SOURCE_TIERS = ['T1', 'T1_5', 'T2'] as const;
export type SourceTier = (typeof SOURCE_TIERS)[number];

export const D1_CANONICAL_CHIPSHOW_SERIES = [
  'C-Smart',
  'C-Slim',
  'C-Shine Plus',
  'C-Fit',
  'C-Lite Plus',
  'C-Alloy',
] as const;
export type D1ChipshowSeries = (typeof D1_CANONICAL_CHIPSHOW_SERIES)[number];

export const D6_UPSTREAM_INITIAL_CATEGORIES = [
  'driver_ic',
  'led_package',
  'power_supply',
  'control_software',
  'cabinet_process',
] as const;
export const D6_UPSTREAM_EXTENSIBLE_CATEGORIES = [
  ...D6_UPSTREAM_INITIAL_CATEGORIES,
  'optical_glue',
  'steel_structure',
  'thermal_cooling',
] as const;

export const D6_LIFECYCLE_STAGES = [
  'announced',
  'sampling',
  'pilot',
  'mass_production',
  'firmware_release',
  'eol_replacement',
] as const;

export const D6_DOWNSTREAM_SUB_TRACKS = [
  'regulation_tariff',
  'dooh_signage',
  'traffic_vms',
  'rental_xr_stadium',
  'commercial_indoor',
  'market_disclosure',
] as const;

export const D6_REGIONS = ['US', 'EU_UK', 'MEA_LATAM', 'APAC', 'GLOBAL'] as const;

/** The 12 immutable Universal Core Envelope fields locked in SCHEMA-SPEC-v1.0. */
export const UNIVERSAL_CORE_ENVELOPE_FIELDS = [
  'record_id',
  'sub_domain',
  'entity_type',
  'record_status',
  'evidence_identity',
  'verification_status',
  'source_url',
  'published_at',
  'linked_d1_cfg_ids',
  'linked_d1_kb_ids',
  'linked_d5_geo_ids',
  'schema_version',
] as const;

export const d5GeoTopicIdSchema = z.string().regex(/^CS-GEO-\d{3}$/);
export const d1ConfigKeySchema = z.string().regex(/^CFG-[a-f0-9]{12}-T\d{2}$/);
export const d1SeriesSchema = z.enum(D1_CANONICAL_CHIPSHOW_SERIES);
export const extPayloadSchema = z.record(z.string(), z.unknown());

export const universalCoreEnvelopeSchema = z.object({
  record_id: z.string().trim().min(1).max(120),
  sub_domain: z.enum(KB_SUB_DOMAINS),
  entity_type: z.string().trim().min(1).max(80),
  record_status: z.enum(RECORD_STATUSES),
  evidence_identity: evidenceIdentitySchema,
  verification_status: z.enum(VERIFICATION_STATUSES),
  source_url: z.string().trim().min(1).max(2048),
  published_at: z.iso.date().nullable(),
  linked_d1_cfg_ids: z.array(d1ConfigKeySchema).default([]),
  linked_d1_kb_ids: z.array(z.string().trim().min(1).max(80)).default([]),
  linked_d5_geo_ids: z.array(d5GeoTopicIdSchema).default([]),
  schema_version: z.string().trim().min(1).max(40),
  replaced_by: z.string().trim().min(1).max(120).optional(),
  ext_payload: extPayloadSchema.optional(),
});
export type UniversalCoreEnvelope = z.infer<typeof universalCoreEnvelopeSchema>;

export const d6BridgeLinkSchema = z.object({
  evidence_identity: evidenceIdentitySchema,
  linked_d5_geo_ids: z.array(d5GeoTopicIdSchema).max(12).default([]),
  linked_d1_cfg_ids: z.array(d1ConfigKeySchema).max(30).default([]),
  linked_d1_kb_ids: z.array(z.string().trim().min(1).max(80)).max(20).default([]),
  linked_chipshow_series: z.array(d1SeriesSchema).max(6).default([]),
  series_link_scope: z.enum([D6_SERIES_BOM_GUARD, 'unmapped']).default(D6_SERIES_BOM_GUARD),
});

export const d6UpstreamSupplierRecordSchema = universalCoreEnvelopeSchema.extend({
  sub_domain: z.literal('D6'),
  entity_type: z.literal('upstream_spec'),
  evidence_identity: z.literal('UPSTREAM_SUPPLIER_REF'),
  source_url: z.url(),
  vendor: z.string().trim().min(1).max(160),
  category: z.enum(D6_UPSTREAM_EXTENSIBLE_CATEGORIES),
  model_or_version: z.string().trim().min(1).max(200),
  lifecycle_stage: z.enum(D6_LIFECYCLE_STAGES),
  delta_summary_zh: z.string().trim().min(1).max(2000),
  delta_specs_with_conditions: z.union([z.array(z.string().trim().min(1)).min(1), z.string().trim().min(1)]),
  caveats_or_limits: z.string().trim().min(1).max(1000),
  source_tier: z.enum(SOURCE_TIERS),
  news_window_bucket: z.string().trim().min(1).max(60).nullable(),
  impacted_chipshow_lanes: z.array(z.string().trim().min(1)).default([]),
  taste_score: z.int().min(0).max(100),
  commercial_score: z.int().min(0).max(100),
  routing_tier: routingTierSchema,
  routing_fallback_reason: routingFallbackReasonSchema,
  taste_basis: tasteBasisSchema.optional(),
  commercial_basis: commercialBasisSchema.optional(),
  linked_chipshow_series: z.array(d1SeriesSchema).max(6).default([]),
  series_link_scope: z.enum([D6_SERIES_BOM_GUARD, 'unmapped']).default(D6_SERIES_BOM_GUARD),
  calibration_status: z.literal(D6_SCORING_CALIBRATION.calibration_status).default(D6_SCORING_CALIBRATION.calibration_status),
  ext_payload: extPayloadSchema.default({}),
}).refine(
  row => row.published_at !== null || row.news_window_bucket === null,
  { message: 'news_window_bucket must be null when published_at is null', path: ['news_window_bucket'] },
);
export type D6UpstreamSupplierRecord = z.infer<typeof d6UpstreamSupplierRecordSchema>;

export const d6DownstreamAuthorityRecordSchema = universalCoreEnvelopeSchema.extend({
  sub_domain: z.literal('D6'),
  entity_type: z.literal('downstream_reg'),
  evidence_identity: z.literal('EXTERNAL_AUTHORITY_REF'),
  source_url: z.url(),
  sub_track: z.enum(D6_DOWNSTREAM_SUB_TRACKS),
  region: z.enum(D6_REGIONS),
  buyer_roles: z.array(z.string().trim().min(1)).min(1),
  entity_or_authority: z.string().trim().min(1).max(200),
  event_fact_zh: z.string().trim().min(1).max(2000),
  evidence_quote_en: z.string().trim().min(1).max(240),
  procurement_implication_zh: z.string().trim().min(1).max(2000),
  linked_competitor_gap_ids: z.array(z.string().trim().min(1)).default([]),
  source_tier: z.enum(SOURCE_TIERS),
  news_window_bucket: z.string().trim().min(1).max(60).nullable(),
  impacted_chipshow_lanes: z.array(z.string().trim().min(1)).default([]),
  taste_score: z.int().min(0).max(100),
  commercial_score: z.int().min(0).max(100),
  routing_tier: routingTierSchema,
  routing_fallback_reason: routingFallbackReasonSchema,
  taste_basis: tasteBasisSchema.optional(),
  commercial_basis: commercialBasisSchema.optional(),
  linked_chipshow_series: z.array(d1SeriesSchema).max(6).default([]),
  series_link_scope: z.enum([D6_SERIES_BOM_GUARD, 'unmapped']).default(D6_SERIES_BOM_GUARD),
  calibration_status: z.literal(D6_SCORING_CALIBRATION.calibration_status).default(D6_SCORING_CALIBRATION.calibration_status),
  ext_payload: extPayloadSchema.default({}),
}).refine(
  row => row.published_at !== null || row.news_window_bucket === null,
  { message: 'news_window_bucket must be null when published_at is null', path: ['news_window_bucket'] },
);
export type D6DownstreamAuthorityRecord = z.infer<typeof d6DownstreamAuthorityRecordSchema>;

export function buildD6BridgeMetadata(input: {
  evidenceIdentity: EvidenceIdentity | string;
  linkedD5GeoIds?: readonly string[];
  linkedChipshowSeries?: readonly D1ChipshowSeries[];
  linkedD1CfgIds?: readonly string[];
  linkedD1KbIds?: readonly string[];
}) {
  const evidence_identity = normalizeEvidenceIdentity(input.evidenceIdentity);
  const linked_d5_geo_ids = [...new Set(input.linkedD5GeoIds ?? [])].map(id => d5GeoTopicIdSchema.parse(id));
  const linked_chipshow_series = [...new Set(input.linkedChipshowSeries ?? [])].map(s => d1SeriesSchema.parse(s));
  const linked_d1_cfg_ids = [...new Set(input.linkedD1CfgIds ?? [])].map(id => d1ConfigKeySchema.parse(id));
  const linked_d1_kb_ids = [...new Set(input.linkedD1KbIds ?? [])];
  return {
    evidence_identity,
    linked_d5_geo_ids,
    linked_d1_cfg_ids,
    linked_d1_kb_ids,
    linked_chipshow_series,
    series_link_scope: linked_chipshow_series.length || linked_d1_cfg_ids.length ? D6_SERIES_BOM_GUARD : ('unmapped' as const),
  } as const;
}

export function extractUniversalCoreEnvelope(record: UniversalCoreEnvelope): UniversalCoreEnvelope {
  return universalCoreEnvelopeSchema.parse({
    record_id: record.record_id,
    sub_domain: record.sub_domain,
    entity_type: record.entity_type,
    record_status: record.record_status,
    evidence_identity: record.evidence_identity,
    verification_status: record.verification_status,
    source_url: record.source_url,
    published_at: record.published_at,
    linked_d1_cfg_ids: record.linked_d1_cfg_ids,
    linked_d1_kb_ids: record.linked_d1_kb_ids,
    linked_d5_geo_ids: record.linked_d5_geo_ids,
    schema_version: record.schema_version,
    ...(record.replaced_by ? { replaced_by: record.replaced_by } : {}),
    ...(record.ext_payload ? { ext_payload: record.ext_payload } : {}),
  });
}
