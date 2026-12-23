// Single-source, browser-safe contract for multi-industry B2B GEO packs.
// Writable authority lives strictly in packs/<packId>/pack.json; runtime consumes
// the build-projected static module @aihot/site/pack with zero node:* imports.
import { z } from 'zod';

export const PACK_SCHEMA_VERSION = 'aihot-industry-pack/1' as const;

export const packIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/);

export const regexSpecSchema = z.object({
  source: z.string().min(1),
  flags: z.string().regex(/^[dgimsuvy]*$/).default('i'),
}).strict();
export type RegexSpec = z.infer<typeof regexSpecSchema>;

export const packOwnedSiteSchema = z.object({
  releaseKey: z.enum(['GLOBAL', 'US', 'EU']),
  geoKey: z.enum(['global', 'us', 'eu']),
  ownedDomain: z.string().trim().min(3).max(253),
  canonicalHost: z.string().trim().min(3).max(253),
  label: z.string().trim().min(1).max(120),
  marketBasisZh: z.string().trim().max(400).optional(),
}).strict().refine(site => site.releaseKey.toLowerCase() === site.geoKey, 'Publishing and measurement slots disagree');
export type PackOwnedSite = z.infer<typeof packOwnedSiteSchema>;

export const packRedlineRuleSchema = z.object({
  id: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{1,60}$/),
  code: z.enum([
    'PACK_REDLINE_VIOLATION',
    'UNVERIFIED_ABSOLUTE_CLAIM',
    'CROSS_BRAND_CONTAMINATION',
    'PII_LEAKAGE_DETECTED',
    'STRUCTURED_SYNC_DRIFT',
    'ENGINEERING_SIGNOFF_UNVERIFIED',
  ]),
  severity: z.enum(['BLOCK', 'WARN']).default('BLOCK'),
  pattern: z.string().min(1),
  flags: z.string().regex(/^[dgimsuvy]*$/).default('iu'),
  reasonZh: z.string().min(4).max(400),
  rewriteSuggestionZh: z.string().min(4).max(500),
  appliesTo: z.array(z.enum(['editorial', 'geo', 'all'])).min(1).default(['all']),
}).strict();
export type PackRedlineRule = z.infer<typeof packRedlineRuleSchema>;

export const packStructuredEndpointSchema = z.object({
  path: z.string().regex(/^\//),
  label: z.string().min(1).max(120),
  format: z.enum(['json', 'txt']),
  requiredFields: z.array(z.string().min(1)).default([]),
}).strict();

export const packStrategicLaneSchema = z.object({
  key: z.string().min(1).max(60),
  label: z.string().min(2).max(160),
  shortLabel: z.string().min(2).max(80),
  strategy: z.string().min(4).max(500),
  matcherPattern: z.string().default(''),
}).strict();

export const packGeoPersonaSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{1,48}$/),
  nameZh: z.string().min(2).max(80),
  roleLabel: z.string().min(2).max(80),
  regionLabel: z.string().min(2).max(80),
  operatingContextEn: z.string().min(20).max(600),
  budgetAndTariffEn: z.string().min(10).max(300),
  complianceStandards: z.array(z.string().min(2).max(80)).min(1).max(8),
  mandatoryConditions: z.array(z.object({
    id: z.string().min(1).max(60),
    label: z.string().min(2).max(120),
    terms: z.array(z.string().trim().min(1).max(80)).min(1).max(12),
  }).strict()).min(2).max(8),
  fanOutPromptsEn: z.array(z.string().min(10).max(240)).min(2).max(6),
}).strict();

export const cmsQueryPolicySchema = z.object({
  allowedPaths: z.array(z.string().regex(/^\//)).min(1),
  requiredKeys: z.array(z.string().min(1)).min(1),
  uniqueKeys: z.array(z.string().min(1)).default([]),
}).strict();

export const verifiedPrimarySourceSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9._-]{1,80}$/),
  publisher: z.string().trim().min(1).max(120),
  title: z.string().trim().min(4).max(300),
  url: z.url(),
  source_published_at: z.union([
    z.literal('UNKNOWN'),
    z.string().regex(/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2}))?$/),
  ]),
  editorial_verified_at: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})$/),
  http_status: z.literal(200),
  content_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  anchor_quote: z.string().trim().min(8).max(500),
  evidence_scope: z.string().trim().min(10).max(400).optional(),
  topic_tags: z.array(z.string().min(1)).min(1),
  freshness_class: z.enum(['current_news', 'historical_reference', 'evergreen_spec', 'regulatory_standard']),
}).strict();
export type VerifiedPrimarySource = z.infer<typeof verifiedPrimarySourceSchema>;

