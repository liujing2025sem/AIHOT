import { z } from 'zod';
import { checkState, checkWrite, geoId, geoSite, ruleIds } from './geo-v4.ts';

const count = z.int().nonnegative();
const share = z.number().min(0).max(1).nullable();
const instant = z.iso.datetime({ offset: true });
const url = z.httpUrl({ abort: true }).max(2048);
const strings = z.array(z.string());
export const geoLocale = z.string().regex(/^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i);
const observationKey = { conceptId: geoId, engineId: geoId, prompt: z.string() };
const placement = {
  domain: z.hostname(), channel: z.string(), action: z.string(), citationCount: count, engines: strings,
};
const citation = z.strictObject({
  ...observationKey, position: z.int().positive(), url, factId: geoId.optional(), quote: z.string().optional(),
  answerExcerpt: z.string(),
});
export const citationRadarResponse = z.strictObject({
  site: geoSite, runId: geoId, asOf: instant, awaitingAnswers: z.boolean(), ncAnswers: count, totalCitations: count,
  sourceBreakdown: z.strictObject({
    firstPartyChipshow: share, competitor: share, brandSeededOffsite: share, independentAuthority: share,
  }),
  firstPartyBySite: z.strictObject({ global: count, us: count, eu: count }),
  competitorCitations: z.array(z.strictObject({ name: z.string(), count, urls: z.array(url) })),
  engineBreakdown: z.array(z.strictObject({
    engineId: geoId, plannedSlots: count, observedSlots: count, missingSlots: count, ncObserved: count,
    totalCitations: count, domains: z.array(z.strictObject({ domain: z.hostname(), count, share })),
  })),
  domains: z.array(z.strictObject({
    ...placement, engineCount: count, promptCount: count, share, citations: z.array(citation),
    sourceClass: z.enum(['brand_seeded_offsite', 'independent_authority']),
  })),
  gapPrompts: z.array(z.strictObject({ ...observationKey, competitors: strings })),
  seedingTargets: z.array(z.strictObject({ ...placement, rank: count, day: z.int().min(1).max(7), backlink: url })),
  markdownBrief: z.string(),
});
export type CitationRadarResponse = z.infer<typeof citationRadarResponse>;

const ruleId = z.enum(ruleIds);
const decision = z.enum(['adopt', 'ignore']);
export const remediationDecisionWrite = z.strictObject({ contentHash: z.hash('sha256'), ruleId, decision });
export type RemediationDecisionWrite = z.infer<typeof remediationDecisionWrite>;
const packet = z.strictObject({
  ruleId, priority: z.enum(['P0', 'P1', 'P2']), category: z.string(), techKeyPoints: strings,
  currentState: z.string(), fixCodeSnippet: z.string(), deploymentVerification: strings,
});
export const auditRemediationResponse = z.strictObject({
  site: geoSite, auditId: geoId, targetUrl: url, contentHash: z.hash('sha256'),
  packets: z.array(packet.extend({ decision: decision.nullable() })), markdown: z.string(),
});
export type AuditRemediationResponse = z.infer<typeof auditRemediationResponse>;
export const gscPreflightWrite = z.strictObject({
  targetUrl: url, html: z.string().min(1).max(2097152), locale: geoLocale.default('en'),
  isVmsTopic: z.boolean().default(false), baselineBodyHtml: z.string().max(2097152).optional(),
});
export type GscPreflightWrite = z.infer<typeof gscPreflightWrite>;
const blocker = z.strictObject({
  code: z.enum(['DATASET_LICENSE_INVALID', 'JSON_LD_SYNTAX_INVALID', 'VIDEO_UPLOAD_DATE_TIMEZONE',
    'VIDEO_DURATION_FRACTIONAL_OR_INVALID', 'VIDEO_BODY_ORPHAN', 'IMAGE_OBJECT_LICENSE_MISSING',
    'HEAD_MARKDOWN_ALTERNATE_TRAP', 'RESERVED_WP_PAGE_QUERY_TRAP', 'CORE_PRODUCT_DOM_MUTATION',
    'DISCONTINUED_OR_RETIRED_SKU', 'CROSS_MARKET_OR_STANDARD_LEAK']),
  priority: z.literal('P0'), ruleId, symptom: z.string(), evidence: z.string(), repair: z.string(), acceptance: z.string(),
});
export const gscPreflightResponse = z.strictObject({
  site: geoSite, targetUrl: url, status: z.enum(['PASS', 'FAIL']), blockers: z.array(blocker), packets: z.array(packet),
});
export type GscPreflightResponse = z.infer<typeof gscPreflightResponse>;

