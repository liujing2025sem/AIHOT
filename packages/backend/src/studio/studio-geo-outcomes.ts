import { canonicalUrl } from '@aihot/contracts/geo-v4';
import { z } from 'zod';
import {
  AiCitationSnapshotSchema, inferChipshowSiteFromUrl,
  CHIPSHOW_CRM_WIN_BASELINE,
  GscPageClickObservationSchema, qualifiedInquiryCommand, normalizedGeoUrl, normalizedCitationQuery, chipshowOwnedUrlSchema,
  type GeoOutcomesFilter, type GeoWindow, type GscPageClickObservation,
  latestPlatformCitationStatus,
  PublishedGeoOutcomeSchema,
  recordAiCitationCheckCommand,
  summarizeGeoOutcomes,
  upsertPublishedGeoOutcomeCommand,
  type AiCitationSnapshot,
  type GeoOutcomesPanel,
  type PublishedGeoOutcome,
  type ReconciledGeoOutcome,
} from '@aihot/contracts/studio-seo-geo';
import { audit, Conflict } from '../audit.ts';
import { sql, type Db, type Tx } from '../db.ts';
import { newUuid, sha256 } from '../lib/ids.ts';

export const GEO_OUTCOMES_SETTINGS_KEY = 'studio.geo_published_outcomes';
export const GEO_CITATIONS_SETTINGS_KEY = 'studio.geo_citation_checks';

export const GEO_PAGE_CLICKS_SETTINGS_KEY = 'studio.geo_page_clicks';
export const GEO_INQUIRIES_SETTINGS_KEY = 'studio.geo_inquiry_confirmations';

const storedConfirmationSchema = qualifiedInquiryCommand.safeExtend({
  confirmationId: z.string().min(1).max(120), outcomeId: z.string().min(1), keys: z.array(z.string().length(64)),
});

export class CorruptedGeoOutcomesError extends Conflict {
  readonly statusCode = 409;
  readonly settingKey: string;
  constructor(settingKey: string, detail: string) {
    super(`GEO 成效存储配置（${settingKey}）存在损坏或无效数据，已拦截读写以保护原始记录：${detail}`);
    this.name = 'CorruptedGeoOutcomesError';
    this.settingKey = settingKey;
  }
}

const storedCitationSchema = AiCitationSnapshotSchema.extend({
  id: z.string().trim().min(1).max(120),
  outcomeId: z.string().trim().min(1).max(120),
  seenKeys: z.array(z.string().trim().min(1).max(200)).optional(),
}).strict();
type StoredCitationCheck = z.infer<typeof storedCitationSchema>;

const recordCitationInputSchema = recordAiCitationCheckCommand.extend({
  id: z.string().trim().min(1).max(120).optional(),
}).strict();

const outcomesListSchema = z.array(PublishedGeoOutcomeSchema);
const citationsListSchema = z.array(storedCitationSchema);

const EMAIL_RE = /[\p{L}\p{N}._%+-]+\s*@\s*[\p{L}\p{N}.-]+/u;
const PHONE_RE = /(?<![a-z0-9])(?:\+|00)?\d(?:[\s().\-\u2010-\u2015]*\d){6,}(?![a-z0-9])/iu;
const UUID_RE = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const BRAND_LEAK_RE = /\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i;

type DraftMeta = {
  id: string;
  version: number;
  status: 'draft' | 'in_review' | 'approved';
  titleEn: string | null;
  titleZh: string | null;
};

function inTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return 'begin' in db ? (db.begin(fn) as Promise<T>) : fn(db);
}

function assertCleanInputs(values: (string | null | undefined)[]) {
  for (const raw of values) {
    if (!raw) continue;
    let text = raw.normalize('NFKC');
    if (/%[0-9a-f]{2}/i.test(text)) {
      try { text = decodeURIComponent(text); }
      catch (error) {
        if (!(error instanceof URIError)) throw error;
        throw Object.assign(new Error('Invalid encoded input'), {statusCode:400});
      }
    }
    if (BRAND_LEAK_RE.test(text)) {
      throw Object.assign(new Error('请删除其他品牌或内部品牌名称'), { statusCode: 400 });
    }
    const scrubbed = text
      .replace(UUID_RE, '#')
      .replace(/\b\d{4}-\d{2}-\d{2}\b/g, '#')
      .replace(/\b20\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\b/g, '#')
      .replace(/\b\d{4}-W\d{2}\b/g, '#');
    if (EMAIL_RE.test(text) || PHONE_RE.test(scrubbed)) {
      throw Object.assign(new Error('包含邮箱或电话等隐私信息，禁止保存'), { statusCode: 400 });
    }
  }
}

