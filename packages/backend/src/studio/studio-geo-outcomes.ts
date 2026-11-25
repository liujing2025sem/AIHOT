import { z } from 'zod';
import {
  AiCitationSnapshotSchema,
  CHIPSHOW_CRM_WIN_BASELINE,
  httpUrl,
  latestPlatformCitationStatus,
  PublishedGeoOutcomeSchema,
  recordAiCitationCheckCommand,
  summarizeGeoOutcomes,
  upsertPublishedGeoOutcomeCommand,
  type AiCitationSnapshot,
  type GeoOutcomesPanel,
  type PublishedGeoOutcome,
  type PublishedGeoOutcomeView,
} from '@aihot/contracts/studio-seo-geo';
import { audit, Conflict } from '../audit.ts';
import { sql, type Db, type Tx } from '../db.ts';
import { newUuid, sha256 } from '../lib/ids.ts';

export const GEO_OUTCOMES_SETTINGS_KEY = 'studio.geo_published_outcomes';
export const GEO_CITATIONS_SETTINGS_KEY = 'studio.geo_citation_checks';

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

const SITE_DOMAINS: Record<PublishedGeoOutcome['site'], string> = {
  global: 'chipshow.com',
  us: 'chipshowledusa.com',
  eu: 'chipshow.eu',
};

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
    const text = raw.normalize('NFKC');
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
  const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
  const expected = SITE_DOMAINS[site];
  if (host !== expected && !host.endsWith('.' + expected)) {
    throw Object.assign(
      new Error(`发布站点（${site}）与发布链接域名（${host}）不匹配，应属于 ${expected}`),
      { statusCode: 400 },
    );
  }
}

