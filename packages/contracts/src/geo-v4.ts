import { ACTIVE_PACK, packSiteByGeoKey } from '@aihot/site/pack';
import { z } from 'zod';
import { PACK_SITE_CODES } from './chipshow-sites.ts';
import { canonicalUrl, geoPageKey } from './geo-url.ts';
export { canonicalUrl } from './geo-url.ts';

export const SCHEMA_VERSION = 1 as const;
export const RUN_SCHEMA_VERSION = 2 as const;
export const SI_MIN_PAGES = 5;
export const SI_MATURE_DAYS = 28;
export const FLOW_WEIGHTS = Object.freeze({ FI: 25, LO: 25, OV: 20, WS: 15, SI: 15 });
export const dimensions = ['FI', 'LO', 'OV', 'WS', 'SI'] as const;
export const GEO_API_ROOT = '/api/admin/studio/seo-geo/v4/';
export const geoSite = z.enum(PACK_SITE_CODES);
export const pageKind = z.enum(['PRODUCT', 'SOLUTION', 'ARTICLE', 'FAQ', 'INDEX', 'ABOUT']);
export const checkState = z.enum(['PASS', 'FAIL', 'PENDING_PM', 'GRAY', 'NA']);
export const lampState = z.enum(['GREEN', 'YELLOW', 'RED', 'GRAY']);
export const ruleIds = [
  'D1',
  'D2',
  'D3',
  'D4',
  'D5',
  'D6',
  'U1',
  'U2',
  'U3',
  'U4',
  'U5',
  'U6',
  'T1',
  'T2',
  'T3',
  'T4',
  'T5',
  'T6',
] as const;
export const geoId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/);
export const containsPrivateData = (value: string) =>
  /[\w.+-]+@[\w.-]+\.[a-z]{2,}|\bBearer\s+\S+|-----BEGIN [A-Z ]*PRIVATE KEY-----|(?:password|api[_-]?key|token|secret|signature)\s*[=:]\s*\S+|\b(?:tel|phone|mobile|whatsapp|wechat)\s*[:+]\s*[\d ()+-]{6,}/i.test(value);
const text = z.string().trim().min(1).max(1200).refine(s => !containsPrivateData(s), '请先脱敏');
const instant = z.iso.datetime({ offset: true });
const url = z
  .httpUrl({ abort: true })
  .max(2048)
  .refine((v) => {
    const u = new URL(v);
    return !u.username && !u.password && !containsPrivateData(u.href) &&
      ![...u.searchParams].some(([k, v]) => containsPrivateData(k + '=' + v));
  });
const request = { requestId: z.uuid() };
const version = { schemaVersion: z.literal(SCHEMA_VERSION) };
const revision = z.int().nonnegative();
const unique = (values: readonly string[]) => new Set(values).size === values.length;
export type Site = z.infer<typeof geoSite>;
export type PageKind = z.infer<typeof pageKind>;
export type CheckState = z.infer<typeof checkState>;
export type RuleId = (typeof ruleIds)[number];
export type Dimension = (typeof dimensions)[number];

// Locale refreshes may use a language directory. No channel can target infrastructure or an ambiguous path.
export function geoDocumentPath(u: URL) {
  if (/\/\/|%2f|%5c|%25/i.test(u.pathname)) return null;
  try {
    const path = decodeURIComponent(u.pathname);
    return /4edaa026|csm-sitemap\.xml/i.test(path) ? null : path;
  } catch (e) {
    if (e instanceof URIError) return null;
    throw e;
  }
}

export function belongsToSite(raw: string, site: Site): boolean {
  const u = URL.parse(raw);
  if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.port) return false;
  const owner = packSiteByGeoKey(site);
  if (!owner) return false;
  const path = geoDocumentPath(u);
  return path !== null && [owner.ownedDomain, 'www.' + owner.ownedDomain].includes(u.hostname) &&
    !/^\/[a-z]{2}(?:[-_][a-z]{2,4})?(?:\/|$)/i.test(path);
}
export const PLAN_TARGET_LIMIT = 100;
export const geoPlan = z
  .strictObject({
    version: z.int().positive(),
    concepts: z
      .array(
        z.strictObject({
          conceptId: geoId,
          prompt: text,
          topic: text,
          buyer: z.strictObject({
            stage: z.enum(['awareness', 'interest', 'validation', 'purchase']),
            role: text,
            scenario: text,
            source: z.enum(['editor', 'voc', 'paa', 'gsc', 'ads', 'crm']),
            reference: text.optional(),
          }).refine(b => b.source === 'editor' || b.reference, '实际信号需附脱敏出处').optional(),
          track: z.enum(['NC', 'BC']),
          rankEligible: z.boolean(),
          factIds: z.array(geoId).max(32).default([]),
        }),
      )
      .max(100),
    engines: z.array(geoId).max(12),
    targets: z.array(z.strictObject({ url, conceptId: geoId })).max(PLAN_TARGET_LIMIT),
    cadenceDays: z.int().min(1).max(90),
  })
  .refine(
    (p) =>
      unique(p.engines) &&
      unique(p.concepts.map((c) => c.conceptId)) &&
      unique(p.concepts.map((c) => c.prompt.toLocaleLowerCase())) &&
      p.targets.every((t) => URL.canParse(t.url)) &&
      unique(p.targets.map(t => t.conceptId + '\0' + canonicalUrl(t.url))) &&
      new Set(p.targets.map(t => geoPageKey(t.url))).size <= 64 &&
      p.targets.every((t) => p.concepts.some((c) => c.conceptId === t.conceptId)),
    '问题、模型和问题与页面的关联不能重复，每期最多选 64 个不同页面',
  );