function assertSiteMatchesUrl(site: PublishedGeoOutcome['site'], url: string) {
  if (inferChipshowSiteFromUrl(url) !== site) {
    throw Object.assign(
      new Error(`发布站点（${site}）与发布链接域名（${new URL(url).hostname}）不匹配`),
      { statusCode: 400 },
    );
  }
}

function formatValidationIssues(issues: ReadonlyArray<{ path: PropertyKey[]; message: string }>): string {
  return issues
    .slice(0, 3)
    .map(issue => `${issue.path.length ? issue.path.map(String).join('.') : 'root'}: ${issue.message}`)
    .join('; ')
    .slice(0, 220);
}

function parseStoredCollection<T>(
  byKey: Map<string, unknown>,
  key: string,
  schema: z.ZodType<T[]>,
): T[] {
  if (!byKey.has(key)) return [];
  const parsed = schema.safeParse(byKey.get(key));
  if (!parsed.success) {
    throw new CorruptedGeoOutcomesError(key, formatValidationIssues(parsed.error.issues));
  }
  return parsed.data;
}

async function readStoredState(db: Db, settings?:{key:string;value:unknown}[]) {
  const rows = settings ?? await db<{ key: string; value: unknown }[]>`
    SELECT key, value FROM settings WHERE key IN (${GEO_OUTCOMES_SETTINGS_KEY}, ${GEO_CITATIONS_SETTINGS_KEY},
      ${GEO_PAGE_CLICKS_SETTINGS_KEY}, ${GEO_INQUIRIES_SETTINGS_KEY})`;
  return decodeOutcomeSettings(rows);
}
function decodeOutcomeSettings(rows:{key:string;value:unknown}[]) {
  const byKey = new Map(rows.map(r => [r.key, r.value]));
  return {
    outcomes: parseStoredCollection(byKey, GEO_OUTCOMES_SETTINGS_KEY, outcomesListSchema),
    clicks: parseStoredCollection(byKey, GEO_PAGE_CLICKS_SETTINGS_KEY, z.array(GscPageClickObservationSchema)),
    confirmations: parseStoredCollection(byKey, GEO_INQUIRIES_SETTINGS_KEY, z.array(storedConfirmationSchema)),
    citations: parseStoredCollection(byKey, GEO_CITATIONS_SETTINGS_KEY, citationsListSchema),
  };
}

async function writeSetting(tx: Tx, key: string, value: unknown, actor: string) {
  await tx`INSERT INTO settings(key, value, updated_by) VALUES(${key}, ${tx.json(value as never)}, ${actor})
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`;
}

function stableCitationIdentity(
  outcomeId: string,
  parsed: z.infer<typeof recordCitationInputSchema>,
  idempotencyKey?: string,
): { requestedId: string | null; fallbackId: string } {
  const explicitId = parsed.id?.trim() || null;
  if (explicitId) return { requestedId: explicitId, fallbackId: explicitId };
  const key = idempotencyKey?.trim();
  if (key) {
    const derived = 'geo-cite-key-' + sha256(`${outcomeId}\0${key}`).slice(0, 24);
    return { requestedId: derived, fallbackId: derived };
  }
  const fingerprint = [
    outcomeId,
    parsed.platform,
    parsed.checkedAt,
    normalizedCitationQuery(parsed.query),
    parsed.status,
  ].join('\0');
  return { requestedId: null, fallbackId: 'geo-cite-' + sha256(fingerprint).slice(0, 24) };
}

function sameWindow(left: GeoWindow, right: GeoWindow) {
  return left.windowStart === right.windowStart && left.windowEnd === right.windowEnd;
}

function dayInWindow(checkedAt: string, timezone: string, window: GeoWindow) {
  const day = checkedAt.length === 10 ? checkedAt : new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year:'numeric', month:'2-digit', day:'2-digit',
  }).format(new Date(checkedAt));
  return day >= window.windowStart && day <= window.windowEnd;
}

type PageRegistration = Pick<PublishedGeoOutcome, 'site' | 'origin' | 'publishedUrl'>;
function samePage(left: PageRegistration, right: PageRegistration) {
  return left.site === right.site && left.origin === right.origin && normalizedGeoUrl(left.publishedUrl) === normalizedGeoUrl(right.publishedUrl);
}

function observationForPage(o: PageRegistration, click: GscPageClickObservation) {
  return samePage(o, {...click, publishedUrl:click.canonicalUrl});
}