export const packAiStudioDemoSchema = z.object({
  headlineZh: z.string().min(2).max(160),
  sublineZh: z.string().min(4).max(400),
  stageLabelZh: z.string().min(2).max(80),
  geoBeforeAfter: z.object({
    pageTitle: z.string().min(2).max(200),
    targetUrl: z.string().min(4).max(300),
    beforeSnippet: z.string().trim().min(20).max(1200),
    inquiryPrompt: z.string().trim().min(10).max(300),
    beforeIssues: z.array(z.string().min(2)).min(2).max(6),
    afterHighlights: z.array(z.string().min(2)).min(2).max(6),
    answerFirstSnippet: z.string().min(20).max(1200),
    structuredBlockJson: z.record(z.string(), z.unknown()),
  }).strict(),
  poisonDemoIds: z.array(z.string().regex(/^P-(?:0[1-9]|10)$/)).min(1).max(10),
  svgSpec: z.object({
    id: z.string().min(2).max(80),
    title: z.string().min(2).max(120),
    subtitle: z.string().min(2).max(240),
    metrics: z.array(z.object({
      label: z.string().min(1).max(80),
      value: z.string().min(1).max(80),
      note: z.string().min(1).max(160),
    }).strict()).min(2).max(6),
  }).strict(),
}).strict();