// Stored plans may name two different sections. New plans assign each page once per question.
const submittedPlan = geoPlan.refine(p => unique(p.targets.map(t => t.conceptId + '\0' + geoPageKey(t.url))),
  '同一问题不能重复关联同一页面，请合并页内章节');
export const planPackage = z.strictObject({ site: geoSite, source: text, plan: submittedPlan })
  .refine(v => v.plan.targets.every(t => belongsToSite(t.url, v.site)), '题库目标页不属于当前站点');
export const narrative = z.strictObject({ entityId: geoId, expression: text, locked: z.boolean() });
const brand = z.strictObject({
  aliases: z.array(text).max(30),
  narratives: z.array(narrative).max(80).refine(rows => unique(rows.map(row => row.entityId)), '产品编号不能重复'),
  competitors: z
    .array(z.strictObject({ name: text, aliases: z.array(text).max(20), domains: z.array(z.hostname()).max(12) }))
    .max(30),
});
export const configWrite = z.strictObject({
  ...request, expectedRevision: revision, plan: submittedPlan, brand,
  unlocks: z.array(z.strictObject({ entityId: geoId, reason: text })).max(80)
    .refine(rows => unique(rows.map(row => row.entityId))).optional(),
});
export const configRecord = z.strictObject({
  ...version,
  revision,
  plan: geoPlan.nullable(),
  brand,
  updatedAt: instant.nullable(),
  monitoring: z.enum(['active','paused','completed']).optional(),
  lastRequest: z.strictObject({ id: z.uuid(), hash: z.hash('sha256') }).nullable(),
});
export type Plan = z.infer<typeof geoPlan>;
export type Config = z.infer<typeof configRecord>;
export const observation = z.strictObject({
  conceptId: geoId,
  engineId: geoId,
  observedAt: instant,
  text: z
    .string()
    .trim()
    .min(1)
    .max(16000)
    .refine(s => !containsPrivateData(s), '请先脱敏再导入'),
  links: z.array(url).max(80).optional(),
  recommendation: z.enum(['YES', 'NO']).optional(),
  rank: z.enum(['FIRST', 'SECOND_THIRD', 'UNRANKED', 'NONE']).default('NONE'),
  claims: z
    .array(z.strictObject({ factId: geoId, value: text }))
    .max(40)
    .default([]),
  citations: z
    .array(z.strictObject({ url, factId: geoId, quote: text }))
    .max(80)
    .default([]),
});
export const sampling = z.strictObject({
  market: z.string().regex(/^[A-Z]{2}$/),
  language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/),
  round: z.int().positive(),
  versions: z.record(geoId, text),
});
const vendorScore = z.number().min(0).max(100).nullable();
export const importedReport = z.strictObject({
  workspaceId: z.number().int().positive().refine(v => v === ACTIVE_PACK.slot1Identity.workspaceIdentity.workspaceId, 'workspaceId mismatch'), sourceBatchId: geoId, sourceSha256: z.hash('sha256'),
  failures: z.array(z.strictObject({ conceptId: geoId, engineId: geoId, status: z.enum(['FAILED','MISSING']) })).max(1200),
  scores: z.strictObject({ FI: vendorScore, LO: vendorScore, OV: vendorScore, WS: vendorScore, SI: vendorScore, total: vendorScore }).optional(),
  audit: z.array(z.strictObject({ ruleId: z.string().regex(/^(?:D[1-7]|U[1-6]|T[1-5])$/), title: text, result: text }))
    .max(18).refine(rows => unique(rows.map(row => row.ruleId))).optional(),
});
export type ImportedReport = z.infer<typeof importedReport>;
export const runWrite = z
  .strictObject({
    ...request,
    planVersion: z.int().positive(),
    sampling: sampling.optional(),
    windowStart: instant,
    windowEnd: instant,
    answers: z.array(observation).max(1200),
    auditIds: z.array(geoId).max(64).default([]),
    supersedesRunId: geoId.nullable().default(null),
    attributionEvidence: z
      .strictObject({ valid: geoId, known: geoId, ai: geoId, highIntent: geoId.optional() })
      .optional(),
    reachabilityDay: z.iso.date().optional(),
  })
  .refine(
    (r) =>
      Date.parse(r.windowStart) < Date.parse(r.windowEnd) &&
      unique(r.answers.map((a) => a.conceptId + '\0' + a.engineId)) &&
      r.answers.every(
        (a) =>
          Date.parse(a.observedAt) >= Date.parse(r.windowStart) && Date.parse(a.observedAt) <= Date.parse(r.windowEnd),
      ),
    '观测窗口或概念与引擎的唯一槽位不符',
  );