type ProjectionInput={settings:{key:string;value:unknown}[];drafts:DraftMeta[];receipts:{id:string;draft:string;version:string;url:string}[]};
/** A single statement gives the GEO overview one consistent set of registrations and their publication evidence. */
export async function readGeoOutcomeProjection(db:Db,site:NonNullable<GeoOutcomesFilter['site']>) {
  const [projection]=await db<ProjectionInput[]>`WITH evidence AS MATERIALIZED (
    SELECT key,value FROM settings WHERE key IN (${GEO_OUTCOMES_SETTINGS_KEY},${GEO_CITATIONS_SETTINGS_KEY},${GEO_PAGE_CLICKS_SETTINGS_KEY},${GEO_INQUIRIES_SETTINGS_KEY})
  ), selected AS MATERIALIZED (
    SELECT r FROM evidence e CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(e.value)='array' THEN e.value ELSE '[]'::jsonb END) r
    WHERE e.key=${GEO_OUTCOMES_SETTINGS_KEY} AND r->>'site'=${site} AND r->>'origin'='production_measured'
  ), docs AS (
    SELECT id,version,status,document->>'title_en' AS "titleEn",document->>'title_zh' AS "titleZh" FROM studio_drafts WHERE id IN (SELECT r->>'draftId' FROM selected)
  ), latest AS (
    SELECT DISTINCT ON(subject) after AS r FROM audit_log WHERE action='studio.publishing.receipt'
    AND subject IN (SELECT 'studio-publication:'||(r->>'publishReceiptId') FROM selected
      UNION ALL SELECT 'studio-publication:'||(v->>'publishReceiptId') FROM selected
      CROSS JOIN LATERAL jsonb_array_elements(r->'versionHistory') v) ORDER BY subject,id DESC
  ), receipts AS (
    SELECT r->>'id' AS id,r->>'draft_id' AS draft,r->>'version' AS version,r->>'url' AS url FROM latest
    WHERE r->>'status'='published' AND r->>'visibility'='public' AND r->>'url' IS NOT NULL
  ) SELECT coalesce((SELECT jsonb_agg(e) FROM evidence e),'[]') AS settings,
    coalesce((SELECT jsonb_agg(d) FROM docs d),'[]') AS drafts,coalesce((SELECT jsonb_agg(p) FROM receipts p),'[]') AS receipts`;
  const raw=decodeOutcomeSettings(projection!.settings);
  const panel=await listPublishedGeoOutcomes(db,{site},projection!,raw);
  const checks = Map.groupBy(raw.citations, c => c.outcomeId);
  const registrations = new Map(raw.outcomes.map(o => [o.id, o]));
  const byPage = Map.groupBy(panel.outcomes, o => canonicalUrl(o.publishedUrl));
  const receipts = new Map(projection!.receipts.map(r => [r.id, r]));
  const published = new Map<string,string>();
  for (const row of panel.outcomes) {
    const key = canonicalUrl(row.publishedUrl);
    const dates = [row, ...row.versionHistory ?? []].flatMap(v => {
      const receipt = v.publishReceiptId && receipts.get(v.publishReceiptId);
      return receipt && receipt.draft === row.draftId && receipt.version === String(v.draftVersion) &&
        canonicalUrl(receipt.url) === key ? [v.publishedAt] : [];
    });
    if (dates.length) published.set(row.id, dates.sort()[0]);
  }
  const targets = new Map(panel.outcomes.filter(o => published.has(o.id)).map(o => [o.id, canonicalUrl(o.publishedUrl)]));
  const confirmations = Map.groupBy(raw.confirmations.filter(c => targets.has(c.outcomeId) &&
    (c.origin ?? registrations.get(c.outcomeId)!.origin) === 'production_measured'), c => targets.get(c.outcomeId)!);
  // Page age follows confirmed publications, never unverified manual registrations.
  const history = [...byPage].map(([key, versions]) => {
    const owner = versions.find(o => o.publicationState === 'published_verified') ?? versions[0];
    const verified = versions.filter(o => published.has(o.id));
    const first = verified.map(o => published.get(o.id)!).sort()[0];
    const citations = verified.flatMap(o => checks.get(o.id) ?? registrations.get(o.id)!.citations);
    return {
      url: owner.publishedUrl, publishedAt: first ?? owner.publishedAt, conceptId: owner.targetGeoTopicId ?? null,
      verified: owner.publicationState === 'published_verified',
      citations: citations.filter(c => (c.origin ?? owner.origin) === 'production_measured' && c.status !== 'unmeasured')
        .map(c => ({ checkedAt: c.checkedAt, cited: c.status === 'cited' && !!c.citedUrl && canonicalUrl(c.citedUrl) === key })),
      inquiries: (confirmations.get(key) ?? []).map(({ windowStart, windowEnd, count }) => ({ windowStart, windowEnd, count })),
    };
  });
  return {...panel,history,pageClicks:raw.clicks.filter(c=>c.site===site && c.origin==='production_measured' && c.granularity==='page_total')};
}

