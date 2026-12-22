import { z } from 'zod';
import { evidenceIdentitySchema, VERIFICATION_STATUSES } from './d6-bridge.ts';

import { CHIPSHOW_SITES } from './chipshow-sites.ts';
export * from './chipshow-sites.ts';

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$/);
const hash = z.string().regex(/^[0-9a-f]{64}$/);
export const site = z.enum(Object.values(CHIPSHOW_SITES).map(site => site.releaseKey));
const version = z.number().int().positive();
const text = z.string().trim().min(1);
const faq = z.strictObject({ q: text, a: text });
export const interlockDraftRequest = z.strictObject({ draftId: id, draftVersion: version });
export type InterlockDraftRequest = z.infer<typeof interlockDraftRequest>;

const jurisdiction = z.enum(['GLOBAL','US','EU','UK']);
const templateSlot = z.enum(['wp_acf_article','wp_beaver_youfind']);
export const siteRouting = {
  GLOBAL:{canonicalHost:CHIPSHOW_SITES.GLOBAL.canonicalHost, templateSlot:'wp_acf_article'},
  US:{canonicalHost:CHIPSHOW_SITES.US.canonicalHost, templateSlot:'wp_beaver_youfind'},
  EU:{canonicalHost:CHIPSHOW_SITES.EU.canonicalHost, templateSlot:'wp_beaver_youfind'},
} as const;
const relatedLink = z.strictObject({label:text, url:z.httpUrl(), rel:z.literal('related').optional()});
const alternate = z.strictObject({locale:text, url:z.httpUrl()});
const localizedPage = z.strictObject({
  site, canonicalUrl:z.httpUrl(), locale:text, questionId:id, intentKey:id, ownershipApproved:z.boolean(),
  alternates:z.array(alternate).max(64),
});
export type LocalizedPage = z.infer<typeof localizedPage>;
export const threeSitePreflightRequest = z.strictObject({drafts:z.array(z.union([
  interlockDraftRequest.extend({site}), z.strictObject({site, missingReason:text.optional()}),
])).max(3).refine(rows => new Set(rows.map(r => r.site)).size === rows.length, 'Duplicate target site')});
export type ThreeSiteRequests = z.infer<typeof threeSitePreflightRequest>['drafts'];
const routingManifest = z.strictObject({
  siteKey:site, contentScope:site, projectJurisdiction:jurisdiction, canonicalHost:text, templateSlot,
  robots:z.literal('noindex, nofollow'), hreflangFile:z.literal('hreflang-candidates.json'),
  csmStatus:z.enum(['CLEAR','BLOCKED']),
});

export const reviewedFigureSchema = z.strictObject({
  slot: z.number().int().min(0).max(2), assetId: id, sourceSha256: hash, derivedJpgSha256: hash,
  webpPath: z.url(), webpSha256: hash, evidenceLevel: z.enum(['schematic', 'photograph']),
  licenseScope: z.enum(['GLOBAL_WEB','US_WEB','EU_WEB','US_EU_WEB','INTERNAL_ONLY']),
  deterministic: z.boolean().optional(),
  provenanceId: id.optional(), rightsId: id.optional(),
  expiresAt: z.iso.datetime({ offset: true }).nullable().optional(),
  revokedAt: z.iso.datetime({ offset: true }).nullable().optional(),
});
export type ReviewedFigure = z.infer<typeof reviewedFigureSchema>;
export const studioInterlockReview = z.strictObject({
  workItemId: id, artifactId: id, draftVersion: version, questionId: id, site, canonicalUrl: z.httpUrl(),
  contentScope:site.optional(), projectJurisdiction:jurisdiction.optional(),
  engineeringBasis:text.optional(), relatedLinks:z.array(relatedLink).max(32).optional(), intentKey:id.optional(),
  hreflangPages:z.array(localizedPage).max(64).optional(), changedPaths:z.array(text).max(128).optional(),
  csmManagedPaths:z.array(text).max(256).optional(), touchesSharedTemplate:z.boolean().optional(),
  claimIds: z.array(id).max(256), proposedClaims: z.array(text.max(2000)).max(256),
  faqs: z.array(faq).max(32), figures: z.array(reviewedFigureSchema).max(3),
  structuredEvidenceRefs: z.array(z.strictObject({
    id, claim: text, quote: text, sourceUrl: z.url(), identity: evidenceIdentitySchema,
    verificationStatus: z.enum(VERIFICATION_STATUSES),
    reuseMode: z.enum(['link_and_summary', 'verbatim_permitted', 'benchmark_internal_only', 'restricted_verify_license']),
  })).max(256),
  kbHealth: z.enum(['PASS', 'FAIL']).nullable(),
  readability: z.strictObject({ bodyHash: hash, exitCode: z.int(), candidates: z.int().nonnegative(),
    bareLists: z.int().nonnegative() }).nullable(),
  llms: z.partialRecord(site, z.string()),
});
export type StudioInterlockReview = z.infer<typeof studioInterlockReview>;

