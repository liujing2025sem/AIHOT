import { z } from 'zod';
import {
  D6_REGIONS,
  D6_SERIES_BOM_GUARD,
  EVIDENCE_IDENTITIES,
  VERIFICATION_STATUSES,
  evidenceIdentitySchema,
  type EvidenceIdentity,
  type VerificationStatus,
} from './d6-bridge.ts';

export const SOURCE_CATALOG_SCHEMA_VERSION = 'source-catalog/1.0' as const;

export const CATALOG_REGIONS = ['EU', 'NA', 'GLOBAL'] as const;
export type CatalogRegion = (typeof CATALOG_REGIONS)[number];
export const catalogRegionSchema = z.enum(CATALOG_REGIONS);

export const CUSTOMER_COLUMNS = ['项目机会', '采购与选型', '经营与维护'] as const;
export type CustomerColumn = (typeof CUSTOMER_COLUMNS)[number];
export const customerColumnSchema = z.enum(CUSTOMER_COLUMNS);

export const PROCUREMENT_STAGES = [
  '规划',
  '竞争采购',
  '拟授标',
  '已订约',
  '履约',
  '关闭',
  '未知',
] as const;
export type ProcurementStage = (typeof PROCUREMENT_STAGES)[number];
export const procurementStageSchema = z.enum(PROCUREMENT_STAGES);

export const NOTICE_VERSION_RELATIONS = [
  '原公告',
  '补遗',
  '替代',
  '修订',
  '未知',
] as const;
export type NoticeVersionRelation = (typeof NOTICE_VERSION_RELATIONS)[number];
export const noticeVersionRelationSchema = z.enum(NOTICE_VERSION_RELATIONS);

export const AMOUNT_TYPES = [
  '预算',
  '估算',
  '框架上限',
  '授标金额',
  '合同变更',
  '未公开',
  '未知',
] as const;
export type AmountType = (typeof AMOUNT_TYPES)[number];
export const amountTypeSchema = z.enum(AMOUNT_TYPES);

export const PARTICIPATION_PATHS = [
  '直接投标',
  '协助当地集成商',
  '对中标方供货',
  '仅作内容参考',
  '待核实',
] as const;
export type ParticipationPath = (typeof PARTICIPATION_PATHS)[number];
export const participationPathSchema = z.enum(PARTICIPATION_PATHS);

export const REUSE_MODES = [
  'link_and_original_summary',
  'public_notice_attribution',
  'standard_link_only_no_mirror',
  'member_or_paywall_no_mirror',
  'own_site_reference',
] as const;
export type ReuseMode = (typeof REUSE_MODES)[number];
export const reuseModeSchema = z.enum(REUSE_MODES);

export const COMPETITOR_CATEGORIES = [
  '重点竞品',
  '补充竞品',
  '国际方案参考',
  '原库补全竞品',
] as const;

export const UPSTREAM_CATEGORIES = ['上游技术'] as const;
export const OWNED_CATEGORIES = ['自有网站'] as const;

export const EXTERNAL_AUTHORITY_CATEGORIES = [
  '行业媒体',
  '下游市场',
  '官方数据',
  '搜索发现',
  '欧洲采购',
  '北美采购',
  '授标与支出',
  '客户经营',
  '工程标准',
  '预算与立项',
  '贸易与进口',
] as const;

export const CATALOG_CATEGORIES = [
  ...COMPETITOR_CATEGORIES,
  ...UPSTREAM_CATEGORIES,
  ...OWNED_CATEGORIES,
  ...EXTERNAL_AUTHORITY_CATEGORIES,
] as const;
export type CatalogCategory = (typeof CATALOG_CATEGORIES)[number];
export const catalogCategorySchema = z.enum(CATALOG_CATEGORIES);

export const BUSINESS_SOURCE_SUBGROUPS = ['eu_tender', 'na_tender', 'commercial_intel'] as const;
export type BusinessSourceSubGroup = (typeof BUSINESS_SOURCE_SUBGROUPS)[number];
export const businessSourceSubGroupSchema = z.enum(BUSINESS_SOURCE_SUBGROUPS);

