import { ACTIVE_PACK, packSiteForHostname } from '@aihot/site/pack';
import { geo } from '@aihot/industry/taxonomy';
import { z } from 'zod';
import { reviewedFigureSchema } from './studio-interlock.ts';
import { containsPrivateData, checkState, checkWrite, geoId, geoSite, ruleIds, narrative, importedReport, sampling, type Site } from './geo-v4.ts';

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
  historicalClassification: z.boolean(),
  sourceBreakdown: z.strictObject({
    firstPartyChipshow: share, competitor: share, brandSeededOffsite: share, unverifiedOffsite: share,
  }),
  firstPartyBySite: z.strictObject({ global: count, us: count, eu: count }),
  competitorCitations: z.array(z.strictObject({ name: z.string(), count, urls: z.array(url) })),
  engineBreakdown: z.array(z.strictObject({
    engineId: geoId, plannedSlots: count, observedSlots: count, missingSlots: count, ncObserved: count, ncPlanned: count,
    totalCitations: count, domains: z.array(z.strictObject({ domain: z.hostname(), count, share,
      evidence: z.array(citation.extend({ attribution: z.enum(['owned','competitor','seeded','unverified']) })) })),
  })),
  domains: z.array(z.strictObject({
    ...placement, engineCount: count, promptCount: count, share, citations: z.array(citation),
    sourceClass: z.enum(['brand_seeded_offsite', 'unverified_offsite']),
  })),
  brandCoverage: z.strictObject({mentions:count, linkOnly:z.array(z.strictObject(observationKey))}).optional(),
  unverifiedSiteLinks: z.array(z.strictObject({ ...observationKey, urls: z.array(url).min(1) })).optional(),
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
export const draftReference = z.strictObject({ draftId: geoId, draftVersion: z.coerce.number().int().positive() });
export const draftContext = draftReference.extend({
  title: z.string(), body: z.string(), canonical: url.nullable(), status: z.enum(['draft','in_review','approved']),
});
export const rewritePreviewWrite = checkWrite.extend({
  original: draftReference.optional(), source: copy, candidate: copy, locale: geoLocale.default('en'), sourceLocale: geoLocale.default('en'),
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
  original: draftReference.nullable(), candidate: z.string(),
});
export type RewritePreviewResponse = z.infer<typeof rewritePreviewResponse>;

export const channel = z.enum(['linkedin', 'youtube', 'reddit', 'github', 'medium', 'trade_press']);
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
// Previously recorded official-site entries remain visible. Only the publication registry accepts new ones.
const recordedChannel = z.enum([...channel.options, 'official_site']);
export const storedChannel = channelEntry.extend({
  ...parent, entryId: geoId, channel: recordedChannel, source: recordedChannel, withdrawnAt: instant.nullable(),
});
export const channelRegistryResponse = z.strictObject({
  site: geoSite, asOf: instant, entries: z.array(storedChannel.extend({
    latestParentVersion: z.int().positive(), stale: z.boolean(),
    status: z.enum(['ACTIVE', 'STALE_PARENT_REVISION', 'WITHDRAWN']), citations: count.nullable(),
  })),
});
export type ChannelRegistryResponse = z.infer<typeof channelRegistryResponse>;

const summaryText = z.string().trim().min(1).max(1200).refine(s => !containsPrivateData(s));
const percent = z.number().min(0).max(100);
const ratio = z.string().regex(/^\d+\/[1-9]\d*$/).refine(value => {
  const [n, d] = value.split('/').map(Number);
  return Number.isSafeInteger(n) && Number.isSafeInteger(d) && n <= d;
});
export const workspaceIdentity = ACTIVE_PACK.slot1Identity.workspaceIdentity;
const workspaceOwner = packSiteForHostname(workspaceIdentity.domain);
export const workspaceSite = workspaceOwner?.geoKey;
// Vendor templates require one sampling country. A group of markets stays on the local observation path.
const { samplingMarket } = workspaceIdentity;
export const reportSite = sampling.shape.market.safeParse(samplingMarket).success && workspaceSite === workspaceIdentity.market
  ? workspaceSite : undefined;
const reportMarket = reportSite && new Intl.DisplayNames(['en'], { type: 'region' }).of(samplingMarket);
export const workspace255 = z.strictObject({
  workspaceId: z.literal(workspaceIdentity.workspaceId),
  workspace: z.literal(workspaceIdentity.workspace),
  brand: z.literal(workspaceIdentity.brand),
  domain: z.literal(workspaceIdentity.domain),
  market: z.literal(workspaceIdentity.market),
  samplingMarket: z.literal(workspaceIdentity.samplingMarket),
});
export const reportModels = { google_aio: 'AI Overview', chatgpt: 'ChatGPT', gemini: 'Gemini' } as const;