export async function listPublishedGeoOutcomes(db: Db = sql, scope?: GeoOutcomesFilter, projection?:ProjectionInput, raw?:ReturnType<typeof decodeOutcomeSettings>): Promise<GeoOutcomesPanel> {
  const pageUrl=projection?canonicalUrl:normalizedGeoUrl;
  const filter = scope ?? {};
  const { outcomes, citations, clicks, confirmations } = raw ?? await readStoredState(db,projection?.settings);
  const origin = filter.origin ?? 'production_measured';
  const canonical = filter.canonicalUrl && pageUrl(filter.canonicalUrl);
  const pageByOutcome = new Map<string,string>();
  const selected = outcomes.filter(o => {
    if (o.origin !== origin || filter.site && o.site !== filter.site) return false;
    const url = pageUrl(o.publishedUrl);
    if (canonical && canonical !== url) return false;
    pageByOutcome.set(o.id, o.site + '/' + url);
    return true;
  });
  // All indexes below are scoped to one origin.
  const outcomesByPage = Map.groupBy(selected, o => pageByOutcome.get(o.id)!);
  const clicksByPage = Map.groupBy(clicks.filter(c => c.origin === origin), c => c.site + '/' + pageUrl(c.canonicalUrl));
  const pageClicks = [...outcomesByPage.keys()].flatMap(key => clicksByPage.get(key) ?? []);
  const pageConfirmations = confirmations.filter(c => pageByOutcome.has(c.outcomeId));
  const citationsByOutcome = Map.groupBy(citations, c => c.outcomeId);
  const windows = new Map<string,GeoWindow>();
  for (const {windowStart,windowEnd} of [...pageClicks, ...pageConfirmations]) {
    windows.set(windowStart + '/' + windowEnd, {windowStart, windowEnd});
  }
  const availableWindows = [...windows.values()].sort((a,b) => b.windowEnd.localeCompare(a.windowEnd) || b.windowStart.localeCompare(a.windowStart));
  const window = filter.windowStart && filter.windowEnd ? {windowStart:filter.windowStart, windowEnd:filter.windowEnd} : availableWindows[0] ?? null;

  const draftIds = [...new Set(selected.map(o => o.draftId))];
  const drafts = projection?.drafts ?? (draftIds.length ? await db<DraftMeta[]>`
    SELECT id, version, status, document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh"
    FROM studio_drafts WHERE id IN ${db(draftIds)}` : []);
  const draftById = new Map(drafts.map(d => [d.id, d]));
  const subjects = selected.flatMap(o => o.publishReceiptId ? ['studio-publication:' + o.publishReceiptId] : []);
  const receipts = projection?.receipts ?? (subjects.length ? await db<{id:string; draft:string; version:string; url:string}[]>`
    SELECT r->>'id' AS id, r->>'draft_id' AS draft, r->>'version' AS version, r->>'url' AS url
    FROM (SELECT DISTINCT ON(subject) after AS r FROM audit_log WHERE action='studio.publishing.receipt'
      AND subject IN ${db(subjects)} ORDER BY subject,id DESC) latest
    WHERE r->>'status'='published' AND r->>'visibility'='public' AND r->>'url' IS NOT NULL` : []);

  const receiptById = new Map(receipts.map(r => [r.id, r]));
  // Confirmations retain storage order across all sibling registrations of a page.
  const confirmationsByPage = Map.groupBy(pageConfirmations.filter(c => window && sameWindow(c, window)),
    c => pageByOutcome.get(c.outcomeId)!);
  const pageStats = new Map([...outcomesByPage].map(([key,page]) => {
    const events = page.flatMap(row => [row, ...row.versionHistory ?? []].map(v => ({
      date:v.publishedAt, version:row.draftId + '/' + v.draftVersion,
    })));
    const lastBefore = window && events.reduce((last,e) => e.date <= window.windowStart && e.date > last ? e.date : last, '');
    const versions = new Set(events.filter(e => !window || e.date <= window.windowEnd && (!lastBefore || e.date >= lastBefore)).map(e => e.version));
    let latest:GscPageClickObservation | null = null;
    let total:GscPageClickObservation | null = null;
    for (const click of clicksByPage.get(key) ?? []) {
      if (!window || !sameWindow(click,window)) continue;
      if (!latest || Date.parse(click.observedAt) > Date.parse(latest.observedAt)) latest = click;
      if (click.granularity === 'page_total' && (!total || Date.parse(click.observedAt) > Date.parse(total.observedAt))) total = click;
    }
    const confirmed = confirmationsByPage.get(key) ?? [];
    const count = confirmed.at(-1)?.count == null ? null : confirmed.reduce((sum,c) => sum + (c.count ?? 0), 0);
    return [key, {versions, total, timezone:latest?.timezone ?? 'UTC', count,
      confirmationIds:confirmed.map(c => c.confirmationId)}] as const;
  }));

  const views = selected.map((o): ReconciledGeoOutcome => {
    const draft = draftById.get(o.draftId);
    const pageKey = pageByOutcome.get(o.id)!;
    const page = pageStats.get(pageKey)!;
    const versionInWindow = page.versions.has(o.draftId + '/' + o.draftVersion);
    const clickObservation = versionInWindow ? page.total : null;
    const timezone = clickObservation?.timezone ?? page.timezone;
    const checks = citationsByOutcome.get(o.id) ?? [];
    const snapshots: AiCitationSnapshot[] = checks.length ? checks.map(({outcomeId,seenKeys,...snap}) => snap) : o.citations;
    const evidence = snapshots.filter(c => {
      if ((c.origin ?? o.origin) !== origin || window && !dayInWindow(c.checkedAt,timezone,window)) return false;
      if (c.status !== 'cited') return true;
      if (!c.citedUrl || inferChipshowSiteFromUrl(c.citedUrl) !== o.site) return false;
      return c.citedUrl === o.publishedUrl || chipshowOwnedUrlSchema.safeParse(c.citedUrl).success
        && o.site + '/' + pageUrl(c.citedUrl) === pageKey;
    });
    const count = versionInWindow ? page.count : null;
    const approved = draft?.status === 'approved' ? draft.version : null;
    const receipt = o.publishReceiptId && receiptById.get(o.publishReceiptId);
    const verified = o.origin === 'production_measured' && approved === o.draftVersion && receipt &&
      receipt.draft === o.draftId && receipt.version === String(o.draftVersion) && pageUrl(receipt.url) === pageUrl(o.publishedUrl);
    return {
      ...o, citations:evidence, platformStatus:latestPlatformCitationStatus(evidence),
      publicationState:verified ? 'published_verified' : draft && draft.status !== 'approved' ? 'draft_unreleased' : 'unverified_registration',
      latestApprovedDraftVersion:approved, needsRepublishSync:approved !== null && approved > o.draftVersion,
      draftTitleZh:draft?.titleZh ?? null, draftTitleEn:draft?.titleEn ?? null,
      qualifiedInquiriesCount:count, inquiryCoverage:count === null ? 'unmeasured' : 'covered',
      confirmationIds:page.confirmationIds,
      clickObservation, googleOrganicClicks:clickObservation?.clicks ?? null,
      versionAttribution:page.versions.size > 1 ? 'mixed_versions' : 'single_version',
    };
  }).sort((a,b) => b.publishedAt.localeCompare(a.publishedAt) || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '') || a.id.localeCompare(b.id));
  const summary = summarizeGeoOutcomes(views);
  if (!views.length) Object.assign(summary, {
    googleOrganicClicksTotal:null, googleOrganicClicksByPage:{}, citationChecksByStatus:{cited:0,mentioned:0,absent:0}, citationSampleCount:0,
  });
  return { origin, window, availableWindows, outcomes:views, summary, crmBaseline:CHIPSHOW_CRM_WIN_BASELINE };
}