const adopted = reviewedFigureSchema.extend({ ocrCjkHits: z.literal(0), adoptedVersion: version });
export type AdoptedMedia = z.infer<typeof adopted>;
const downgraded = z.strictObject({
  status: z.literal('PENDING'), evidenceLevel: z.literal('schematic'), reason: text, originalText: text,
});
export type DowngradedClaim = z.infer<typeof downgraded>;
const verdict = z.strictObject({
  status: z.enum(['PASS', 'FAIL']), artifactId: id.nullable(), site: site.nullable(), contentHash: hash.nullable(),
  failures: z.array(text), seoScore: z.number().nullable(),
  conversion: z.strictObject({ passed: z.int(), applicable: z.int() }).nullable(),
});
const localOnly = { releaseWritten: z.literal(false), externalWrites: z.literal(0) };
export const interlockPreflightDryRunResult = z.strictObject({
  routing:routingManifest.nullable(), verdict, downgradedClaims: z.array(downgraded), adoptedMedia: z.array(adopted),
  topicBridge: z.strictObject({ questionId:id, ownerSite:site, sourceSnapshotSha256:hash, reviewStatus:text }).nullable(), ...localOnly,
});
export type InterlockPreflightDryRunResult = z.infer<typeof interlockPreflightDryRunResult>;
export const interlockPreflightFailure = interlockPreflightDryRunResult.extend({ok:z.literal(false), errorCode:text, pack:z.null()})
  .refine(result => result.verdict.status === 'FAIL' && result.errorCode === result.verdict.failures[0], 'Expected the first gate failure');
const planned = z.strictObject({ status: z.literal('PLANNED_TICKET_05'), source: text,
  draftVersion: version, owner: text, footage: z.literal('NEED_FOOTAGE'), physicalSignOff: z.literal('PENDING') });
const packIdentity = { ...interlockDraftRequest.shape, artifactId: id, contentHash: hash };
export const localSiteDraftPack = z.strictObject({
  ...packIdentity, site, canonicalUrl: z.url(), workItemId: id, questionId: id,
  siteManifest:routingManifest.extend({canonicalUrl:z.httpUrl(), questionId:id, relatedLinks:z.array(relatedLink)}),
  hreflangCandidates:z.array(alternate), adoptedMedia: z.array(adopted), html: text, rfqDraftHtml: text,
  fourChannelManifest: z.strictObject({ web: z.strictObject({ status: z.literal('READY_LOCAL_DRAFT'),
    file: z.literal('index.html'), draftVersion: version }), studio_configurator: planned, linkedin_sales_pdf: planned, video_16x9_9x16: planned }),
  receipt: z.strictObject({ ...packIdentity, sourceQuestionId: id, ownerSite: site, siteKey:site, projectJurisdiction:jurisdiction, templateSlot,
    inventory:z.record(z.string(), z.strictObject({bytes:z.int().nonnegative(), sha256:hash})),
    verdict: z.literal('PASS'), ...localOnly, deliveryMode: z.literal('manual') }),
});
export type LocalSiteDraftPack = z.infer<typeof localSiteDraftPack>;
export const localDraftPackResult = z.discriminatedUnion('ok', [
  interlockPreflightDryRunResult.extend({ ok: z.literal(true), pack: localSiteDraftPack })
    .refine(result => result.verdict.status === 'PASS' && result.verdict.contentHash === result.pack.contentHash, 'Expected the passing artifact'),
  interlockPreflightFailure,
]);
export type LocalDraftPackResult = z.infer<typeof localDraftPackResult>;

export type DraftPreflightSources = {
  site: StudioInterlockReview['site'];
  jurisdiction: NonNullable<StudioInterlockReview['projectJurisdiction']> | null;
  topicSyncedAt: string | null;
  claims: { claimId: string; recordId: string; title: string; sourceFamily: string; requestedFamily: string; locator: string }[];
};