export const CATALOG_ENTRY_KINDS = ['site', 'business_source', 'procurement_example'] as const;
export type CatalogEntryKind = (typeof CATALOG_ENTRY_KINDS)[number];
export const catalogEntryKindSchema = z.enum(CATALOG_ENTRY_KINDS);

export const CATALOG_VIEW_TABS = ['sites', 'tenders'] as const;
export type CatalogViewTab = (typeof CATALOG_VIEW_TABS)[number];

export const httpUrlSchema = z
  .url()
  .max(2048)
  .refine((value) => /^https?:\/\//i.test(value), {
    message: 'Only http(s) URLs are allowed in source catalog entries',
  });

const catalogKeySchema = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/, 'Invalid catalog key format');

export const licenseAttributionSchema = z
  .object({
    required: z.boolean(),
    reuseMode: reuseModeSchema,
    note: z.string().trim().min(1).max(600),
    sourceUrl: httpUrlSchema,
  })
  .strict();
export type LicenseAttribution = z.infer<typeof licenseAttributionSchema>;

/**
 * Deterministic mapping from catalog category to the locked 5-tier SCHEMA-SPEC-v1.0
 * evidence_identity enum. Never infers FIRST_PARTY_MEASURED from tier === 'T1'
 * or owned website status.
 */
export function resolveCatalogEvidenceIdentity(category: CatalogCategory): Exclude<EvidenceIdentity, 'FIRST_PARTY_MEASURED'> {
  if ((COMPETITOR_CATEGORIES as readonly string[]).includes(category)) return 'BENCHMARK_ONLY';
  if ((UPSTREAM_CATEGORIES as readonly string[]).includes(category)) return 'UPSTREAM_SUPPLIER_REF';
  if ((OWNED_CATEGORIES as readonly string[]).includes(category)) return 'SPEC_CATALOG_BOUND';
  return 'EXTERNAL_AUTHORITY_REF';
}

/**
 * Explicitly blocks legacy crawl-tier inference (`tier === 'T1' => first_party=true`).
 * Catalog discovery entries never grant FIRST_PARTY_MEASURED status regardless of tier.
 */
export function inferCatalogFirstPartyClaim(_input: {
  tier?: string | null;
  evidenceIdentity: EvidenceIdentity;
}): false {
  return false;
}

export function resolveCatalogBomGuard(
  evidenceIdentity: EvidenceIdentity,
): typeof D6_SERIES_BOM_GUARD | null {
  return evidenceIdentity === 'UPSTREAM_SUPPLIER_REF' ? D6_SERIES_BOM_GUARD : null;
}

/**
 * Maps native procurement regime + notice type into separated stage & notice-version semantics.
 * Preserves UK Procurement Act 2023 distinction: Contract Award Notice = 拟授标 (standstill),
 * Contract Details Notice = 已订约; TED Change = 修订; TED Result preserves unawarded closures.
 */