async function savedView(tx: Tx, outcome: PublishedGeoOutcome, window?: GeoWindow) {
  const panel = await listPublishedGeoOutcomes(tx, {origin:outcome.origin, site:outcome.site, canonicalUrl:outcome.publishedUrl, ...window});
  const row = panel.outcomes.find(o => o.id === outcome.id);
  if (!row) throw new Error('Saved GEO registration missing: ' + outcome.id);
  return row;
}

export async function upsertPublishedGeoOutcome(
  db: Db,
  input: unknown,
  actor: string,
): Promise<ReconciledGeoOutcome> {
  const parsed = upsertPublishedGeoOutcomeCommand.parse(input);
  assertCleanInputs([parsed.id, parsed.draftId, parsed.publishReceiptId, parsed.publishedUrl, parsed.whatsappShortcode, ...parsed.linkedSeries]);
  assertSiteMatchesUrl(parsed.site, parsed.publishedUrl);
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const [draft] = await tx<DraftMeta[]>`
      SELECT id, version, status, document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh"
      FROM studio_drafts WHERE id = ${parsed.draftId} FOR SHARE`;
    if (!draft) throw Object.assign(new Error('稿件不存在'), { statusCode: 400 });
    if (parsed.draftVersion > draft.version) {
      throw Object.assign(
        new Error(`登记的稿件版本（v${parsed.draftVersion}）不能高于当前稿件最新版本（v${draft.version}）`),
        { statusCode: 400 },
      );
    }
    const { outcomes } = await readStoredState(tx);
    const urlKey = normalizedGeoUrl(parsed.publishedUrl);
    const index = parsed.id
      ? outcomes.findIndex(o => o.id === parsed.id)
      : outcomes.findIndex(o => o.draftId === parsed.draftId && o.draftVersion === parsed.draftVersion && o.origin === parsed.origin && normalizedGeoUrl(o.publishedUrl) === urlKey);
    const existing = index >= 0 ? outcomes[index] : undefined;
    if (existing && (!samePage(existing, parsed) || existing.draftId !== parsed.draftId)) throw new Conflict('登记 ID 已绑定其他稿件、页面或来源');
    const changedVersion = existing && existing.draftVersion !== parsed.draftVersion;
    const next: PublishedGeoOutcome = {
      id: existing?.id ?? parsed.id ?? 'geo-outcome-' + newUuid(),
      origin:parsed.origin, publishReceiptId:parsed.publishReceiptId ?? (changedVersion ? undefined : existing?.publishReceiptId),
      versionHistory:changedVersion ? [...existing.versionHistory ?? [], {draftVersion:existing.draftVersion, publishedAt:existing.publishedAt, publishReceiptId:existing.publishReceiptId}] : existing?.versionHistory,
      draftId: parsed.draftId,
      draftVersion: parsed.draftVersion,
      publishedUrl: parsed.publishedUrl,
      site: parsed.site,
      publishedAt: parsed.publishedAt,
      whatsappShortcode: parsed.whatsappShortcode ?? null,
      cadHookEnabled: parsed.cadHookEnabled,
      targetGeoTopicId: parsed.targetGeoTopicId ?? null,
      linkedSeries: [...new Set(parsed.linkedSeries)],
      citations: [],
      qualifiedInquiriesCount: existing?.qualifiedInquiriesCount ?? null,
      updatedAt: new Date().toISOString(),
    };
    const updated = index >= 0 ? outcomes.with(index, next) : [...outcomes, next];
    await writeSetting(tx, GEO_OUTCOMES_SETTINGS_KEY, updated, actor);
    await audit(actor, 'studio.seo_geo.upsert_outcome', 'studio-geo-outcome:' + next.id, null, existing ?? null, next, { db: tx });
    return savedView(tx,next);
  });
}