export const workspaceSummary = z.strictObject({
  source: summaryText, workspace_id: workspace255.shape.workspaceId, brand: workspace255.shape.brand,
  domain: workspaceOwner ? z.literal('https://' + workspaceOwner.canonicalHost) : z.never(),
  market: reportMarket ? z.literal(`${reportMarket} (${samplingMarket})`) : z.never(),
  flows_overall: percent,
  dimensions: z.strictObject({ FI_findability: percent, LO_leading_orientation: percent,
    OV_origin_verification: percent, WS_website_structure: percent, SI_spread_index: percent }),
  nc_mention_rate_pct: percent, nc_mentions: ratio, nc_brand_rank: summaryText,
  bc_recommendation_rate_pct: percent, bc_recommendations: ratio,
  platform_citation_share_pct: z.record(geoId, percent), total_nc_citations: count, total_nc_citation_rank: count,
  ws_audit_blockers: z.array(summaryText).max(18),
  topics_nc_pct: z.array(z.strictObject({ id: geoId, topic: summaryText, chipshow_pct: percent, leader: summaryText })).max(100),
}).refine(s => [[s.nc_mentions, s.nc_mention_rate_pct], [s.bc_recommendations, s.bc_recommendation_rate_pct]]
  .every(([value, rate]) => {
    const [n, d] = String(value).split('/').map(Number);
    return Math.abs(100 * n / d - Number(rate)) <= 0.050001;
  }), '汇总比例与原分母不一致');
export type WorkspaceSummary = z.infer<typeof workspaceSummary>;
export type PMItem = {
  id: string; label: string; state: 'approved' | 'unbound' | 'pending' | 'conflict';
  detail: string; source: string | null;
};
export const creditJournal = z.strictObject({
  workspaceId: workspace255.shape.workspaceId, period: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  asOf: instant, balance: z.number().nonnegative().nullable(),
  events: z.array(z.strictObject({
    id: geoId, jobId: geoId, kind: z.enum(['grant','hold','settle','release','refund','unknown']),
    business: z.enum(['insight','audit','content','image','video','assistant','account']),
    credits: z.number().min(0).max(1000000).refine(n => Number(n.toFixed(4)) === n).nullable(), occurredAt: instant,
  }).refine(e => (e.kind === 'unknown') === (e.credits === null))).max(10000),
}).refine(j => new Set(j.events.map(e => e.id)).size === j.events.length &&
  j.events.every(e => Date.parse(e.occurredAt) <= Date.parse(j.asOf) && e.occurredAt.slice(0,7) === j.period),
  '同月流水须有唯一编号，发生时间不能晚于回执');
export type CreditJournal = z.infer<typeof creditJournal>;
export function summarizeCredits(journal: CreditJournal) {
  return [...Map.groupBy(journal.events, e => e.jobId)].map(([jobId, entries]) => {
    const [first] = entries;
    if (entries.some(e => e.business !== first.business)) throw new Error('同一任务的业务类型不一致');
    const total = (kind: CreditJournal['events'][number]['kind']) =>
      entries.reduce((sum,e) => sum + (e.kind === kind && e.credits !== null ? Math.round(e.credits * 10000) : 0), 0);
    const held = total('hold'), released = total('release'), paid = total('settle'), refund = total('refund');
    const unknown = entries.some(e => e.kind === 'unknown');
    const settled = entries.some(e => e.kind === 'settle');
    return { jobId, business: first.business, granted: total('grant') / 10000,
      onHold: Math.max(0, held - paid - released) / 10000, refunded: refund / 10000,
      net: unknown || !settled ? null : (paid - refund) / 10000, unknown };
  });
}
export const brandKnowledgeSyncWrite = z.strictObject({
  requestId: z.uuid(), expectedRevision: count, sourceBatchId: geoId, identity: workspace255,
  narratives: z.array(narrative).max(80).refine(rows => new Set(rows.map(row => row.entityId)).size === rows.length),
});
export type BrandKnowledgeSyncWrite = z.infer<typeof brandKnowledgeSyncWrite>;
export const monitorWrite = z.strictObject({
  requestId: z.uuid(), expectedRevision: count, status: z.enum(['active','paused','completed']),
});
export const reportColumns = [
  'workspaceId', 'domain', 'samplingMarket', 'planVersion', 'conceptId', 'topic', 'track', 'prompt',
  'engineId', 'status', 'observedAt', 'text', 'rank', 'recommendation', 'claims', 'citations', 'links',
] as const;
export const reportImport = z.strictObject({
  requestId: z.uuid(), identity: workspace255, sourceBatchId: geoId, planVersion: z.int().positive(),
  sampling: sampling.extend({ market: reportSite ? workspace255.shape.samplingMarket : z.never() }),
  windowStart: instant, windowEnd: instant, supersedesRunId: geoId.nullable().default(null),
  status: z.enum(['SCORING', 'READY']).default('READY'),
  format: z.enum(['csv','xlsx','json']), file: z.base64().min(4).max(2796204),
  scores: importedReport.shape.scores, audit: importedReport.shape.audit,
});
export type ReportImport = z.infer<typeof reportImport>;
export type ReportPreview = {
  batch: string; runId: string; planned: number; observed: number; missing: number; failed: number;
  nc: number; bc: number; links: string[]; linkedCitations: number; bytes: number; maxBytes: number;
  replayed: boolean; blocked: string | null;
  exceptions: { conceptId: string; engineId: string; status: 'FAILED' | 'MISSING' }[];
  sample: { conceptId: string; engineId: string; text: string }[];
};