export function classifyProcurementNoticeStage(input: {
  regime: string;
  nativeNoticeType: string;
  isExpired?: boolean;
  isUnawarded?: boolean;
  hasAddenda?: boolean;
  supersedesPrior?: boolean;
}): {
  procurementStage: ProcurementStage;
  noticeVersionRelation: NoticeVersionRelation;
  note: string;
} {
  const regime = input.regime.toLowerCase();
  const type = input.nativeNoticeType.toLowerCase();

  const noticeVersionRelation: NoticeVersionRelation = input.supersedesPrior
    ? '替代'
    : /\b(change|modification|corrigendum)\b|变更|修订/i.test(type)
      ? '修订'
      : input.hasAddenda || /\baddend(?:um|a)\b|补遗/i.test(type)
        ? '补遗'
        : '原公告';

  if (/\b(uk|find a tender|procurement act)\b|英国/i.test(regime)) {
    if (/contract details notice/i.test(type)) {
      return {
        procurementStage: '已订约',
        noticeVersionRelation,
        note: 'UK Procurement Act 2023 Contract Details Notice 表示合同已正式订约。',
      };
    }
    if (/contract award notice/i.test(type)) {
      return {
        procurementStage: '拟授标',
        noticeVersionRelation,
        note: 'UK Procurement Act 2023 Contract Award Notice 表示拟签约并涉及 standstill，尚不等同于已订约。',
      };
    }
  }

  if (/\bted\b|eu\b|欧盟/i.test(regime)) {
    if (/\bchange\b|modification/i.test(type)) {
      return {
        procurementStage: input.isExpired ? '关闭' : '履约',
        noticeVersionRelation: '修订',
        note: 'TED Change / Contract modification 可修改任意表单或已签合同，需回读原公告链。',
      };
    }
    if (/\bresult\b/i.test(type)) {
      if (input.isUnawarded) {
        return {
          procurementStage: '关闭',
          noticeVersionRelation,
          note: 'TED Result 保留未授标/流标原生结果，不误判为已订约。',
        };
      }
      return {
        procurementStage: '已订约',
        noticeVersionRelation,
        note: 'TED Result 通常在签约后发布，需按标段核对实际授标结果。',
      };
    }
  }

  if (/notice of intent|direct award|拟直接授标/i.test(type)) {
    return {
      procurementStage: '拟授标',
      noticeVersionRelation,
      note: '拟直接授标意向（NOI）不等同于已完成签约，后续实际授标仍须单独核实。',
    };
  }

  if (/prior information|pipeline|market engagement|规划|预公告/i.test(type)) {
    return {
      procurementStage: '规划',
      noticeVersionRelation,
      note: '前期市场咨询或立项规划公告，尚未进入正式竞标。',
    };
  }

  if (/award|contract signed|已授标/i.test(type)) {
    return {
      procurementStage: '已订约',
      noticeVersionRelation,
      note: '已公布授标/签约记录，需核对标段与变更记录。',
    };
  }

  if (/invitation to bid|request for proposal|rfp|rfq|itb|contract notice|avis de march/i.test(type)) {
    return {
      procurementStage: input.isExpired ? '关闭' : '竞争采购',
      noticeVersionRelation,
      note: input.isExpired
        ? '原公告投标截止时间已过，后续授标或延期状态待核实。'
        : '处于竞争采购阶段，请以原平台最新补遗与原始时区截止时间为准。',
    };
  }

  return {
    procurementStage: input.isExpired ? '关闭' : '未知',
    noticeVersionRelation,
    note: '未识别到明确采购阶段，保持保守状态待人工核实。',
  };
}

export const sourceCatalogWebsiteSchema = z
  .object({
    key: catalogKeySchema,
    name: z.string().trim().min(1).max(200),
    category: catalogCategorySchema,
    region: catalogRegionSchema,
    d6Region: z.enum(D6_REGIONS),
    jurisdiction: z.string().trim().min(1).max(160),
    customerColumn: customerColumnSchema,
    homeUrl: httpUrlSchema,
    entryUrl: httpUrlSchema.nullable(),
    purpose: z.string().trim().min(1).max(400),
    note: z.string().trim().max(600),
    origin: z.string().trim().min(1).max(160),
    verificationNote: z.string().trim().min(1).max(400),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    lastVerifiedAt: z.iso.date(),
    evidenceIdentity: evidenceIdentitySchema,
    bomGuard: z.literal(D6_SERIES_BOM_GUARD).nullable(),
    crawlLinked: z.boolean(),
    crawlSourceIds: z.array(z.string().trim().min(1).max(100)).max(20),
    hasBusinessProfile: z.boolean(),
    licenseAttribution: licenseAttributionSchema,
  })
  .strict()
  .superRefine((site, ctx) => {
    const expectedIdentity = resolveCatalogEvidenceIdentity(site.category);
    if (site.evidenceIdentity !== expectedIdentity) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceIdentity'],
        message: `Category "${site.category}" requires evidenceIdentity="${expectedIdentity}", got "${site.evidenceIdentity}"`,
      });
    }
    if (site.evidenceIdentity === 'FIRST_PARTY_MEASURED') {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceIdentity'],
        message: 'Catalog websites may never claim FIRST_PARTY_MEASURED',
      });
    }
    const expectedBomGuard = resolveCatalogBomGuard(site.evidenceIdentity);
    if (site.bomGuard !== expectedBomGuard) {
      ctx.addIssue({
        code: 'custom',
        path: ['bomGuard'],
        message: `evidenceIdentity="${site.evidenceIdentity}" requires bomGuard=${String(expectedBomGuard)}`,
      });
    }
  });