export async function recordAiCitationCheck(
  db: Db,
  outcomeId: string,
  input: unknown,
  actor: string,
  opts: { idempotencyKey?: string } = {},
): Promise<ReconciledGeoOutcome | null> {
  const parsed = recordCitationInputSchema.parse(input);
  assertCleanInputs([parsed.id, opts.idempotencyKey, parsed.citedUrl, parsed.query, parsed.competitorCited, parsed.notes]);
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const { outcomes, citations } = await readStoredState(tx);
    const index = outcomes.findIndex(o => o.id === outcomeId);
    if (index < 0) return null;
    const current = outcomes[index]!;
    if (parsed.origin && parsed.origin !== current.origin) throw Object.assign(new Error('引用来源与登记来源不匹配'), {statusCode:400});
    if (parsed.citedUrl && !/^https?:$/.test(new URL(parsed.citedUrl).protocol)) throw Object.assign(new Error('引用链接必须使用 HTTP(S)'),{statusCode:400});
    if (parsed.status === 'cited') {
      if (!parsed.citedUrl || !chipshowOwnedUrlSchema.safeParse(parsed.citedUrl).success) throw Object.assign(new Error('已引用需要同站证据链接'), {statusCode:400});
      assertSiteMatchesUrl(current.site,parsed.citedUrl);
      if (normalizedGeoUrl(parsed.citedUrl) !== normalizedGeoUrl(current.publishedUrl)) {
        throw Object.assign(new Error('引用证据必须指向此登记页面'), {statusCode:400});
      }
    }
    const { requestedId, fallbackId } = stableCitationIdentity(outcomeId, parsed, opts.idempotencyKey);
    if (requestedId) {
      const crossOutcome = citations.find(c => c.id === requestedId && c.outcomeId !== outcomeId);
      if (crossOutcome) {
        throw new Conflict(`引用观察 ID（${requestedId}）已归属其他页面记录，无法覆盖`);
      }
    }
    const normalizedQuery = normalizedCitationQuery(parsed.query);
    const trimmedKey = opts.idempotencyKey?.trim();
    const existingById = requestedId
      ? citations.findIndex(c => c.id === requestedId && c.outcomeId === outcomeId)
      : -1;
    const existingBySeenKey = trimmedKey
      ? citations.findIndex(c => c.outcomeId === outcomeId && c.seenKeys?.includes(trimmedKey))
      : -1;
    if (trimmedKey && (existingBySeenKey >= 0 || (existingById >= 0 && !parsed.id?.trim()))) {
      return savedView(tx,current);
    }
    const existingIndex = existingById >= 0
      ? existingById
      : citations.findIndex(
          c =>
            c.outcomeId === outcomeId
            && c.platform === parsed.platform
            && c.checkedAt === parsed.checkedAt
            && normalizedCitationQuery(c.query) === normalizedQuery
            && c.status === parsed.status,
        );
    const existing = existingIndex >= 0 ? citations[existingIndex] : undefined;
    const seenKeys = trimmedKey
      ? [...new Set([...(existing?.seenKeys ?? []), trimmedKey])]
      : existing?.seenKeys;
    const snapshot: StoredCitationCheck = {
      id: existing?.id ?? fallbackId,
      outcomeId,
      sampleCount:parsed.sampleCount, origin:current.origin,
      platform: parsed.platform,
      query: parsed.query,
      status: parsed.status,
      citedUrl: parsed.citedUrl ?? null,
      competitorCited: parsed.competitorCited ?? null,
      checkedAt: parsed.checkedAt,
      ...(parsed.notes ? { notes: parsed.notes } : {}),
      ...(seenKeys?.length ? { seenKeys } : {}),
    };
    const nextCitations = existingIndex >= 0
      ? citations.with(existingIndex, snapshot)
      : [...citations, snapshot];
    await writeSetting(tx, GEO_CITATIONS_SETTINGS_KEY, nextCitations, actor);
    await audit(actor, 'studio.seo_geo.record_citation', 'studio-geo-outcome:' + outcomeId, null, existing ?? null, {
      citationId: snapshot.id,
      deduplicated: existingIndex >= 0,
      platform: snapshot.platform,
      status: snapshot.status,
    }, { db: tx });
    return savedView(tx,current);
  });
}