const graphics = geo.graphics.filter(g => geoSite.safeParse(g.site).success);
export const visualTemplates = Object.fromEntries(graphics.map(t => [t.id, t]));
export const visionTemplate = z.enum(graphics.map(t => t.id));
export const visionSelection = draftReference.extend({
  artifactId: geoId, assetId: geoId, template: visionTemplate,
  factIds: z.array(geoId).min(2).max(6), purpose: z.enum(['web','storyboard']),
}).refine(v => v.factIds.length === visualTemplates[v.template].fields.length, '请逐项选择批准的依据');
export const visionDownload = z.strictObject({
  selection: visionSelection, signature: z.hash('sha256'),
});
export type VisionSelection = z.infer<typeof visionSelection>;
export const rightsRecord = draftReference.extend({
  artifactId: geoId, assetId: geoId, provenanceId: geoId, rightsId: geoId,
  sourceSha256: z.hash('sha256'), evidenceSha256: z.hash('sha256'), evidenceRef: geoId,
  owner: summaryText, licenseScope: reviewedFigureSchema.shape.licenseScope.exclude(['INTERNAL_ONLY']),
  purposes: z.array(z.enum(['web','storyboard'])).min(1).max(2),
  expiresAt: instant.nullable(), portrait: z.enum(['not_applicable','cleared']),
  portraitRef: geoId.optional(), site: geoSite, revokedAt: instant.nullable(),
});
export const rightsGrant = rightsRecord.omit({ site: true, revokedAt: true }).extend({ confirmed: z.literal(true) })
  .refine(g => g.portrait !== 'cleared' || !!g.portraitRef);
export const rightsRevoke = draftReference.extend({ artifactId: geoId, assetId: geoId, rightsId: geoId, reason: summaryText });
export type RightsRecord = z.infer<typeof rightsRecord>;
export type VisionContext = {
  draftId: string; draftVersion: number; artifactId: string; site: Site;
  assets: { assetId: string; sourceSha256: string; scope: string; provenanceId?: string; rightsId?: string;
    grant: RightsRecord | null; failures: string[] }[];
  facts: { id: string; field: string; value: string; sourceUrl: string }[];
};
export type VisionPreview = { image: string; alt: string; caption: string; rows: string[][]; signature: string };

export const geoExportDataset = z.enum(['topics', 'answers', 'scores', 'priorities']);
export type GeoExportDataset = z.infer<typeof geoExportDataset>;
export const geoExportQuery = z.strictObject({
  runId: geoId.optional(),
  format: z.enum(['csv', 'xlsx']).default('csv'),
  datasets: z.string().default('topics,answers,scores,priorities').transform(value => {
    const values = value.split(',').map(item => item.trim()).filter(Boolean);
    return [...new Set(values)];
  }).pipe(z.array(geoExportDataset).min(1).max(4)),
  conceptId: geoId.optional(),
  engineId: geoId.optional(),
  since: instant.optional(),
  until: instant.optional(),
}).refine(q => !q.since || !q.until || Date.parse(q.since) <= Date.parse(q.until), '请检查筛选时间');
export type GeoExportQuery = z.infer<typeof geoExportQuery>;

export type GeoCopilotCard = {
  title: string;
  conclusion: string;
  evidence: string;
  observedAt: string;
  action: string;
  pane: 'visibility' | 'audit' | 'workshop' | 'impact';
};
export type GeoCopilotResult = {
  site: Site;
  runId: string | null;
  asOf: string;
  intent: string;
  answer: string;
  cards: GeoCopilotCard[];
  nextSteps: string[];
};

export const geoCopilotQuery = z.strictObject({
  pane: z.enum(['visibility', 'audit', 'workshop', 'impact']).optional(),
  runId: geoId.optional(),
  auditId: geoId.optional(),
  draftId: geoId.optional(),
  draftVersion: z.coerce.number().int().positive().optional(),
  intent: z.enum(['overview','why','citations','risks','next']).default('overview'),
  conceptId: geoId.optional(), engineId: geoId.optional(),
}).refine(q => !!q.draftId === !!q.draftVersion && !(q.auditId && q.draftId), '请指定一个完整的证据版本');
export type GeoCopilotQuery = z.infer<typeof geoCopilotQuery>;