export const industryPackSchema = z.object({
  schemaVersion: z.literal(PACK_SCHEMA_VERSION),
  packId: packIdSchema,
  displayName: z.string().min(2).max(120),
  brandName: z.string().min(1).max(80),
  brandNameUpper: z.string().min(1).max(80),
  brandNameZh: z.string().min(1).max(80),
  industryLabel: z.string().min(2).max(120),
  industryLabelEn: z.string().min(2).max(120),
  subject: z.string().min(1).max(80),
  defaultLocale: z.string().min(2).max(16).default('zh-CN'),

  slot1Identity: z.object({
    organization: z.object({
      name: z.string().min(1).max(120),
      url: z.url(),
      shortSlug: z.string().regex(/^[a-z0-9-]+$/),
      crawlerUserAgent: z.string().min(3).max(120),
      exportPrefix: z.string().regex(/^[a-z0-9-]+$/),
      analyticsFolder: z.string().regex(/^[A-Za-z0-9_-]+$/),
    }).strict(),
    ownedSites: z.array(packOwnedSiteSchema).refine(
      sites => new Set(sites.map(s => s.geoKey)).size === sites.length, 'More than one site in a publishing slot',
    ),
    independentWritingSites: z.array(z.string().min(3)).max(6).default([]),
    primaryPublicationSite: z.string().min(3).nullable(),
    primaryCanonicalOrigin: z.url().nullable(),
    defaultPlaceholderGuideUrl: z.url(),
    defaultBlogBaseUrl: z.url(),
    topicIdPrefix: z.string().regex(/^[A-Z0-9-]+$/),
    topicIdRegex: z.string().min(4),
    workspaceIdentity: z.object({
      workspaceId: z.number().int().positive(),
      workspace: z.string().min(2).max(160),
      brand: z.string().min(1).max(80),
      domain: z.string().min(3).max(160),
      market: z.string().min(1).max(40),
      samplingMarket: z.string().min(1).max(40),
    }).strict(),
    brandThemeHeaderBrand: z.string().min(1).max(80),
    brandFooterWatermark: z.string().min(1).max(80),
    brandEngineeringCredit: z.string().min(2).max(200),
    pdfHeaderText: z.string().min(2).max(160),
    baselineSeedFingerprints: z.object({
      inquiry: z.string().min(4).max(120),
      semrush: z.string().min(4).max(120),
    }).strict(),
    writingPolicyDefaults: z.object({
      policyName: z.string().min(2).max(120),
      defaultRuntimeDir: z.string().min(2).max(240),
    }).strict(),
    writingProfileIds: z.object({
      owned: z.string().min(2).max(120),
      independent: z.string().min(2).max(120),
    }).strict(),
    brandFolderMap: z.object({
      owned: z.string().min(1).max(60),
      independent: z.string().min(1).max(60),
    }).strict(),
    domInjectSelector: z.string().min(2).max(300),
    euNonWwwBlock: z.object({
      pattern: z.string().min(2),
      errorMessage: z.string().min(4),
    }).strict().nullable(),
    canonicalOwnedHttps: z.object({
      pattern: z.string().min(2),
      errorMessage: z.string().min(4),
    }).strict(),
  }).strict(),

  slot2Strategy: z.object({
    l0BrandSoul: z.object({
      positioning: z.string().min(4).max(400),
      differentiators: z.array(z.string().min(2)).min(1).max(8),
      proofBoundary: z.string().min(4).max(500),
    }).strict(),
    l1BuyerPainMap: z.object({
      primaryBuyers: z.array(z.string().min(2)).min(1).max(8),
      searchIaDimensions: z.array(z.string().min(2)).min(1).max(8),
      topBuyerQuestions: z.array(z.string().min(4)).min(1).max(12),
    }).strict(),
    l2EvidenceAndRedlines: z.object({
      zeroPiiRequired: z.boolean().default(true),
      internalBrandLeakPattern: regexSpecSchema,
      independentBrandLeakPattern: regexSpecSchema,
      competitorLeakPattern: regexSpecSchema,
      quarantinedTermsPattern: regexSpecSchema,
      camosSecretPathPattern: regexSpecSchema,
      bomClaimRiskPattern: regexSpecSchema,
      complianceRedlines: z.array(packRedlineRuleSchema).default([]),
      structuredSyncEndpoints: z.array(packStructuredEndpointSchema).default([]),
    }).strict(),
    l3ParameterSlots: z.object({
      productOrServiceLines: z.array(z.string().min(1)).max(16),
      commercialConstraints: z.array(z.string().min(2)).max(12),
      deliveryAndInventoryRules: z.array(z.string().min(2)).max(12),
      certificationMatrix: z.array(z.string().min(2)).max(12),
      visualTemplates: z.array(z.string().min(2)).max(12),
      conversionHooks: z.array(z.string().min(2)).max(12),
    }).strict(),
    strategicLanes: z.array(packStrategicLaneSchema).min(1).max(8),
    defaultGeoPersonas: z.array(packGeoPersonaSchema).min(1).max(8),
    crmBaseline: z.record(z.string(), z.unknown()).nullable(),
    baselineSeedSamples: z.object({
      semrushSeedQuery: z.string().default(''),
      semrushSeedQuestionZh: z.string().default(''),
      semrushTopicQuery: z.string().default(''),
    }).strict().default({ semrushSeedQuery: '', semrushSeedQuestionZh: '', semrushTopicQuery: '' }),
  }).strict(),

  slot3Sources: z.object({
    categories: z.array(z.object({
      key: z.string().min(1).max(60),
      label: z.string().min(1).max(80),
      section: z.string().min(1).max(120),
      description: z.string().min(2).max(300),
    }).strict()).min(1).max(16),
    editorialSourceIds: z.array(z.string().min(1)).max(100),
    editorialVersionSourceIds: z.array(z.string().min(1)).max(40),
    registeredCmsQueryKeys: z.record(z.string(), cmsQueryPolicySchema).default({}),
    verifiedPrimarySources: z.array(verifiedPrimarySourceSchema).max(64).default([]),
    knownVendorBrandsPattern: z.string().min(1),
  }).strict(),

  slot4Editorial: z.object({
    editorialDirection: z.object({
      version: z.string().min(2).max(80),
      publication_site: z.string().min(3).max(120),
      placement: z.string().min(1).max(40),
      public_language: z.string().min(2).max(16),
      review_language: z.string().min(2).max(16),
      directions: z.array(z.string().min(2)).min(1).max(16),
      daily_digest: z.boolean(),
      allow_unconfirmed: z.boolean(),
      canonical_path: z.null(),
      directionTextZh: z.string().min(10),
    }).strict(),
    subjectHintPattern: z.string().min(2),
    subjectHintMissingMessageZh: z.string().min(4),
    recommendationHintZh: z.string().min(4),
    engineeringSignOffPhrase: z.string().min(4),
    engineeringSignOffPattern: z.string().min(4),
    draftPromptContextEn: z.string().min(4),
    briefPromptTitleEn: z.string().min(4),
    briefTemplateTitleEn: z.string().min(4),
    personaRoleplayContextEn: z.string().min(4),
    fluffLeadPattern: z.string().min(4),
    offsiteTopicBriefHeader: z.string().min(2),
    offsiteDisclosureBullet: z.string().min(4),
    llmsTitlePrefix: z.string().min(2),
    llmsDefaultGuideTitle: z.string().min(4),
    llmsDefaultGuideSummary: z.string().min(4),
    auditIdentityTitleZh: z.string().min(2),
    auditOgSiteNameMeta: z.string().min(4),
    auditTitleHeadingPattern: z.string().min(2),
    auditNonBrandParentErrorZh: z.string().min(4),
    auditNonBrandUrlErrorZh: z.string().min(4),
    auditDiscontinuedSkuGuidanceZh: z.string().min(4),
    figureBarCaptionSuffix: z.string().min(2),
    figureBarAltPrefix: z.string().min(2),
    figureGridCreditSuffix: z.string().min(2),
    pitchPageLabel: z.string().min(2),
    socialSiteErrorZh: z.string().min(4),
    liveSentinelSiteErrorEn: z.string().min(4),
    ownedUrlErrorEn: z.string().min(4),
    benchmarkOnlyDetailZh: z.string().min(4),
    stockNotApplicableDetailZh: z.string().min(4),
    bidTeamRoles: z.record(z.string(), z.object({ zh: z.string(), en: z.string() }).strict()).default({}),
    bidNextStepTemplate: z.string().min(4),
    kbSyncLabels: z.record(z.string(), z.string()).default({}),
    controllerVersionCheck: z.object({
      pattern: z.string().min(2),
      errorZh: z.string().min(4),
      portCardLabel: z.string().min(2),
    }).strict(),
    engineeringVisionBadge: z.string().min(1),
    energyBudgetHeading: z.string().min(4).optional(),
    topicMatchers: z.array(z.object({ key: z.string().min(1), pattern: z.string().min(1) }).strict()).default([]),
    handoffInstructionsZh: z.object({
      briefHeading: z.string().min(2),
      draftHeading: z.string().min(2),
      readerAudience: z.string().min(4),
      noBrandContext: z.string().min(4),
      brandBoundaryNote: z.string().min(4),
      noAdoptionNote: z.string().min(4),
      pitchSignOffNote: z.string().min(4),
    }).strict(),
  }).strict(),

  slot5Delivery: z.object({
    deliveryMode: z.enum(['wordpress_matrix', 'static_predeploy', 'website_geo_build', 'universal_sandbox']),
    warehouseStockSeries: z.array(z.string().min(1)).default([]),
    stockSeriesExcludeSuffix: z.record(z.string(), z.string()).default({}),
    canonicalProductSeries: z.array(z.string().min(1)).default([]),
    defaultRoutingQuestionId: z.string().min(2),
    campaigns: z.record(z.string(), z.unknown()).default({}),
    aiStudioDemo: packAiStudioDemoSchema,
  }).strict(),
}).strict();