export async function recordGscPageClickObservation(db: Db, input: unknown, actor: string) {
  const row = GscPageClickObservationSchema.parse(input);
  assertCleanInputs([row.id,row.property,row.canonicalUrl,row.sourceBatch]);
  assertSiteMatchesUrl(row.site,row.canonicalUrl);
  const propertyUrl = row.property.startsWith('sc-domain:') ? 'https://' + row.property.slice(10) : row.property;
  const property = chipshowOwnedUrlSchema.parse(propertyUrl);
  assertSiteMatchesUrl(row.site,property);
  const prefix = new URL(property);
  const canonical = new URL(row.canonicalUrl);
  if (row.property.startsWith('sc-domain:') ? row.property !== 'sc-domain:' + prefix.hostname ||
    !(canonical.hostname === prefix.hostname || canonical.hostname.endsWith('.' + prefix.hostname))
    : prefix.origin !== canonical.origin || !canonical.href.startsWith(prefix.href)) {
    throw Object.assign(new Error('GSC property does not cover this page'), {statusCode:400});
  }
  try {
    new Intl.DateTimeFormat('en', {timeZone:row.timezone});
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw Object.assign(new Error('Invalid GSC timezone'), {statusCode:400});
  }
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const {outcomes,clicks} = await readStoredState(tx);
    if (!outcomes.some(o => observationForPage(o,row))) throw Object.assign(new Error('该来源尚未登记此页面'), {statusCode:400});
    const sampleId = row.id ?? 'gsc-sample-' + sha256(JSON.stringify(row)).slice(0,24);
    // A pre-normalization snapshot can contain multiple tracking aliases for one window.
    clicks.sort((a,b) => Date.parse(b.observedAt) - Date.parse(a.observedAt));
    const index = clicks.findIndex(c => c.origin === row.origin && c.site === row.site && sameWindow(c,row)
      && normalizedGeoUrl(c.canonicalUrl) === normalizedGeoUrl(row.canonicalUrl) && c.granularity === row.granularity
      && (row.granularity === 'page_total' || c.sourceBatch === row.sourceBatch && c.id === sampleId));
    const existing = clicks[index];
    if (existing && Date.parse(existing.observedAt) > Date.parse(row.observedAt)) return existing;
    const updated = {...row, canonicalUrl:existing?.canonicalUrl ?? row.canonicalUrl, id:existing?.id ?? (row.granularity === 'query_sample' ? sampleId : row.id ?? 'gsc-' + newUuid())};
    if (existing && Date.parse(existing.observedAt) === Date.parse(row.observedAt) && existing.clicks !== row.clicks) {
      throw new Conflict('同一采集时刻存在不同点击数，请核对来源批次');
    }
    await writeSetting(tx,GEO_PAGE_CLICKS_SETTINGS_KEY,existing ? clicks.with(index,updated) : [...clicks,updated],actor);
    return updated;
  });
}