export type SourceCatalogWebsite = z.infer<typeof sourceCatalogWebsiteSchema>;

export const sourceCatalogBusinessSourceSchema = z
  .object({
    key: catalogKeySchema,
    name: z.string().trim().min(1).max(200),
    category: catalogCategorySchema,
    subGroup: businessSourceSubGroupSchema,
    region: catalogRegionSchema,
    d6Region: z.enum(D6_REGIONS),
    jurisdiction: z.string().trim().min(1).max(200),
    customerColumn: customerColumnSchema,
    homeUrl: httpUrlSchema,
    entryUrl: httpUrlSchema,
    authority: z.string().trim().min(1).max(240),
    sourceRole: z.string().trim().min(1).max(320),
    coverageScope: z.string().trim().min(1).max(320),
    audience: z.string().trim().min(1).max(240),
    decision: z.string().trim().min(1).max(400),
    contentIdea: z.string().trim().min(1).max(600),
    accessNote: z.string().trim().min(1).max(500),
    monitoringCadence: z.string().trim().min(1).max(300),
    priority: z.string().trim().min(1).max(60),
    verificationNote: z.string().trim().min(1).max(400),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    lastVerifiedAt: z.iso.date(),
    evidenceIdentity: z.literal('EXTERNAL_AUTHORITY_REF'),
    noticeSemanticsNote: z.string().trim().max(400).nullable(),
    licenseAttribution: licenseAttributionSchema,
  })
  .strict();
export type SourceCatalogBusinessSource = z.infer<typeof sourceCatalogBusinessSourceSchema>;

export const procurementExampleSchema = z
  .object({
    key: catalogKeySchema,
    title: z.string().trim().min(1).max(260),
    buyerBriefEn: z.object({ project: z.string().min(1), scope: z.string().min(1), addenda: z.string().min(1) }).strict().optional(),
    buyer: z.string().trim().min(1).max(200),
    region: catalogRegionSchema,
    d6Region: z.enum(D6_REGIONS),
    jurisdiction: z.string().trim().min(1).max(160),
    sourcePortalKey: catalogKeySchema,
    sourceId: z.string().trim().min(1).max(160),
    procurementStage: procurementStageSchema,
    noticeVersionRelation: noticeVersionRelationSchema,
    customerColumn: customerColumnSchema,
    nativeNoticeType: z.string().trim().min(1).max(200),
    procurementRegime: z.string().trim().min(1).max(200),
    procedureOrLot: z.string().trim().min(1).max(240),
    publishedAtRaw: z.string().trim().min(1).max(120),
    deadline: z.string().trim().min(1).max(160),
    deadlineIso: z.string().trim().min(1).max(64).nullable(),
    timezone: z.string().trim().min(1).max(120),
    lastVerifiedAt: z.iso.date(),
    activeOpportunity: z.boolean(),
    statusShort: z.string().trim().min(1).max(60),
    statusDetail: z.string().trim().min(1).max(400),
    amendmentNote: z.string().trim().max(400).nullable(),
    amountRaw: z.string().trim().min(1).max(200),
    amountType: amountTypeSchema,
    scope: z.string().trim().min(1).max(500),
    technologyClass: z.string().trim().min(1).max(160),
    customerUse: z.string().trim().min(1).max(500),
    editorialGuardrail: z.string().trim().min(1).max(400),
    participationPath: participationPathSchema,
    accessNote: z.string().trim().min(1).max(400),
    sourceUrl: httpUrlSchema,
    documentUrl: httpUrlSchema.nullable(),
    relatedNoticeUrls: z.array(httpUrlSchema).max(10),
    evidenceIdentity: z.literal('EXTERNAL_AUTHORITY_REF'),
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    licenseAttribution: licenseAttributionSchema,
  })
  .strict();