export type IndustryPack = z.infer<typeof industryPackSchema>;
// Runtime configuration is the parsed manifest, exposed without write access.
type ReadonlyPack<T> = T extends object ? { readonly [K in keyof T]: ReadonlyPack<T[K]> } : T;
export type ActivePackManifest = ReadonlyPack<IndustryPack>;

export function validateIndustryPack(raw: unknown): IndustryPack {
  return industryPackSchema.parse(raw);
}

export type PackRedlineFinding = {
  ruleId: string;
  code: PackRedlineRule['code'];
  severity: 'BLOCK' | 'WARN';
  match: string;
  start: number;
  end: number;
  reasonZh: string;
  rewriteSuggestionZh: string;
};

/** Pure deterministic redline evaluator driven exclusively by the active IndustryPack. */
export function evaluatePackRedlines(
  pack: Pick<ActivePackManifest, 'slot2Strategy'>,
  text: string,
  scope: 'editorial' | 'geo' | 'all' = 'all',
): PackRedlineFinding[] {
  const findings: PackRedlineFinding[] = [];
  for (const rule of pack.slot2Strategy.l2EvidenceAndRedlines.complianceRedlines) {
    if (scope !== 'all' && !rule.appliesTo.includes('all') && !rule.appliesTo.includes(scope)) continue;
    const flags = rule.flags.includes('g') ? rule.flags : `${rule.flags}g`;
    const re = new RegExp(rule.pattern, flags);
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      findings.push({
        ruleId: rule.id,
        code: rule.code,
        severity: rule.severity,
        match: m[0],
        start: m.index,
        end: m.index + m[0].length,
        reasonZh: rule.reasonZh,
        rewriteSuggestionZh: rule.rewriteSuggestionZh,
      });
      if (m[0].length === 0) break;
    }
  }
  return findings;
}