export const sentinelEvidence = z.object({
  url,
  status: z.int().min(100).max(599).nullable(),
  observedAt: instant,
  state: z.enum(['live', 'planned', 'discovery']),
});
export const runRecord = z.strictObject({
  schemaVersion: z.literal([SCHEMA_VERSION, RUN_SCHEMA_VERSION]),
  site: geoSite,
  id: geoId,
  createdAt: instant,
  plan: geoPlan,
  aliases: z.array(text),
  input: runWrite,
  report: importedReport.optional(),
  competitors: brand.shape.competitors.optional(),
  sentinel: z.array(sentinelEvidence).max(200).optional(),
});
export const baselineWrite = z.strictObject({ expectedRevision: revision, runId: geoId.nullable() });
const supplemental = z.strictObject({
  robotsText: z.string().max(180000).optional(),
  llmsText: z.string().max(100000).optional(),
  sitemapUrls: z.array(url).max(2000).optional(),
});
export const offlineAudit = z.strictObject({
  ...request,
  targetUrl: url,
  pageKind,
  source: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.literal('PASTED_HTML'), html: z.string().min(1) }),
    z.strictObject({ kind: z.literal('LOCAL_DRAFT'), draftId: geoId, draftVersion: z.int().positive() }),
    z.strictObject({ kind: z.literal('IMPORTED_SNAPSHOT'), html: z.string().min(1), observedAt: instant }),
  ]),
  evidence: supplemental.default({}),
});
export const liveAudit = z.strictObject({ ...request, targetUrl: url, pageKind, explicitUserAction: z.literal(true) });
export const captureFacts = z.strictObject({
  finalUrl: url,
  status: z.int(),
  redirects: z.int().nonnegative(),
  robots: z.string().nullable(),
  contentType: z.string().nullable(),
});
const strings = z.array(z.string());
export const pageFacts = z.strictObject({
  contentHash: z.hash('sha256'),
  bytes: z.int().nonnegative(),
  title: z.string(),
  headings: strings,
  mainText: z.string(),
  lead: z.string(),
  canonical: strings,
  alternates: z.array(z.strictObject({ lang: z.string(), url: z.string() })),
  metaRobots: strings,
  links: z.array(z.strictObject({ label: z.string(), href: z.string() })),
  schemaTypes: strings,
  schemaInvalid: z.boolean(),
  schemaNames: strings,
  specText: z.string(),
  identities: strings,
  images: z.array(
    z.strictObject({ src: z.string(), alt: z.string().nullable(), decorative: z.boolean(), caption: z.string() }),
  ),
  claims: z.array(
    z.strictObject({
      id: geoId,
      entity: z.string(),
      field: z.string(),
      value: z.string(),
      scope: z.enum(['product', 'comparison', 'region']),
    }),
  ),
});
export const auditRecord = z.strictObject({
  ...version,
  id: geoId,
  site: geoSite,
  createdAt: instant,
  observedAt: instant,
  targetUrl: url,
  pageKind,
  origin: z.enum(['PASTED_HTML', 'IMPORTED_SNAPSHOT', 'LOCAL_DRAFT', 'CONTROLLED_FETCH']),
  facts: pageFacts,
  evidence: supplemental,
  capture: captureFacts.nullable(),
});
const meta = z.strictObject({
  id: geoId,
  createdAt: instant,
  requestId: z.uuid(),
  hash: z.hash('sha256'),
  bytes: z.int().nonnegative(),
});
export const indexRecord = z.strictObject({
  ...version,
  revision,
  baseline: geoId.nullable(),
  runs: z.array(meta).max(24),
  audits: z.array(meta).max(20),
});
export const generateWrite = z.strictObject({
  kind: z.enum(['SCHEMA', 'FAQ', 'LLMS_TXT']),
  entityId: geoId.optional(),
  factIds: z.array(geoId).max(100).default([]),
});
export const checkWrite = z.strictObject({
  mode: z.enum(['BRAND_RESTRUCTURE', 'FAITHFUL_TRANSLATION']),
  source: z.string().max(32000),
  candidate: z.string().max(32000),
  bindings: z
    .array(
      z.strictObject({
        entityId: geoId,
        factId: geoId,
        sourceLine: z.int().positive(),
        candidateLine: z.int().positive(),
        value: text,
      }),
    )
    .max(150),
  assets: z
    .array(
      z.strictObject({
        kind: z.enum(['PHOTO', 'RENDER', 'ILLUSTRATION', 'UNKNOWN']),
        placement: z.enum(['PRODUCT', 'CASE', 'CREDENTIAL']),
        label: text,
        provenanceId: geoId.nullable(),
        rightsId: geoId.nullable(),
      }),
    )
    .max(40),
});
export type Answer = z.infer<typeof observation>;
export type Run = z.infer<typeof runRecord>;
export type Audit = z.infer<typeof auditRecord>;
export type PageFacts = z.infer<typeof pageFacts>;
export type Fact = {
  id: string;
  entity: string;
  field: string;
  value: string;
  sourceUrl: string;
  site: Site;
  approved: boolean;
  publicAllowed: boolean;
  scope?: string;
};
export type RawEvidence = { facts: ReadonlyMap<string, Fact>; independent: ReadonlySet<string> };
export type Rule = {
  id: RuleId;
  title: string;
  state: CheckState;
  evidence: string;
  order: { symptom: string; evidence: string; repair: string; acceptance: string } | null;
};
export type Measure = { score: number | null; numerator: number | null; denominator: number | null; reason: string };
export type PageOutcome = {
  url: string;
  conceptId: string | null;
  publishedAt: string;
  verified: boolean;
  citation: boolean | null;
  qualified: boolean | null;
};
export type OutcomeHistory = Omit<PageOutcome, 'citation' | 'qualified'> & {
  citations: { checkedAt: string; cited: boolean }[];
  inquiries: { windowStart: string; windowEnd: string; count: number | null }[];
};
export type FlowResult = {
  scores: Record<Dimension, Measure>;
  total: number | null;
  planned: number;
  observed: number;
  nc: number;
  bc: number;
  pending: string[];
  risks: string[];
  mature: number;
  expectedAt: string | null;
};
export type GeoPane = 'visibility' | 'audit' | 'workshop' | 'impact';
export type Money = {
  valid: number | null;
  highIntent: number | null;
  ai: number | null;
  known: number | null;
  display: string;
  windowStart: string;
  windowEnd: string;
};
export type Lamp = {
  id: string;
  name: string;
  state: z.infer<typeof lampState>;
  value: string;
  reason: string;
  pane: GeoPane;
};
export type Decision = { title: string; evidence: string; action: string; pane: GeoPane; drawer?: string };
export type Diff = {
  asOf: { before: string; after: string };
  comparable: boolean;
  changedPlan: boolean;
  reason: string;
  slots: number;
  paired: number;
  coverage: { before: number; after: number };
  nc: { before: number; after: number; total: number } | null;
  before: Record<Dimension, Measure>;
  after: Record<Dimension, Measure>;
  deltas: Record<Dimension, number | null>;
  changes: Record<Dimension, string>;
  added: string[] | null;
  lost: string[] | null;
};
export type AuditView = {
  id: string;
  pageKind: PageKind;
  contentHash: string;
  targetUrl: string;
  observedAt: string;
  rules: Rule[];
  counts: Record<CheckState, number>;
  groups: { prefix: string; counts: Record<CheckState, number> }[];
};
export type ObservationGroup = {
  group: string; label: string; planned: number; observed: number; nc: number; mentions: number;
  bc: number; evaluated: number; recommended: number; first: number;
};
export type Overview = {
  site: Site;
  asOf: string;
  revision: number;
  baseline: string | null;
  newer: boolean;
  valves: {
    studioDeliveryMode: 'manual' | 'wordpress';
    wpDraftPushEnabled: boolean;
    collectEnabled: boolean;
  };
  flow: FlowResult;
  diff: Diff | null;
  lamps: Lamp[];
  decisions: Decision[];
  allDecisions: Decision[];
  remaining: number;
  money: Money;
  audits: AuditView[];
  runs: { id: string; start: string; end: string }[];
  opportunities: {
    conceptId: string; topic: string; prompt: string; target: string | null; observed: number; mentions: number;
    quoted: number; missing: number; first: number;
  }[];
  breakdown: ObservationGroup[];
  schedule: { revision: number; status: 'unplanned' | 'ready' | 'active' | 'paused' | 'completed'; dueAt: string | null; version: number | null };
  pages: PageOutcome[];
  facts: { available: number; approved: number };
};
export type PolicyResult = {
  checks: { title: string; state: CheckState; detail: string }[];
  issues: string[];
  pending: string[];
  status: string;
};
export type Generated = { content: string; pending: string[]; sources: string[] };