function normalizeUrlKey(url: string): string {
  const parsed = new URL(url);
  return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/+$/, '') || '/'}${parsed.search}`;
}

function normalizeCitationQuery(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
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
  // Missing row is legitimately empty; any present row must validate strictly or fail closed so
  // subsequent writes never silently overwrite valid historical records with [].
  if (!byKey.has(key)) return [];
  const parsed = schema.safeParse(byKey.get(key));
  if (!parsed.success) {
    throw new CorruptedGeoOutcomesError(key, formatValidationIssues(parsed.error.issues));
  }
  return parsed.data;
}

async function readStoredState(db: Db) {
  const rows = await db<{ key: string; value: unknown }[]>`
    SELECT key, value FROM settings WHERE key IN (${GEO_OUTCOMES_SETTINGS_KEY}, ${GEO_CITATIONS_SETTINGS_KEY})`;
  const byKey = new Map(rows.map(r => [r.key, r.value]));
  return {
    outcomes: parseStoredCollection(byKey, GEO_OUTCOMES_SETTINGS_KEY, outcomesListSchema),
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
    normalizeCitationQuery(parsed.query),
    parsed.status,
  ].join('\0');
  return { requestedId: null, fallbackId: 'geo-cite-' + sha256(fingerprint).slice(0, 24) };
}

function toOutcomeView(
  outcome: PublishedGeoOutcome,
  checks: readonly StoredCitationCheck[],
  draft?: DraftMeta,
): PublishedGeoOutcomeView {
  const citations: AiCitationSnapshot[] = checks.length
    ? checks.map(({ outcomeId: _outcomeId, seenKeys: _seenKeys, ...snapshot }) => snapshot)
    : outcome.citations;
  const latestApprovedDraftVersion = draft?.status === 'approved' ? draft.version : null;
  return {
    ...outcome,
    citations,
    latestApprovedDraftVersion,
    needsRepublishSync: latestApprovedDraftVersion !== null && latestApprovedDraftVersion > outcome.draftVersion,
    draftTitleEn: draft?.titleEn ?? null,
    draftTitleZh: draft?.titleZh ?? null,
    platformStatus: latestPlatformCitationStatus(citations),
  };
}

export async function listPublishedGeoOutcomes(db: Db = sql): Promise<GeoOutcomesPanel> {
  const { outcomes, citations } = await readStoredState(db);
  const draftIds = [...new Set(outcomes.map(o => o.draftId))];
  const drafts = draftIds.length
    ? await db<DraftMeta[]>`
        SELECT id, version, status, document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh"
        FROM studio_drafts WHERE id IN ${db(draftIds)}`
    : [];
  const draftById = new Map(drafts.map(d => [d.id, d]));
  const checksByOutcome = new Map<string, StoredCitationCheck[]>();
  for (const check of citations) {
    const list = checksByOutcome.get(check.outcomeId) ?? [];
    list.push(check);
    checksByOutcome.set(check.outcomeId, list);
  }
  const views = outcomes
    .map(o => toOutcomeView(o, checksByOutcome.get(o.id) ?? [], draftById.get(o.draftId)))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)
      || (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '')
      || a.id.localeCompare(b.id));
  return {
    summary: summarizeGeoOutcomes(views),
    outcomes: views,
    crmBaseline: CHIPSHOW_CRM_WIN_BASELINE,
  };
}

export async function upsertPublishedGeoOutcome(
  db: Db,
  input: unknown,
  actor: string,
): Promise<PublishedGeoOutcomeView> {
  const parsed = upsertPublishedGeoOutcomeCommand.parse(input);
  assertCleanInputs([parsed.id, parsed.whatsappShortcode, ...parsed.linkedSeries]);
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
    const { outcomes, citations } = await readStoredState(tx);
    const urlKey = normalizeUrlKey(parsed.publishedUrl);
    const index = parsed.id
      ? outcomes.findIndex(o => o.id === parsed.id)
      : outcomes.findIndex(o => o.draftId === parsed.draftId && normalizeUrlKey(o.publishedUrl) === urlKey);
    const existing = index >= 0 ? outcomes[index] : undefined;
    const next: PublishedGeoOutcome = {
      id: existing?.id ?? parsed.id ?? 'geo-outcome-' + newUuid(),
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
      qualifiedInquiriesCount: parsed.qualifiedInquiriesCount !== undefined
        ? parsed.qualifiedInquiriesCount
        : (existing?.qualifiedInquiriesCount ?? null),
      updatedAt: new Date().toISOString(),
    };
    const updated = index >= 0 ? outcomes.with(index, next) : [...outcomes, next];
    await writeSetting(tx, GEO_OUTCOMES_SETTINGS_KEY, updated, actor);
    await audit(actor, 'studio.seo_geo.upsert_outcome', 'studio-geo-outcome:' + next.id, null, existing ?? null, next, { db: tx });
    return toOutcomeView(next, citations.filter(c => c.outcomeId === next.id), draft);
  });
}

export async function recordAiCitationCheck(
  db: Db,
  outcomeId: string,
  input: unknown,
  actor: string,
  opts: { idempotencyKey?: string } = {},
): Promise<PublishedGeoOutcomeView | null> {
  const parsed = recordCitationInputSchema.parse(input);
  assertCleanInputs([parsed.id, parsed.query, parsed.competitorCited, parsed.notes]);
  if (parsed.citedUrl && !httpUrl(parsed.citedUrl)) {
    throw Object.assign(new Error('引用链接必须为 http(s) 地址'), { statusCode: 400 });
  }
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const { outcomes, citations } = await readStoredState(tx);
    const index = outcomes.findIndex(o => o.id === outcomeId);
    if (index < 0) return null;
    const current = outcomes[index]!;
    const { requestedId, fallbackId } = stableCitationIdentity(outcomeId, parsed, opts.idempotencyKey);
    if (requestedId) {
      const crossOutcome = citations.find(c => c.id === requestedId && c.outcomeId !== outcomeId);
      if (crossOutcome) {
        throw new Conflict(`引用观察 ID（${requestedId}）已归属其他页面记录，无法覆盖`);
      }
    }
    const normalizedQuery = normalizeCitationQuery(parsed.query);
    const trimmedKey = opts.idempotencyKey?.trim();
    const existingById = requestedId
      ? citations.findIndex(c => c.id === requestedId && c.outcomeId === outcomeId)
      : -1;
    const existingBySeenKey = trimmedKey
      ? citations.findIndex(c => c.outcomeId === outcomeId && c.seenKeys?.includes(trimmedKey))
      : -1;
    // Exact Idempotency-Key replay (whether matched by seenKeys with or without explicit observation id, or by primary key-derived id):
    // return current view with zero side effects or inquiry regression.
    if (trimmedKey && (existingBySeenKey >= 0 || (existingById >= 0 && !parsed.id?.trim()))) {
      const [draft] = await tx<DraftMeta[]>`
        SELECT id, version, status, document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh"
        FROM studio_drafts WHERE id = ${current.draftId}`;
      return toOutcomeView(current, citations.filter(c => c.outcomeId === outcomeId), draft);
    }
    const existingIndex = existingById >= 0
      ? existingById
      : citations.findIndex(
          c =>
            c.outcomeId === outcomeId
            && c.platform === parsed.platform
            && c.checkedAt === parsed.checkedAt
            && normalizeCitationQuery(c.query) === normalizedQuery
            && c.status === parsed.status,
        );
    const existing = existingIndex >= 0 ? citations[existingIndex] : undefined;
    const seenKeys = trimmedKey
      ? [...new Set([...(existing?.seenKeys ?? []), trimmedKey])]
      : existing?.seenKeys;
    const snapshot: StoredCitationCheck = {
      id: existing?.id ?? fallbackId,
      outcomeId,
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
    let nextOutcome = current;
    if (parsed.qualifiedInquiriesCount !== undefined) {
      nextOutcome = { ...current, qualifiedInquiriesCount: parsed.qualifiedInquiriesCount, updatedAt: new Date().toISOString() };
      await writeSetting(tx, GEO_OUTCOMES_SETTINGS_KEY, outcomes.with(index, nextOutcome), actor);
    }
    await audit(actor, 'studio.seo_geo.record_citation', 'studio-geo-outcome:' + outcomeId, null, existing ?? null, {
      citationId: snapshot.id,
      deduplicated: existingIndex >= 0,
      platform: snapshot.platform,
      status: snapshot.status,
      qualifiedInquiriesCount: nextOutcome.qualifiedInquiriesCount,
    }, { db: tx });
    const [draft] = await tx<DraftMeta[]>`
      SELECT id, version, status, document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh"
      FROM studio_drafts WHERE id = ${nextOutcome.draftId}`;
    return toOutcomeView(nextOutcome, nextCitations.filter(c => c.outcomeId === outcomeId), draft);
  });
}

export async function deletePublishedGeoOutcome(
  db: Db,
  outcomeId: string,
  actor: string,
): Promise<{ deleted: true; id: string } | null> {
  return inTx(db, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const { outcomes, citations } = await readStoredState(tx);
    const existing = outcomes.find(o => o.id === outcomeId);
    if (!existing) return null;
    await writeSetting(tx, GEO_OUTCOMES_SETTINGS_KEY, outcomes.filter(o => o.id !== outcomeId), actor);
    const remainingCitations = citations.filter(c => c.outcomeId !== outcomeId);
    if (remainingCitations.length !== citations.length) {
      await writeSetting(tx, GEO_CITATIONS_SETTINGS_KEY, remainingCitations, actor);
    }
    await audit(actor, 'studio.seo_geo.delete_outcome', 'studio-geo-outcome:' + outcomeId, null, existing, null, { db: tx });
    return { deleted: true, id: outcomeId };
  });
}