const copy = z.string().trim().min(1).max(32000);
const languageLink = z.strictObject({ lang: z.union([geoLocale, z.literal('x-default')]), url });
export const rewritePreviewWrite = checkWrite.extend({
  source: copy, candidate: copy, locale: geoLocale.default('en'), sourceLocale: geoLocale.default('en'),
  title: copy.optional(), hero: copy.optional(), factIds: z.array(geoId).max(150).default([]),
  bindings: checkWrite.shape.bindings.default([]), assets: checkWrite.shape.assets.default([]),
  canonicalUrl: url.optional(), hreflang: z.array(languageLink).max(64).default([]),
  query: z.string().trim().min(1).max(1200).optional(), impressions: z.int().positive().optional(), clicks: count.optional(),
});
export type RewritePreviewWrite = z.infer<typeof rewritePreviewWrite>;
const line = z.int().positive().nullable();
export const rewritePreviewResponse = z.strictObject({
  site: geoSite, mode: checkWrite.shape.mode, locale: geoLocale,
  paragraphs: z.array(z.strictObject({
    index: count, sourceLine: line, candidateLine: line, sourceText: z.string(), candidateText: z.string(),
    changed: z.boolean(), boundFactIds: strings, status: z.enum(['CHANGED', 'UNCHANGED', 'ADDED', 'REMOVED', 'PENDING_PM', 'FAIL']),
  })),
  policy: z.strictObject({
    checks: z.array(z.strictObject({ title: z.string(), state: checkState, detail: z.string() })),
    issues: strings, pending: strings, status: z.string(),
  }),
  eeat: z.strictObject({
    passed: z.boolean(), issues: z.array(z.strictObject({ code: z.string(), field: z.string(), detail: z.string() })),
    boundFactIds: strings,
  }),
  plan: z.strictObject({
    mode: z.enum(['GEO_BRAND_PURIFY', 'FAITHFUL_LOCALE_REFRESH']), checkMode: checkWrite.shape.mode,
    site: geoSite, locale: geoLocale, canonicalUrl: url, hreflang: z.array(languageLink),
    query: z.string().optional(), impressions: count.optional(), clicks: count.optional(), ctr: share.optional(),
    sourceLocale: geoLocale.optional(), preserve: strings, steps: strings,
  }).nullable(),
  exports: z.strictObject({ markdown: z.string(), html: z.string(), docxBase64: z.base64() }),
});
export type RewritePreviewResponse = z.infer<typeof rewritePreviewResponse>;

export const channel = z.enum(['official_site', 'linkedin', 'youtube', 'reddit', 'github', 'medium', 'trade_press']);
export const pageUrl = url.refine(raw => {
  const u = new URL(raw);
  return u.protocol === 'https:' && !u.username && !u.password && !u.port;
}, 'A public HTTPS URL without credentials is required');
export const channelEntry = z.strictObject({
  channel, url: pageUrl, backlink: pageUrl, publishedAt: z.iso.date(), source: z.string().trim().min(1).max(64).optional(),
});
const parent = { canonicalUrl: pageUrl, draftId: geoId, draftVersion: z.int().positive() };
export const channelRegistryWrite = z.strictObject({ ...parent, entries: z.array(channelEntry).min(1).max(100) });
export const channelWithdrawWrite = z.strictObject({ reason: z.string().trim().min(1).max(300).optional() });
export type ChannelRegistryWrite = z.infer<typeof channelRegistryWrite>;
export type ChannelWithdrawWrite = z.infer<typeof channelWithdrawWrite>;
export const storedChannel = channelEntry.extend({
  ...parent, entryId: geoId, source: channel, withdrawnAt: instant.nullable(),
});
export const channelRegistryResponse = z.strictObject({
  site: geoSite, asOf: instant, entries: z.array(storedChannel.extend({
    latestParentVersion: z.int().positive(), stale: z.boolean(),
    status: z.enum(['ACTIVE', 'STALE_PARENT_REVISION', 'WITHDRAWN']), citations: count.nullable(),
  })),
});
export type ChannelRegistryResponse = z.infer<typeof channelRegistryResponse>;