export type ProcurementExample = z.infer<typeof procurementExampleSchema>;

export const sourceCatalogContentPlanSchema = z
  .object({
    id: z.string().trim().min(1).max(40),
    customerColumn: customerColumnSchema,
    priority: z.string().trim().min(1).max(40),
    audience: z.string().trim().min(1).max(200),
    customerQuestion: z.string().trim().min(1).max(300),
    title: z.string().trim().min(1).max(240),
    deliverable: z.string().trim().min(1).max(500),
    sourceKeys: z.array(catalogKeySchema).min(1).max(20),
    cadence: z.string().trim().min(1).max(200),
  })
  .strict();
export type SourceCatalogContentPlan = z.infer<typeof sourceCatalogContentPlanSchema>;

export const sourceCatalogFileSchema = z
  .object({
    schema: z.literal(SOURCE_CATALOG_SCHEMA_VERSION),
    asOfLocal: z.iso.date(),
    timezone: z.string().trim().min(1).max(80),
    scope: z.string().trim().min(1).max(300),
    websites: z.array(sourceCatalogWebsiteSchema).min(1),
    businessSources: z.array(sourceCatalogBusinessSourceSchema).min(1),
    procurementExamples: z.array(procurementExampleSchema).min(1),
    contentPlans: z.array(sourceCatalogContentPlanSchema).default([]),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    const websiteKeys = new Set<string>();
    for (const [index, site] of catalog.websites.entries()) {
      if (websiteKeys.has(site.key)) {
        ctx.addIssue({ code: 'custom', path: ['websites', index, 'key'], message: `Duplicate website key: ${site.key}` });
      }
      websiteKeys.add(site.key);
    }
    const businessKeys = new Set<string>();
    for (const [index, bs] of catalog.businessSources.entries()) {
      if (businessKeys.has(bs.key)) {
        ctx.addIssue({ code: 'custom', path: ['businessSources', index, 'key'], message: `Duplicate business source key: ${bs.key}` });
      }
      businessKeys.add(bs.key);
      if (!websiteKeys.has(bs.key)) {
        ctx.addIssue({ code: 'custom', path: ['businessSources', index, 'key'], message: `Business source key missing from websites: ${bs.key}` });
      }
    }
    const exampleKeys = new Set<string>();
    for (const [index, ex] of catalog.procurementExamples.entries()) {
      if (exampleKeys.has(ex.key)) {
        ctx.addIssue({ code: 'custom', path: ['procurementExamples', index, 'key'], message: `Duplicate procurement example key: ${ex.key}` });
      }
      exampleKeys.add(ex.key);
      if (!websiteKeys.has(ex.sourcePortalKey)) {
        ctx.addIssue({
          code: 'custom',
          path: ['procurementExamples', index, 'sourcePortalKey'],
          message: `Procurement example sourcePortalKey missing from websites: ${ex.sourcePortalKey}`,
        });
      }
    }
  });
export type SourceCatalogFile = z.infer<typeof sourceCatalogFileSchema>;

/**
 * Structured provenance reference persisted on local recommendation candidates
 * (`studio_recommendations.document.catalog_refs`), adopted `studio_tasks.request.editorial_plan.catalog_refs`,
 * and handoff exports. Never upgrades identity to FIRST_PARTY_MEASURED.
 */