export async function recordQualifiedInquiryConfirmation(db: Db, outcomeId: string, input: unknown, actor: string, key?: string) {
  const row = qualifiedInquiryCommand.parse(input);
  assertCleanInputs([row.confirmationId,key]);
  const confirmationId = row.confirmationId ?? (key && 'crm-' + sha256(key).slice(0,24));
  if (!confirmationId) throw Object.assign(new Error('Confirmation ID or Idempotency-Key required'), {statusCode:400});
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const {outcomes,confirmations} = await readStoredState(tx);
    const outcome = outcomes.find(o => o.id === outcomeId);
    if (!outcome) return null;
    if (row.origin && row.origin !== outcome.origin) throw Object.assign(new Error('询盘来源与登记来源不匹配'), {statusCode:400});
    const keyHash = key && sha256(key);
    const matches = confirmations.filter(c => c.origin === outcome.origin
      && (c.confirmationId === confirmationId || keyHash && c.keys.includes(keyHash)));
    const previous = matches[0];
    if (previous) {
      const owner = outcomes.find(o => o.id === previous.outcomeId);
      if (!owner || !samePage(outcome,owner) || !sameWindow(row,previous) || previous.count !== row.count ||
        matches.length > 1 || row.confirmationId && previous.confirmationId !== row.confirmationId) {
        throw new Conflict('确认编号或幂等键已用于另一条核查');
      }
      if (keyHash && !previous.keys.includes(keyHash)) {
        const index = confirmations.indexOf(previous);
        await writeSetting(tx,GEO_INQUIRIES_SETTINGS_KEY,confirmations.with(index,{...previous,keys:[...previous.keys,keyHash]}),actor);
      }
    } else {
      const entry = {...row, outcomeId, confirmationId, origin:outcome.origin, keys:keyHash ? [keyHash] : []};
      await writeSetting(tx,GEO_INQUIRIES_SETTINGS_KEY,[...confirmations,entry],actor);
    }
    return savedView(tx,outcome,{windowStart:row.windowStart,windowEnd:row.windowEnd});
  });
}

export async function deletePublishedGeoOutcome(
  db: Db,
  outcomeId: string,
  actor: string,
): Promise<{ deleted: true; id: string } | null> {
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const { outcomes, citations, confirmations, clicks } = await readStoredState(tx);
    const existing = outcomes.find(o => o.id === outcomeId);
    if (!existing) return null;
    await writeSetting(tx, GEO_OUTCOMES_SETTINGS_KEY, outcomes.filter(o => o.id !== outcomeId), actor);
    const remainingCitations = citations.filter(c => c.outcomeId !== outcomeId);
    if (remainingCitations.length !== citations.length) {
      await writeSetting(tx, GEO_CITATIONS_SETTINGS_KEY, remainingCitations, actor);
    }
    const sibling = outcomes.find(o => o.id !== outcomeId && samePage(o,existing));
    const remaining = confirmations.flatMap(c => c.outcomeId !== outcomeId ? [c] : sibling ? [{...c,outcomeId:sibling.id}] : []);
    await writeSetting(tx,GEO_INQUIRIES_SETTINGS_KEY,remaining,actor);
    if (!sibling) await writeSetting(tx,GEO_PAGE_CLICKS_SETTINGS_KEY,clicks.filter(c => !observationForPage(existing,c)),actor);
    await audit(actor, 'studio.seo_geo.delete_outcome', 'studio-geo-outcome:' + outcomeId, null, existing, null, { db: tx });
    return { deleted: true, id: outcomeId };
  });
}