export const catalogRefSchema = z
  .object({
    kind: catalogEntryKindSchema,
    key: catalogKeySchema,
    title: z.string().trim().min(1).max(300),
    sourceUrl: httpUrlSchema,
    evidenceIdentity: evidenceIdentitySchema,
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    bomGuard: z.literal(D6_SERIES_BOM_GUARD).nullable().optional(),
    region: catalogRegionSchema.optional(),
    jurisdiction: z.string().trim().max(200).optional(),
    buyer: z.string().trim().max(240).optional(),
    nativeNoticeType: z.string().trim().max(200).optional(),
    procedureOrLot: z.string().trim().max(240).optional(),
    procurementStage: procurementStageSchema.nullable(),
    noticeVersionRelation: noticeVersionRelationSchema.nullable(),
    customerColumn: customerColumnSchema,
    deadline: z.string().trim().max(200).nullable(),
    timezone: z.string().trim().max(120).nullable(),
    amountType: amountTypeSchema.nullable().optional(),
    addendumVersion: z.string().trim().max(120).nullable().optional(),
    addendumPublishedAt: z.iso.date().nullable().optional(),
    amendmentNote: z.string().trim().max(400).nullable().optional(),
    editorialGuardrail: z.string().trim().max(400).nullable().optional(),
    lastVerifiedAt: z.iso.date(),
    licenseAttribution: licenseAttributionSchema,
  })
  .strict()
  .superRefine((ref, ctx) => {
    if (ref.evidenceIdentity === 'FIRST_PARTY_MEASURED') {
      ctx.addIssue({
        code: 'custom',
        path: ['evidenceIdentity'],
        message: 'catalog_refs cannot claim FIRST_PARTY_MEASURED',
      });
    }
    if (ref.evidenceIdentity === 'UPSTREAM_SUPPLIER_REF' && ref.bomGuard !== D6_SERIES_BOM_GUARD) {
      ctx.addIssue({
        code: 'custom',
        path: ['bomGuard'],
        message: `UPSTREAM_SUPPLIER_REF catalog_ref must carry bomGuard="${D6_SERIES_BOM_GUARD}"`,
      });
    }
  });
export type CatalogRef = z.infer<typeof catalogRefSchema>;

export const sourceCatalogQuerySchema = z
  .object({
    q: z.string().trim().max(200).optional(),
    region: catalogRegionSchema.optional(),
    category: catalogCategorySchema.optional(),
    customerColumn: customerColumnSchema.optional(),
    stage: procurementStageSchema.optional(),
    verificationStatus: z.enum(VERIFICATION_STATUSES).optional(),
    tab: z.enum(CATALOG_VIEW_TABS).optional(),
  })
  .strict();
export type SourceCatalogQuery = z.infer<typeof sourceCatalogQuerySchema>;

export const promoteCatalogInputSchema = z
  .object({
    kind: catalogEntryKindSchema,
    key: catalogKeySchema,
    note: z.string().trim().max(500).optional(),
  })
  .strict();
export type PromoteCatalogInput = z.infer<typeof promoteCatalogInputSchema>;

export interface SourceCatalogSummary {
  totalWebsites: number;
  filteredWebsites: number;
  totalBusinessSources: number;
  filteredBusinessSources: number;
  euTenderPortals: number;
  naTenderPortals: number;
  commercialIntelSources: number;
  totalProcurementExamples: number;
  filteredProcurementExamples: number;
  activeProcurementExamples: number;
  competitorWebsites: number;
  upstreamWebsites: number;
  crawlLinkedWebsites: number;
  byRegion: Record<CatalogRegion, number>;
  byCustomerColumn: Record<CustomerColumn, number>;
  byEvidenceIdentity: Record<EvidenceIdentity, number>;
  byCategory: Record<string, number>;
}

export interface SourceCatalogResponse {
  schema: typeof SOURCE_CATALOG_SCHEMA_VERSION;
  asOfLocal: string;
  timezone: string;
  readOnly: true;
  outboundNetworkCalls: 0;
  filters: {
    q: string;
    region: CatalogRegion | '';
    category: CatalogCategory | '';
    customerColumn: CustomerColumn | '';
    stage: ProcurementStage | '';
    verificationStatus: VerificationStatus | '';
    tab: CatalogViewTab;
  };
  categories: CatalogCategory[];
  summary: SourceCatalogSummary;
  websites: SourceCatalogWebsite[];
  businessSources: SourceCatalogBusinessSource[];
  procurementExamples: ProcurementExample[];
  contentPlans: SourceCatalogContentPlan[];
}

export interface PromoteCatalogResponse {
  id: string;
  input_key: string;
  question_id: null;
  status: string;
  task_id: string | null;
  created: boolean;
  origin: 'catalog';
  title: string;
  catalog_refs: CatalogRef[];
}

export { D6_SERIES_BOM_GUARD, EVIDENCE_IDENTITIES, VERIFICATION_STATUSES };
