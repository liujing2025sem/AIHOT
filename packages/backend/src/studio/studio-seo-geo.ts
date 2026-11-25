import {
  buildCadConversionCalloutEn, buildLlmsTxtEntry, buildPreBidChecklistEn, buildRfiClarificationBlockEn,
  CHIPSHOW_DEFAULT_GEO_PERSONAS, evaluateCommercialConversionReadiness, evaluateProjectBidMaterialCheck,
  evidenceIdentitySchema, geoPersonaListSchema, httpUrl, saveGeoPersonasCommand,
  CHIPSHOW_STRATEGIC_LANES, chipshowPageOwnership, classifyChipshowLane, evaluateSeoGeoReadiness,
  recordPersonaPreflightCommand, type BoundProjectMaterial, type PersonaJudgment, type DraftOption,
  type ProjectBidCheckInput, type ProjectContextInput, type PublishedGeoOutcomeView,
  type SeoGeoBoardOptions, type ScopedSeoGeoBoard, type StructuredEvidenceRef,
  signalCommand, summarizeGlobalStudioReceipts, type GlobalReceiptAttemptInput, type GscRow, type SearchBatch,
  type SeedCounts, type SemrushRow, type SeoGeoBoardResponse, type SeoGeoDraftAuditInput, type SignalKind, type WithdrawSeedCounts,
} from '@aihot/contracts/studio-seo-geo';
import { audit, Conflict } from '../audit.ts';
import { sql, type Tx } from '../db.ts';
import { newUuid, sha256 } from '../lib/ids.ts';
import { demandProfiles, DemandCsvError } from './studio-demand.ts';
import { demandCsvFields, demandCsvOptions, parseDemandCsv, piiCode } from './studio-demand-csv.ts';
import {
  deletePublishedGeoOutcome, listPublishedGeoOutcomes, recordAiCitationCheck, upsertPublishedGeoOutcome,
} from './studio-geo-outcomes.ts';
import { loadSourceCatalog } from './source-catalog.ts';
export {
  CorruptedGeoOutcomesError, deletePublishedGeoOutcome, GEO_CITATIONS_SETTINGS_KEY, GEO_OUTCOMES_SETTINGS_KEY,
  listPublishedGeoOutcomes, recordAiCitationCheck, upsertPublishedGeoOutcome,
} from './studio-geo-outcomes.ts';
export const saveStudioGeoOutcome = (input: unknown, actor: string) => upsertPublishedGeoOutcome(sql, input, actor);
export const saveStudioAiCitationCheck = (outcomeId: string, input: unknown, actor: string, opts?: { idempotencyKey?: string }) =>
  recordAiCitationCheck(sql, outcomeId, input, actor, opts);
export const removeStudioGeoOutcome = (outcomeId: string, actor: string) => deletePublishedGeoOutcome(sql, outcomeId, actor);

type Signal = { kind: SignalKind; query: string; page: string; position: number; period: string | null;
  clicks: number | null; impressions: number | null; volume: number | null };
type QuestionDoc = { question: string; question_en?: string; keywords: string[]; keywords_en?: string[]; keywords_zh?: string[];
  active: boolean; existing_url: string; requires_first_party: boolean; content_type: string };
type Question = { id: string; version: number; document: QuestionDoc };
const weeklyKey = 'studio.recommendations.weekly_limit', daysKey = 'studio.recommendations.lookback_days';
const baselineFingerprints = {
  inquiry: sha256('chipshow-seo-geo-baseline-v2:inquiry'),
  semrush: sha256('chipshow-seo-geo-baseline-v2:semrush'),
};
const signalKey = (s: Signal) => 'seo-geo-signal:' + sha256(`${s.kind}:${s.query.toLowerCase()}:${s.page}`).slice(0, 24);
const questionTitle = (query: string) => `围绕“${query.slice(0, 420)}”，采购与工程落地前需要核对哪些条件与参数？`;
const normalize = (text: string) => text.trim().toLowerCase();
const terms = (doc: QuestionDoc) => [...doc.keywords, ...(doc.keywords_en ?? []), ...(doc.keywords_zh ?? [])];
const laneOf = (s: Signal) => classifyChipshowLane(s.query + ' ' + s.page);
const readQuestions = (tx: Tx) => tx<Question[]>`SELECT id, version, document, updated_at FROM studio_questions ORDER BY updated_at DESC, id`;

function questionIndex(rows: Question[]) {
  const keyword = new Map<string, Question>(), title = new Map<string, Question>(), pages = new Map<string, Question[]>();
  for (const q of rows) {
    for (const term of terms(q.document).map(normalize)) if (!keyword.has(term)) keyword.set(term, q);
    title.set(normalize(q.document.question), q);
    const url = q.document.existing_url;
    if (!pages.has(url)) pages.set(url, []);
    pages.get(url)!.push(q);
  }
  return (s: Signal, allowPageOnly: boolean) => {
    const exact = keyword.get(normalize(s.query)) ?? title.get(normalize(questionTitle(s.query)));
    if (exact) return exact;
    const candidates = pages.get(s.page);
    if (!candidates) return undefined;
    const tokens = new Set(normalize(s.query).match(/[\p{L}\p{N}]+/gu));
    return candidates.find(q => terms(q.document).some(t => normalize(t).split(/\s+/).some(word => tokens.has(word))))
      ?? (allowPageOnly ? candidates[0] : undefined);
  };
}

// Imports may backfill older periods. Preserve the original label, including its market.
function latestPeriod(rows: {period: string | null}[]) {
  let latest: string | null = null, latestDate = '';
  for (const {period} of rows) {
    if (!period) continue;
    const date = period.match(/^\d{4}-\d{2}(?:-\d{2})?/)?.[0] ?? '';
    if (latest === null || date > latestDate) { latest = period; latestDate = date; }
  }
  return latest;
}

function questionCounts(questions: Question[]) {
  const active = questions.filter(q => q.document.active).map(({document: d}) => ({
    lane: classifyChipshowLane([d.question, d.question_en, ...terms(d)].join(' ')), blank: !d.existing_url.trim(),
  }));
  const byLane = Object.fromEntries(CHIPSHOW_STRATEGIC_LANES.map(l => [l.key, active.filter(q => q.lane === l.key).length])) as SeoGeoBoardResponse['questions']['byLane'];
  const geoGapCount = active.filter(q => q.blank).length;
  return { summary: { totalQuestions: questions.length, activeQuestions: active.length, boundExistingUrlCount: active.length - geoGapCount, geoGapCount, byLane },
    blankByLane: (lane: string) => active.filter(q => q.lane === lane && q.blank).length };
}

async function searchBatches(tx: Tx) {
  const batches = await tx<(Omit<SearchBatch,'created_at'> & {created_at: Date})[]>`
    SELECT id, kind, row_count, created_at FROM studio_import_batches WHERE kind IN ('gsc','semrush') ORDER BY created_at DESC, id`;
  return batches.map(b => ({ ...b, created_at: b.created_at.toISOString() }));
}

async function searchPanels(tx: Tx, questions: Question[], counts: ReturnType<typeof questionCounts>, batches: SearchBatch[]) {
  const signals = await tx<{ id: string; record: Signal }[]>`
    SELECT s.id, s.record FROM studio_search_signals s JOIN studio_import_batches b ON b.id=s.batch_id
    WHERE b.kind IN ('gsc','semrush') ORDER BY b.created_at DESC, b.id, s.id`;
  const cards = await tx<{id: string; question_id: string; input_key: string}[]>`
    SELECT id, question_id, input_key FROM studio_recommendations WHERE question_id IS NOT NULL ORDER BY updated_at, id`;
  const byQuestion = new Map(cards.map(c => [c.question_id, c.id])), byKey = new Map(cards.map(c => [c.input_key, c.id]));
  const findQuestion = questionIndex(questions);
  const gsc: GscRow[] = [], semrush: SemrushRow[] = [];
  for (const { id, record: s } of signals) {
    const { query, page, position, period } = s, ownership = chipshowPageOwnership(page);
    const q = findQuestion(s, true);
    const common = { id, query, page, position, period, ownership, lane: laneOf(s),
      matchedQuestionId: q?.id ?? null, matchedRecommendationId: byKey.get(signalKey(s)) ?? (q && byQuestion.get(q.id)) ?? null };
    if (s.kind === 'gsc') {
      const { clicks, impressions } = s;
      const ctr = impressions && impressions > 0 && clicks !== null ? clicks / impressions : null;
      const lowCtrHighImpression = impressions !== null && impressions >= 100 && ctr !== null && ctr < 0.02;
      const opportunityKind = position >= 4 && position <= 20 ? 'striking_distance' : lowCtrHighImpression ? 'low_ctr' : position <= 3 ? 'defend_top3' : 'deep_rank';
      gsc.push({ ...common, clicks, impressions, ctr, lowCtrHighImpression, opportunityKind });
    } else {
      const competitorGap = (ownership === 'competitor' && position <= 10) || (ownership === 'own' && position > 10);
      semrush.push({ ...common, volume: s.volume, competitorGap });
    }
  }
  const lanes = CHIPSHOW_STRATEGIC_LANES.map(lane => ({ ...lane,
    ownSignalCount: semrush.filter(s => s.lane === lane.key && s.ownership === 'own').length,
    competitorGapCount: semrush.filter(s => s.lane === lane.key && s.competitorGap).length,
    totalQuestionCount: counts.summary.byLane[lane.key],
    blankGapQuestionCount: counts.blankByLane(lane.key),
  }));
  const striking = (r: GscRow) => r.opportunityKind === 'striking_distance';
  return {
    gscPanel: { totalRows: gsc.length, latestPeriod: latestPeriod(gsc), strikingDistanceCount: gsc.filter(striking).length,
      lowCtrHighImpressionCount: gsc.filter(r => r.lowCtrHighImpression).length, batches: batches.filter(b => b.kind === 'gsc'),
      rows: gsc.sort((a,b) => Number(striking(b)) - Number(striking(a)) || (b.impressions ?? -1) - (a.impressions ?? -1) || a.position - b.position).slice(0,100) },
    semrushPanel: { totalRows: semrush.length, latestPeriod: latestPeriod(semrush), competitorGapCount: semrush.filter(r => r.competitorGap).length,
      lanes, batches: batches.filter(b => b.kind === 'semrush'),
      rows: semrush.sort((a,b) => Number(b.competitorGap) - Number(a.competitorGap) || (b.volume ?? -1) - (a.volume ?? -1) || a.position - b.position).slice(0,100) },
  };
}

async function receiptLedger(tx: Tx, window: NonNullable<SeoGeoBoardOptions['window']>) {
  const timeFilter = window === 'all' ? tx`` : tx`AND a.started_at >= now() - ${window === '7d' ? '7 days' : '30 days'}::interval`;
  const studio = await tx<GlobalReceiptAttemptInput[]>`
    SELECT a.receipt_id AS "receiptId", a.attempt, r.purpose, r.subject, a.service, a.model, a.status,
      a.cost::text AS cost, a.currency, a.cost_basis AS "costBasis"
    FROM receipt_attempts a JOIN receipts r ON r.id=a.receipt_id
    WHERE (starts_with(r.purpose,'studio_') OR starts_with(coalesce(r.subject,''),'studio-')) ${timeFilter} ORDER BY a.receipt_id, a.attempt`;
  const pipeline = await tx<GlobalReceiptAttemptInput[]>`
    WITH groups AS (
      SELECT r.purpose, a.status, a.cost_basis, CASE WHEN a.cost IS NOT NULL THEN nullif(a.currency,'') END AS currency,
        sum(a.cost)::text AS amount, count(*)::int AS calls, min(a.service) AS service
      FROM receipt_attempts a JOIN receipts r ON r.id=a.receipt_id
      WHERE NOT (starts_with(r.purpose,'studio_') OR starts_with(coalesce(r.subject,''),'studio-')) ${timeFilter}
      GROUP BY r.purpose, a.status, a.cost_basis, CASE WHEN a.cost IS NOT NULL THEN nullif(a.currency,'') END
    )
    SELECT (-row_number() OVER (ORDER BY purpose, currency, cost_basis, status))::int AS "receiptId",
      1 AS attempt, calls AS "attemptCount", purpose, null::text AS subject, service, null::text AS model,
      status, CASE WHEN currency IS NOT NULL THEN amount END AS cost, currency, cost_basis AS "costBasis" FROM groups`;
  const draftRows = await tx<{id: string; task_id: string}[]>`SELECT id, task_id FROM studio_drafts`;
  const counts = new Map<string, number>();
  for (const d of draftRows) counts.set(d.task_id, (counts.get(d.task_id) ?? 0) + 1);
  const tasks = await tx<{id: string; state: string; card_id: string | null}[]>`
    SELECT id, state, nullif(request#>>'{editorial_plan,card_id}', '') AS card_id FROM studio_tasks`;
  const recs = await tx<{id: string; task_id: string | null}[]>`SELECT id, task_id FROM studio_recommendations`;
  const recommendations = new Map(recs.map(r => [r.id, {taskId: r.task_id, draftCount: counts.get(r.task_id ?? '') ?? 0}]));
  for (const task of tasks) {
    const card = task.card_id && recommendations.get(task.card_id);
    if (card && task.id !== card.taskId) card.draftCount += counts.get(task.id) ?? 0;
  }
  return summarizeGlobalStudioReceipts([...studio, ...pipeline], {
    draftIds: new Set(draftRows.map(d => d.id)),
    tasks: new Map(tasks.map(t => [t.id, {state: t.state, draftCount: counts.get(t.id) ?? 0}])),
    recommendations,
  });
}

async function draftAudits(tx: Tx) {
  const rows = await tx<(Omit<SeoGeoDraftAuditInput,'updatedAt'> & {updatedAt: Date})[]>`
    SELECT d.id AS "draftId", d.task_id AS "taskId", d.version, d.status, d.updated_at AS "updatedAt",
      d.document->>'title_en' AS "titleEn", d.document->>'title_zh' AS "titleZh", d.document->>'body_en' AS "bodyEn",
      d.document->>'meta_description_en' AS "metaDescriptionEn", d.document->>'keyword_hypothesis' AS "keywordHypothesis",
      d.document#>>'{source,url}' AS "sourceUrl", d.document#>>'{source,published_at}' AS "sourcePublishedAt",
      coalesce(nullif(t.request#>>'{editorial_plan,existing_url}',''), t.request#>>'{pitch,existing_url}', '') AS "existingUrl",
      (d.document->>'brief' IS NOT NULL) AS "isNewsBrief",
      coalesce(nullif(d.document->'evidence','null'),'[]') AS evidence, coalesce(nullif(d.document->'figures','null'),'[]') AS figures
    FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id ORDER BY d.updated_at DESC, d.id LIMIT 50`;
  return rows.map(row => {
    const { draftId, taskId, version, status, titleEn, titleZh } = row, updatedAt = row.updatedAt.toISOString();
    return { draftId, taskId, version, status, titleEn, titleZh, updatedAt, ...evaluateSeoGeoReadiness({...row, updatedAt}) };
  });
}

const personasKey = 'studio.geo_personas';
export async function saveStudioGeoPersonas(input: unknown, actor: string) {
  const parsed = saveGeoPersonasCommand.parse(input);
  return sql.begin(async tx => {
    if ('reset' in parsed) {
      await tx`DELETE FROM settings WHERE key=${personasKey}`;
      await audit(actor, 'studio.seo_geo.reset_personas', 'studio-seo-geo:personas', null, null, null, {db: tx});
      return { personas: [...CHIPSHOW_DEFAULT_GEO_PERSONAS], customized: false };
    }
    const { personas } = parsed, serialized = JSON.stringify(personas);
    const issue = piiCode(serialized) || (/\b(?:aihot|unishine|unishineled|hemao)\b|禾茂/i.test(serialized) && '请删除其他品牌或内部品牌名称')
      || (new Set(personas.map(p => p.id)).size !== personas.length && '画像 ID 必须唯一');
    if (issue) throw Object.assign(new Error(String(issue)), {statusCode: 400});
    await tx`INSERT INTO settings(key, value, updated_by) VALUES(${personasKey}, ${tx.json(personas)}, ${actor})
      ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=now()`;
    await audit(actor, 'studio.seo_geo.save_personas', 'studio-seo-geo:personas', null, null, {ids: personas.map(p => p.id)}, {db: tx});
    return { personas, customized: true };
  });
}

const preflightAction = 'studio.seo_geo.persona_preflight';
export async function recordStudioPersonaPreflight(input: unknown, actor: string) {
  const { draftId, personaId, rating, rationale, buyerReactionText } = recordPersonaPreflightCommand.parse(input);
  const fields = [personaId, rationale, buyerReactionText];
  const issue = fields.map(piiCode).find(Boolean)
    || (/aihot|unishine|hemao|禾茂/i.test([draftId, ...fields].join('\n').normalize('NFKC')) && '请删除其他品牌或内部品牌名称');
  if (issue) throw Object.assign(new Error(issue), {statusCode: 400});
  return sql.begin(async tx => {
    const [draft] = await tx`SELECT id FROM studio_drafts WHERE id=${draftId} FOR SHARE`;
    if (!draft) throw Object.assign(new Error('稿件不存在'), {statusCode: 400});
    const after = { personaId, rating, rationale, buyerReactionPreview: buyerReactionText.slice(0, 180) };
    await audit(actor, preflightAction, 'studio-draft:' + draftId, null, null, after, {db: tx});
    return after;
  });
}

const listDraftOptions = (tx: Tx) => tx<DraftOption[]>`
  SELECT id AS "draftId", document->>'title_en' AS "titleEn", document->>'title_zh' AS "titleZh", version, status
  FROM studio_drafts ORDER BY updated_at DESC, id LIMIT 100`;

type PreflightDraftRow = DraftOption & {
  bodyEn: string;
  metaDescriptionEn: string | null;
  sourceUrl: string | null;
  existingUrl: string | null;
  evidence: unknown;
  evidenceIdentitiesRaw: unknown;
  taskRequest: unknown;
  recommendationCatalogRefs: unknown;
};

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function collectRawCatalogRefs(taskRequest: unknown, recommendationCatalogRefs: unknown): Record<string, unknown>[] {
  const req = asRecord(taskRequest);
  const plan = asRecord(req?.editorial_plan);
  // When the authoritative DB recommendation card explicitly stores catalog_refs (even []), use ONLY those so cleared/stale task copies cannot leak back.
  const sources = Array.isArray(recommendationCatalogRefs)
    ? recommendationCatalogRefs
    : (Array.isArray(plan?.catalog_refs) ? plan.catalog_refs : []);
  const out: Record<string, unknown>[] = [];
  const seen = new Set<string>();
  for (const item of sources) {
    const rec = asRecord(item);
    if (!rec) continue;
    const key = asString(rec.key) ?? asString(rec.source_key) ?? asString(rec.id) ?? asString(rec.sourceUrl) ?? asString(rec.source_url) ?? JSON.stringify(rec);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rec);
  }
  return out;
}

function normalizeCatalogReuseMode(
  rawReuse: string | null,
  identity: string,
): StructuredEvidenceRef['reuseMode'] {
  if (identity === 'BENCHMARK_ONLY' || rawReuse === 'benchmark_internal_only') return 'benchmark_internal_only';
  if (rawReuse === 'verbatim_permitted') return 'verbatim_permitted';
  if (
    rawReuse === 'restricted_verify_license'
    || rawReuse === 'standard_link_only_no_mirror'
    || rawReuse === 'member_or_paywall_no_mirror'
  ) return 'restricted_verify_license';
  if (
    rawReuse === 'link_and_summary'
    || rawReuse === 'link_and_original_summary'
    || rawReuse === 'public_notice_attribution'
    || rawReuse === 'own_site_reference'
  ) return 'link_and_summary';
  return undefined;
}

function normalizeCatalogJurisdiction(
  rawJurisdiction: string | null,
  rawRegion: string | null,
): ProjectContextInput['jurisdiction'] {
  const j = (rawJurisdiction ?? '').trim();
  if (j === 'US' || j === 'CA' || j === 'US_CA' || j === 'EU' || j === 'UK' || j === 'EU_UK' || j === 'GLOBAL' || j === 'UNKNOWN') {
    return j;
  }
  if (/\b(?:canada|ontario|quebec|bc)\b|加拿大/i.test(j) && /\b(?:us|usa|united states)\b|美国/i.test(j)) return 'US_CA';
  if (/\b(?:canada|ontario|quebec)\b|加拿大/i.test(j)) return 'CA';
  if (/\b(?:us|usa|united states|federal|oregon|california|texas|florida|new york)\b|美国|联邦/i.test(j)) return 'US';
  if (/\b(?:uk|united kingdom|britain|england|scotland)\b|英国/i.test(j)) return 'UK';
  if (/\b(?:eu|europe|france|germany|netherlands|spain|italy|sweden|poland|belgium)\b|欧盟|欧洲|法国|德国|荷兰/i.test(j)) return 'EU';
  if (rawRegion === 'NA') return 'US_CA';
  if (rawRegion === 'EU') return 'EU_UK';
  if (rawRegion === 'GLOBAL') return 'GLOBAL';
  return undefined;
}

function inferScenarioFromText(text: string): ProjectContextInput['scenario'] {
  // Match concrete application/venue nouns before standard codes so indoor/commercial articles discussing EN 12966 are never misclassified as roadway VMS.
  if (/\b(?:billboard|dooh|outdoor(?:\s+digital)?\s+sign(?:age)?|exterior\s+led)\b|户外广告|广告牌/i.test(text)) return 'outdoor_dooh';
  if (/\b(?:indoor|retail|lobby|conference|control room|convention(?:\s+center)?)\b|室内|零售|会议|会展中心/i.test(text)) return 'commercial_indoor';
  if (/\b(?:stadium|arena|rental|stage|ballpark|courtyard)\b|体育场|体育馆|舞台|租赁/i.test(text)) return 'stadium_rental';
  if (/\b(?:vms|dms|highway|roadway|motorway|freeway|traffic\s+(?:sign|display|gantry)|variable\s+message|dynamic\s+message)\b|高速|道路|情报板|诱导屏/i.test(text)) return 'roadway_vms';
  return undefined;
}

function hostOf(rawUrl: string): string | null {
  const parsed = URL.parse(rawUrl);
  return parsed ? parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '') : null;
}

function normalizeCompareUrl(rawUrl: string): string | null {
  const parsed = URL.parse(rawUrl.trim());
  if (!parsed) return null;
  parsed.hash = '';
  const pathClean = parsed.pathname.replace(/\/+$/, '') || '/';
  return `${parsed.protocol}//${parsed.hostname.toLowerCase().replace(/^www\./, '')}${parsed.port ? ':' + parsed.port : ''}${pathClean}${parsed.search}`;
}

function classifySourceUrlFromCatalog(
  safeSourceUrl: string,
  catalogRefs: readonly Record<string, unknown>[],
): { identity: StructuredEvidenceRef['identity']; verificationStatus: NonNullable<StructuredEvidenceRef['verificationStatus']>; reuseMode?: StructuredEvidenceRef['reuseMode'] } {
  if (chipshowPageOwnership(safeSourceUrl) === 'own') {
    return { identity: 'SPEC_CATALOG_BOUND', verificationStatus: 'verified_primary' };
  }
  const normalizedSource = normalizeCompareUrl(safeSourceUrl);
  const sourceHost = hostOf(safeSourceUrl);
  for (const ref of catalogRefs) {
    const refUrl = asString(ref.sourceUrl) ?? asString(ref.source_url) ?? asString(ref.url);
    if (!refUrl) continue;
    const sameUrl = refUrl.trim() === safeSourceUrl || (normalizedSource !== null && normalizeCompareUrl(refUrl) === normalizedSource);
    if (!sameUrl) continue;
    const rawId = asString(ref.evidenceIdentity) ?? asString(ref.evidence_identity) ?? asString(ref.identity);
    const parsedId = rawId ? evidenceIdentitySchema.safeParse(rawId) : null;
    if (parsedId?.success) {
      const rawStatus = asString(ref.verificationStatus) ?? asString(ref.verification_status);
      // Missing verificationStatus on a card ref stays unverified rather than implicitly promoted to verified_primary.
      const verificationStatus = (rawStatus === 'verified_primary' || rawStatus === 'verified_secondary' || rawStatus === 'archive_only' || rawStatus === 'unverified')
        ? rawStatus
        : 'unverified';
      const reuseMode = parsedId.data === 'BENCHMARK_ONLY' ? 'benchmark_internal_only' as const : undefined;
      return { identity: parsedId.data, verificationStatus, reuseMode };
    }
  }
  if (sourceHost) {
    try {
      const catalog = loadSourceCatalog();
      // Match procurement examples by exact normalized URL only so an unrelated notice hosted on the same portal (e.g. bidlocker.us) cannot inherit another notice's verification status.
      const matchedExample = catalog.procurementExamples.find(
        ex => ex.sourceUrl === safeSourceUrl || (normalizedSource !== null && normalizeCompareUrl(ex.sourceUrl) === normalizedSource),
      );
      if (matchedExample) {
        return { identity: matchedExample.evidenceIdentity, verificationStatus: matchedExample.verificationStatus };
      }
      const matchedSite = catalog.websites.find(site => {
        const urls = [site.homeUrl, site.entryUrl].filter((u): u is string => Boolean(u));
        return urls.some(u => {
          const h = hostOf(u);
          return h && (sourceHost === h || sourceHost.endsWith('.' + h));
        });
      });
      if (matchedSite) {
        return {
          identity: matchedSite.evidenceIdentity,
          verificationStatus: matchedSite.verificationStatus,
          reuseMode: matchedSite.evidenceIdentity === 'BENCHMARK_ONLY' ? 'benchmark_internal_only' : undefined,
        };
      }
    } catch {
      // Catalog file unavailable in synthetic unit environment; fall through cleanly.
    }
  }
  // Unlisted external URLs stay unverified until explicitly matched to a verified catalog authority or own Chipshow page.
  return { identity: 'EXTERNAL_AUTHORITY_REF', verificationStatus: 'unverified' };
}

function extractStructuredEvidence(row: PreflightDraftRow): {
  structuredEvidenceRefs: StructuredEvidenceRef[];
  evidenceIdentities: string[];
  catalogRefs: Record<string, unknown>[];
} {
  const structuredEvidenceRefs: StructuredEvidenceRef[] = [];
  const evidenceIdentities: string[] = [];

  if (Array.isArray(row.evidenceIdentitiesRaw)) {
    for (const item of row.evidenceIdentitiesRaw) {
      if (typeof item === 'string' && item.trim()) evidenceIdentities.push(item.trim());
    }
  }

  const catalogRefs = collectRawCatalogRefs(row.taskRequest, row.recommendationCatalogRefs);

  const safeSourceUrl = row.sourceUrl && httpUrl(row.sourceUrl) ? row.sourceUrl.trim() : null;
  if (safeSourceUrl && Array.isArray(row.evidence)) {
    const classified = classifySourceUrlFromCatalog(safeSourceUrl, catalogRefs);
    row.evidence.forEach((entry, idx) => {
      const rec = asRecord(entry);
      const claim = asString(rec?.claim);
      const quote = asString(rec?.quote);
      if (!claim || !quote) return;
      structuredEvidenceRefs.push({
        id: `draft-evidence-${idx + 1}`,
        identity: classified.identity,
        sourceUrl: safeSourceUrl,
        verificationStatus: classified.verificationStatus,
        ...(classified.reuseMode ? { reuseMode: classified.reuseMode } : {}),
        claim,
        quote,
      });
    });
  }

  catalogRefs.forEach((rec, idx) => {
    const rawIdentity = asString(rec.evidenceIdentity) ?? asString(rec.evidence_identity) ?? asString(rec.identity);
    const parsedIdentity = rawIdentity ? evidenceIdentitySchema.safeParse(rawIdentity) : null;
    if (!parsedIdentity?.success) return;
    const licenseAttr = asRecord(rec.licenseAttribution);
    const refUrl = asString(rec.sourceUrl) ?? asString(rec.source_url) ?? asString(rec.url) ?? asString(licenseAttr?.sourceUrl);
    if (refUrl && !httpUrl(refUrl)) return;
    const rawReuse = asString(licenseAttr?.reuseMode) ?? asString(rec.reuse_mode) ?? asString(rec.reuseMode);
    const rawStatus = asString(rec.verificationStatus) ?? asString(rec.verification_status);
    const verificationStatus = (rawStatus === 'verified_primary' || rawStatus === 'verified_secondary' || rawStatus === 'archive_only' || rawStatus === 'unverified')
      ? rawStatus
      : undefined;
    structuredEvidenceRefs.push({
      id: asString(rec.key) ?? asString(rec.source_key) ?? asString(rec.id) ?? `catalog-ref-${idx + 1}`,
      identity: parsedIdentity.data,
      sourceUrl: refUrl,
      ...(verificationStatus ? { verificationStatus } : {}),
      publisher: asString(rec.buyer) ?? asString(rec.publisher) ?? asString(rec.entity_or_authority) ?? asString(rec.title),
      reuseMode: normalizeCatalogReuseMode(rawReuse, parsedIdentity.data),
      attributionRequired: licenseAttr?.required === true || rec.attribution_required === true || rec.attributionRequired === true,
      attributionText: asString(licenseAttr?.note) ?? asString(rec.attribution_note) ?? asString(rec.attribution_text) ?? asString(rec.attributionText),
      verifiedAt: asString(rec.lastVerifiedAt) ?? asString(rec.verified_at) ?? asString(rec.last_verified_at),
    });
  });

  return { structuredEvidenceRefs, evidenceIdentities, catalogRefs };
}

const UNKNOWN_TZ_NOTE_RE = /未注明|待核实|unknown/i;

function extractProjectBidInput(
  row: PreflightDraftRow | undefined,
  catalogRefs: readonly Record<string, unknown>[],
  linkedSeries: readonly string[] | undefined,
): ProjectBidCheckInput {
  if (!row) return { context: null, materials: [] };
  const req = asRecord(row.taskRequest);
  const plan = asRecord(req?.editorial_plan);
  const rawContext = asRecord(req?.project_context) ?? asRecord(plan?.project_context) ?? asRecord(req?.bid_context);
  const rawMaterials = Array.isArray(req?.project_materials)
    ? req.project_materials
    : Array.isArray(plan?.project_materials)
      ? plan.project_materials
      : [];

  const explicitContext: ProjectContextInput | null = rawContext ? { ...(rawContext as ProjectContextInput) } : null;

  // Always hydrate procurement notice baseline from concrete procurement notices first, then merge explicit overrides on top
  // so setting e.g. proposedModel alone never discards the notice's deadline, jurisdiction, or addendum date.
  let hydratedContext: ProjectContextInput | null = null;
  const noticeRef = catalogRefs.find(ref =>
    ref.kind === 'procurement_example'
    || (
      ref.kind !== 'site'
      && ref.kind !== 'business_source'
      && Boolean(
        ref.submission_deadline
        || ref.deadline
        || ref.addendum_updated_at
        || ref.addendumPublishedAt
        || ref.project_ref
        || ref.notice_id
        || ref.procedureOrLot
        || ref.procurementStage,
      )
    ),
  );
  if (noticeRef) {
    const deadlineRaw = asString(noticeRef.submission_deadline) ?? asString(noticeRef.deadline);
    const tzRaw = asString(noticeRef.timezone);
    const tzUnknown = (tzRaw && UNKNOWN_TZ_NOTE_RE.test(tzRaw)) || (deadlineRaw && UNKNOWN_TZ_NOTE_RE.test(deadlineRaw));
    let submissionDeadline: string | null = deadlineRaw;
    if (deadlineRaw) {
      if (tzUnknown) {
        submissionDeadline = `${deadlineRaw.replace(/[（(][^）)]*(?:未注明|待核实)[^）)]*[）)]/g, '').trim()} (original time zone not stated in source notice; verify before submittal)`;
      } else if (tzRaw && !deadlineRaw.includes(tzRaw)) {
        submissionDeadline = `${deadlineRaw} (${tzRaw})`;
      }
    }
    const noticeRelation = asString(noticeRef.noticeVersionRelation);
    const addendumVersion = asString(noticeRef.addendumVersion);
    const rawAddendumDate = asString(noticeRef.addendumPublishedAt) ?? asString(noticeRef.addendum_updated_at);
    // Ignore stale/legacy dates attached to non-addendum notices (e.g. PAVCO replacement NOI page-modified date).
    const addendumPublishedAt = noticeRelation && noticeRelation !== '补遗' && !addendumVersion
      ? null
      : rawAddendumDate;
    const tenderRevision = addendumVersion && addendumPublishedAt
      ? `${addendumVersion} (${addendumPublishedAt})`
      : addendumVersion ?? (addendumPublishedAt ? `Addendum ${addendumPublishedAt}` : null);
    const titleCorpus = [asString(noticeRef.title), asString(noticeRef.procedureOrLot), row.titleEn].filter(Boolean).join(' ');
    hydratedContext = {
      projectRef: asString(noticeRef.project_ref) ?? asString(noticeRef.notice_id) ?? asString(noticeRef.procedureOrLot) ?? asString(noticeRef.title),
      jurisdiction: normalizeCatalogJurisdiction(asString(noticeRef.jurisdiction), asString(noticeRef.region)),
      scenario: (asString(noticeRef.scenario) as ProjectContextInput['scenario']) ?? inferScenarioFromText(titleCorpus),
      tenderRevision,
      submissionDeadline,
      clarificationDeadline: asString(noticeRef.clarification_deadline),
      addendumUpdatedAt: addendumPublishedAt,
      requestedStandards: Array.isArray(noticeRef.requested_standards)
        ? noticeRef.requested_standards.filter((v): v is string => typeof v === 'string')
        : undefined,
    };
  }

  let context: ProjectContextInput | null = hydratedContext && explicitContext
    ? {
      ...hydratedContext,
      ...Object.fromEntries(
        Object.entries(explicitContext).filter(([k, v]) => {
          if (v === undefined || v === null || v === '') return false;
          if (k === 'jurisdiction' && v === 'UNKNOWN' && hydratedContext.jurisdiction && hydratedContext.jurisdiction !== 'UNKNOWN') return false;
          if (k === 'scenario' && v === 'unknown' && hydratedContext.scenario && hydratedContext.scenario !== 'unknown') return false;
          return true;
        }),
      ),
    }
    : (explicitContext ?? hydratedContext);

  if (context && (!context.proposedSeries || context.proposedSeries.length === 0) && linkedSeries?.length) {
    context = { ...context, proposedSeries: [...linkedSeries] };
  }

  const materials: BoundProjectMaterial[] = [];
  for (const item of rawMaterials) {
    const rec = asRecord(item);
    if (!rec) continue;
    const id = asString(rec.id);
    const category = asString(rec.category) as BoundProjectMaterial['category'] | null;
    const title = asString(rec.title);
    const parsedId = evidenceIdentitySchema.safeParse(rec.evidenceIdentity ?? rec.evidence_identity);
    if (!id || !category || !title || !parsedId.success) continue;
    materials.push({ ...(rec as BoundProjectMaterial), id, category, title, evidenceIdentity: parsedId.data });
  }

  return { context, materials };
}

async function preflightPanel(tx: Tx, outcomes: readonly PublishedGeoOutcomeView[], draftId?: string) {
  const [setting] = await tx`SELECT value FROM settings WHERE key=${personasKey}`;
  const personas = geoPersonaListSchema.safeParse(setting?.value);
  const draftOptions = await listDraftOptions(tx);
  const selectedId = draftId ?? draftOptions[0]?.draftId;
  const [selectedRow] = selectedId ? await tx<PreflightDraftRow[]>`
    SELECT d.id AS "draftId", d.document->>'title_en' AS "titleEn", d.document->>'title_zh' AS "titleZh",
      d.version, d.status, d.document->>'body_en' AS "bodyEn",
      d.document->>'meta_description_en' AS "metaDescriptionEn",
      d.document#>>'{source,url}' AS "sourceUrl",
      coalesce(nullif(t.request#>>'{editorial_plan,existing_url}',''), t.request#>>'{pitch,existing_url}', '') AS "existingUrl",
      coalesce(nullif(d.document->'evidence','null'),'[]') AS evidence,
      coalesce(nullif(d.document->'evidence_identities','null'),'[]') AS "evidenceIdentitiesRaw",
      coalesce(t.request, '{}'::jsonb) AS "taskRequest",
      CASE WHEN jsonb_typeof(r.document->'catalog_refs') = 'array' THEN r.document->'catalog_refs' ELSE NULL END AS "recommendationCatalogRefs"
    FROM studio_drafts d
    LEFT JOIN studio_tasks t ON t.id = d.task_id
    LEFT JOIN studio_recommendations r ON r.id = nullif(t.request#>>'{editorial_plan,card_id}', '')
    WHERE d.id=${selectedId}` : [];
  const selected = selectedRow ? {
    draftId: selectedRow.draftId, titleEn: selectedRow.titleEn, titleZh: selectedRow.titleZh,
    version: selectedRow.version, status: selectedRow.status, bodyEn: selectedRow.bodyEn,
  } : null;
  const subjects = draftOptions.map(d => 'studio-draft:' + d.draftId);
  if (selected && !subjects.includes('studio-draft:' + selected.draftId)) subjects.push('studio-draft:' + selected.draftId);
  const records = subjects.length ? await tx<(Omit<PersonaJudgment,'recordedAt'> & {recordedAt: Date})[]>`
    SELECT DISTINCT ON (subject, after->>'personaId') substr(subject, length('studio-draft:') + 1) AS "draftId", after->>'personaId' AS "personaId",
      (after->>'rating')::int AS rating, after->>'rationale' AS rationale, after->>'buyerReactionPreview' AS "buyerReactionPreview", created_at AS "recordedAt"
    FROM audit_log WHERE action=${preflightAction} AND subject IN ${tx(subjects)}
    ORDER BY subject, after->>'personaId', created_at DESC, id DESC` : [];
  const linkedOutcome = selectedRow ? outcomes.find(o => o.draftId === selectedRow.draftId) : undefined;
  const extracted = selectedRow
    ? extractStructuredEvidence(selectedRow)
    : { structuredEvidenceRefs: [], evidenceIdentities: [], catalogRefs: [] };
  const baseConversionReadiness = selectedRow ? evaluateCommercialConversionReadiness({
    titleEn: selectedRow.titleEn ?? '',
    bodyEn: selectedRow.bodyEn ?? '',
    metaDescriptionEn: selectedRow.metaDescriptionEn ?? '',
    linkedSeries: linkedOutcome?.linkedSeries,
    evidenceIdentities: extracted.evidenceIdentities,
    structuredEvidenceRefs: extracted.structuredEvidenceRefs,
    sourceUrl: selectedRow.sourceUrl ?? undefined,
    evaluatedByServer: true,
  }) : null;
  const kitSeries = linkedOutcome?.linkedSeries.length ? linkedOutcome.linkedSeries : baseConversionReadiness?.detectedStockSeries;
  const bidInput = extractProjectBidInput(selectedRow, extracted.catalogRefs, kitSeries);
  const projectMaterialCheck = evaluateProjectBidMaterialCheck(bidInput);
  const preBidChecklistEn = buildPreBidChecklistEn({
    check: projectMaterialCheck,
    context: bidInput.context,
    linkedSeries: kitSeries,
    titleEn: selectedRow?.titleEn ?? '',
    whatsappShortcode: linkedOutcome?.whatsappShortcode,
    externalReferences: extracted.structuredEvidenceRefs,
  });
  const rfiClarificationBlockEn = buildRfiClarificationBlockEn({
    check: projectMaterialCheck,
    context: bidInput.context,
    linkedSeries: kitSeries,
    titleEn: selectedRow?.titleEn ?? '',
    whatsappShortcode: linkedOutcome?.whatsappShortcode,
    externalReferences: extracted.structuredEvidenceRefs,
  });
  const conversionReadiness = baseConversionReadiness ? {
    ...baseConversionReadiness,
    projectMaterialCheck,
    preBidChecklistEn,
    rfiClarificationBlockEn,
  } : null;
  const llmsTxtEntry = selectedRow ? buildLlmsTxtEntry({
    titleEn: selectedRow.titleEn ?? '',
    url: linkedOutcome?.publishedUrl ?? selectedRow.existingUrl,
    summaryEn: selectedRow.metaDescriptionEn || selectedRow.bodyEn || '',
    linkedSeries: kitSeries,
    geoTopicId: linkedOutcome?.targetGeoTopicId,
  }) : null;
  const cadConversionCalloutEn = selectedRow ? buildCadConversionCalloutEn({
    titleEn: selectedRow.titleEn ?? '',
    linkedSeries: kitSeries,
    whatsappShortcode: linkedOutcome?.whatsappShortcode,
  }) : null;
  return {
    draftOptions, selectedDraftPersonaInput: selected, draftAudits: await draftAudits(tx),
    personaJudgments: records.map(r => ({...r, recordedAt: r.recordedAt.toISOString()})),
    geoPersonas: personas.success ? personas.data : [...CHIPSHOW_DEFAULT_GEO_PERSONAS], geoPersonasCustomized: personas.success,
    conversionReadiness, llmsTxtEntry, cadConversionCalloutEn,
    d6ComplianceSummary: conversionReadiness?.d6ComplianceSummary ?? null,
    projectMaterialCheck, preBidChecklistEn, rfiClarificationBlockEn,
  };
}

export function getSeoGeoCommandBoard(options?: SeoGeoBoardOptions & {view?: 'all'}): Promise<SeoGeoBoardResponse>;
export function getSeoGeoCommandBoard(options: SeoGeoBoardOptions): Promise<ScopedSeoGeoBoard | SeoGeoBoardResponse>;
export async function getSeoGeoCommandBoard({view = 'all', draftId, window = '30d'}: SeoGeoBoardOptions = {}): Promise<ScopedSeoGeoBoard | SeoGeoBoardResponse> {
  return sql.begin('isolation level repeatable read read only', async tx => {
    const profiles = await demandProfiles(tx);
    const [batches] = await tx<{n:number}[]>`SELECT count(*)::int AS n FROM studio_import_batches WHERE kind='inquiry'`;
    const questionRows = await readQuestions(tx);
    const counts = questionCounts(questionRows);
    const [rec] = await tx<Omit<SeoGeoBoardResponse['recommendations'],'adoptionRate'>[]>`
      SELECT count(*) FILTER (WHERE status IN ('pending','later'))::int AS "pendingCount",
        count(*) FILTER (WHERE doc_trigger <> 'M' AND status='adopted')::int AS "adoptedCount",
        count(*) FILTER (WHERE doc_trigger <> 'M' AND status='rejected')::int AS "rejectedCount",
        count(*) FILTER (WHERE doc_trigger <> 'M' AND action='update_page')::int AS "updateOpportunityCount",
        count(*) FILTER (WHERE doc_trigger <> 'M' AND action='update_page' AND completed)::int AS "updatesCompletedCount",
        count(*) FILTER (WHERE doc_trigger='M')::int AS "manualTotalCount",
        (SELECT value::int FROM settings WHERE key=${weeklyKey}) AS "weeklyLimit",
        (SELECT value::int FROM settings WHERE key=${daysKey}) AS "lookbackDays"
      FROM (SELECT status, completed, document->>'trigger' AS doc_trigger, document->>'action' AS action FROM studio_recommendations) r`;
    const decided = rec.adoptedCount + rec.rejectedCount;
    const [drafts] = await tx<SeoGeoBoardResponse['drafts'][]>`
      SELECT count(*)::int AS "totalCount", count(*) FILTER (WHERE status='draft')::int AS "draftCount",
        count(*) FILTER (WHERE status='in_review')::int AS "inReviewCount", count(*) FILTER (WHERE status='approved')::int AS "approvedCount",
        (SELECT count(DISTINCT d.id)::int FROM studio_drafts d JOIN audit_log l ON l.subject='studio-draft:'||d.id
          AND l.action='studio.draft.wordpress' AND l.after->>'state'='pushed') AS "wordpressShadowDeliveredCount" FROM studio_drafts`;
    const [social] = await tx<SeoGeoBoardResponse['social'][]>`
      SELECT count(*)::int AS "totalCount", count(*) FILTER (WHERE status='approved')::int AS "approvedCount",
        count(*) FILTER (WHERE document->>'platform'='linkedin')::int AS "linkedinCount",
        count(*) FILTER (WHERE document->>'platform'='facebook')::int AS "facebookCount",
        count(*) FILTER (WHERE document->>'language'='en')::int AS "enCount",
        count(*) FILTER (WHERE document->>'language'='zh')::int AS "zhCount" FROM studio_social_drafts`;
    const outcomesPanel = await listPublishedGeoOutcomes(tx);
    const common = {
      demand: {...profiles.totals, roleCount: new Set(profiles.groups.map(g => g.role).filter(r => r !== '未知')).size, batchCount: batches.n},
      questions: counts.summary, recommendations: {...rec, adoptionRate: decided ? rec.adoptedCount / decided : null},
      drafts, social, outcomesSummary: outcomesPanel.summary,
    };
    if (view === 'preflight') return {view, ...common, ...await preflightPanel(tx, outcomesPanel.outcomes, draftId)};
    if (view === 'outcomes') return {view, ...common, outcomesPanel, draftOptions: await listDraftOptions(tx)};

    const imports = await searchBatches(tx);
    if (view === 'discover') return {view, ...common, ...await searchPanels(tx, questionRows, counts, imports)};
    const [baseline] = await tx<{present: boolean}[]>`
      SELECT EXISTS(SELECT 1 FROM studio_import_batches WHERE content_fingerprint IN ${tx(Object.values(baselineFingerprints))})
        OR EXISTS(SELECT 1 FROM studio_questions WHERE id LIKE 'seo-geo-baseline:%')
        OR EXISTS(SELECT 1 FROM studio_recommendations WHERE input_key LIKE 'seo-geo-baseline:%') AS present`;
    const notConnected = {state: 'not_connected', badgeText: '未接入（待配置鉴权与结果回流）', importedBatches: 0, importedRows: 0} as const;
    const gscBatches = imports.filter(b => b.kind === 'gsc'), semrushBatches = imports.filter(b => b.kind === 'semrush');
    const importedRows = (rows: SearchBatch[]) => rows.reduce((n, b) => n + b.row_count, 0);
    const connectors: SeoGeoBoardResponse['connectors'] = [
      {id: 'gsc_api', label: 'Google Search Console API', state: 'pending_auth', badgeText: '待鉴权（当前使用 CSV 快照导入）',
        importedBatches: gscBatches.length, importedRows: importedRows(gscBatches)},
      {...notConnected, id: 'ga4_api', label: 'GA4 站点转化 API'}, {...notConnected, id: 'bing_api', label: 'Bing Webmaster API'},
      {id: 'semrush_csv', label: 'Semrush 竞争对标快照', state: 'csv_snapshot', badgeText: '地区快照估算 CSV（禁与实测相加）',
        importedBatches: semrushBatches.length, importedRows: importedRows(semrushBatches)},
    ];
    const ops = {baselineSeedPresent: baseline.present, connectors, receiptLedger: await receiptLedger(tx, window)};
    if (view === 'ops') return {view, ...common, ...ops, gscBatches, semrushBatches};
    return {...common, ...ops, outcomesPanel, ...await searchPanels(tx, questionRows, counts, imports), ...await preflightPanel(tx, outcomesPanel.outcomes, draftId)};
  });
}

const roles = demandCsvOptions.role;
const laneQuestion = {
  defend_lead: {role: roles[3], scenario: '交通与户外 DOOH', dimension: '场景', term: '交通诱导屏', english: 'traffic sign'},
  direct_tutorial: {role: roles[0], scenario: '控制系统实机调试', dimension: '控制软件', term: '控制软件', english: 'receiving card'},
  blue_ocean: {role: roles[2], scenario: '户外招牌运营与合规', dimension: '费用', term: '运营工况', english: 'operating conditions'},
  component_selection: {role: roles[1], scenario: '商显器件与选型', dimension: '部件', term: '器件选型', english: 'display components'},
};
function questionDocument(s: Signal, title = questionTitle(s.query)) {
  const lane = laneOf(s), { role, scenario, dimension, term, english } = laneQuestion[lane];
  const keyword = s.query.trim().slice(0,80), en = /^[\x20-\x7e]+$/.test(keyword) && /[a-z]{2}/i.test(keyword) ? [keyword] : [english];
  const zh = [term], tutorial = lane === 'direct_tutorial';
  return { question: title, question_en: `What specifications and operating conditions matter for ${s.query.slice(0,420)}?`,
    roles: [role], scenario, dimension, existing_url: chipshowPageOwnership(s.page) === 'own' ? s.page : '',
    existing_url_provenance: 'operator_entered', condition_refs: [], source_ids: [],
    demand_evidence: [{ type: s.kind, reference: `${s.kind.toUpperCase()} 排名 #${s.position}（数据期：${s.period ?? 'UNKNOWN'}）` }],
    keywords_zh: zh, keywords_en: en, keywords: [...new Set([...zh, ...en, ...(keyword.length >= 2 ? [keyword] : [])])],
    content_type: tutorial ? 'tutorial' : 'explainer', requires_first_party: tutorial, active: true };
}
async function insertQuestion(tx: Tx, doc: ReturnType<typeof questionDocument>, actor: string, id = 'question-' + newUuid()) {
  const [inserted] = await tx<Question[]>`INSERT INTO studio_questions(id, document, created_by, updated_by)
    VALUES(${id}, ${tx.json(doc)}, ${actor}, ${actor})
    ON CONFLICT ((document->>'question')) DO NOTHING RETURNING id, version, document`;
  if (inserted) return { question: inserted, created: true };
  const [question] = await tx<Question[]>`SELECT id, version, document FROM studio_questions WHERE document->>'question'=${doc.question}`;
  return { question, created: false };
}
async function promote(tx: Tx, id: string, actor: string) {
  const [row] = await tx<{record: Signal}[]>`SELECT record FROM studio_search_signals WHERE id=${id} FOR SHARE`;
  if (!row) throw Object.assign(new Error('搜索信号不存在或批次已撤回。'), {statusCode: 400});
  const signal = row.record, existing = questionIndex(await readQuestions(tx))(signal, false);
  if (existing) return {signal, question: existing, created: false};
  const result = await insertQuestion(tx, questionDocument(signal), actor);
  if (result.created) await audit(actor, 'studio.seo_geo.promote_signal', 'studio-question:' + result.question.id,
    null, null, {signal_id: id, version: result.question.version}, {db: tx});
  return {signal, ...result};
}
export async function promoteSearchSignalToQuestion(input: unknown, actor: string) {
  const {signal_id} = signalCommand.parse(input);
  return sql.begin(async tx => {
    const {question, created} = await promote(tx, signal_id, actor);
    return {question_id: question.id, version: question.version, created};
  });
}
type CardAction = 'update_page' | 'new_tutorial' | 'new_explainer';
async function insertCard(tx: Tx, s: Signal, question: Question, actor: string, key: string) {
  const q = question.document, existing = chipshowPageOwnership(q.existing_url) === 'own' ? q.existing_url : '';
  const action: CardAction = existing ? 'update_page' : q.content_type === 'tutorial' ? 'new_tutorial' : 'new_explainer';
  const id = 'recommendation-' + sha256(key).slice(0,32);
  const doc = { key, trigger: 'C', question_id: question.id, article_id: null, article_revision: null, title: q.question,
    change: `${s.kind.toUpperCase()} 查询“${s.query}”排名 #${s.position}（${s.period ?? 'UNKNOWN'}）`,
    evidence: [{url: s.page, date: null, revision: null, query: s.query}],
    reason: q.requires_first_party ? '备齐实机截图、版本和操作步骤后再成稿。' : '依据搜索快照选题，成稿前须绑定原文并核对参数。',
    action, channels: ['blog','social'], existing_url: existing, requires_first_party: q.requires_first_party, needs_material: true,
    demand_mentions: 0, priority: 3 };
  const inserted = await tx`INSERT INTO studio_recommendations(id,input_key,question_id,document,updated_by)
    VALUES(${id},${key},${question.id},${tx.json(doc)},${actor}) ON CONFLICT DO NOTHING RETURNING id`;
  if (inserted.length) return {recommendation_id: id, question_id: question.id, action, created: true};
  const [card] = await tx<{recommendation_id:string; question_id:string; action:CardAction}[]>`
    SELECT id AS recommendation_id, question_id, document->>'action' AS action FROM studio_recommendations WHERE input_key=${key}`;
  return {...card, created: false};
}
export async function createSignalRecommendationCard(input: unknown, actor: string) {
  const {signal_id} = signalCommand.parse(input);
  return sql.begin(async tx => {
    const {signal, question} = await promote(tx, signal_id, actor);
    const key = signalKey(signal);
    if (question.id === 'seo-geo-baseline:' + key) {
      const [seeded] = await tx<{recommendation_id:string; question_id:string; action:CardAction}[]>`
        SELECT id AS recommendation_id, question_id, document->>'action' AS action FROM studio_recommendations WHERE input_key=${question.id}`;
      if (seeded) return {...seeded, created:false};
    }
    const card = await insertCard(tx, signal, question, actor, key);
    if (card.created) await audit(actor, 'studio.seo_geo.create_card', 'studio-recommendation:' + card.recommendation_id,
      null, null, {signal_id, question_id: card.question_id, action: card.action}, {db: tx});
    return card;
  });
}

const sample = '[基线样本 2026-10/11]';
const snapshot = '[Semrush 调研快照 2026-10-17]';
export function chipshowSemrushBaselineTopics() {
  const own = 'https://www.chipshow.com/', competitor = 'https://example.org/';
  const rows: [string, string, number, number | null, string, boolean][] = [
    ['digital billboard annual operating costs breakdown', own, 31, 720, '户外广告牌怎样按功耗和电价拆分年度运营成本？', true],
    ['led billboard cost', own, 5, null, '户外广告牌采购报价应包含哪些项目？', false],
    ['variable message sign', own, 4, 320, '交通 VMS 要核对哪些显示与验收条件？', false],
    ['novastar vx1000 manual', competitor, 1, null, 'NovaStar VX1000 实机调试怎样复现配置步骤？', true],
    ['led screen water damage', competitor, 9, 880, '户外显示屏出现水损时要核对哪些防护条件？', false],
    ['cob led display', competitor, 17, 260, 'COB 封装怎样匹配观看距离和检修条件？', false],
  ];
  return rows.map(([query, host, position, volume, title, needsCard]) => {
    const slug = query.replaceAll(' ', '-');
    const signal: Signal = {kind:'semrush', query, page:host + slug + '/', position, volume,
      impressions:null, clicks:null, period:'2026-10-17 US ' + snapshot};
    return {signal, title:snapshot + ' ' + title, key:'seo-geo-baseline:' + signalKey(signal), needsCard};
  });
}

export async function seedChipshowSeoGeoBaseline(actor: string): Promise<SeedCounts> {
  if (process.env.NODE_ENV === 'production') {
    throw Object.assign(new Conflict('生产环境禁止载入空库演练样本。'), {statusCode: 409});
  }
  const inquiry = parseDemandCsv([demandCsvFields.join(','), ...[
    ['北美',roles[0],'户外招牌','前维护','安装前要预留多大检修空间？'],
    ['欧洲',roles[3],'交通 VMS','合规','诱导屏验收要核对哪些标准？'],
    ['中非拉美',roles[1],'户外 DOOH','海运','装柜前要核对哪些箱体尺寸？'],
    ['亚太',roles[0],'控制室与舞台','控制软件','怎样核对接收卡与软件版本？'],
    ['北美',roles[2],'户外招牌','电费','怎样按亮灯时段试算电费？'],
    ['欧洲',roles[2],'户外 DOOH','夜间亮度','怎样核对夜间调光条件？'],
  ].map(([region,role,scenario,tag,q]) =>
    ['2026-W44',region,'未知',role,'LED 显示屏 ' + sample,scenario,tag,sample + ' ' + q,'未知'].join(','))].join('\n'));
  if (!inquiry.ok) throw new DemandCsvError(inquiry.errors);
  const topics = chipshowSemrushBaselineTopics();
  return sql.begin(async tx => {
    // Serialize the empty check with other seeds and writes to the three planning tables.
    await tx`LOCK TABLE studio_search_signals, studio_questions, studio_recommendations IN SHARE ROW EXCLUSIVE MODE`;
    const [db] = await tx<{occupied: boolean}[]>`
      SELECT EXISTS(SELECT 1 FROM studio_search_signals) OR EXISTS(SELECT 1 FROM studio_questions)
        OR EXISTS(SELECT 1 FROM studio_recommendations) AS occupied`;
    if (db.occupied) {
      throw Object.assign(new Conflict('仅允许在空库状态下演练载入基线样本；若已载入演练样本请先一键撤回，或直接导入真实 CSV。'), {statusCode: 409});
    }
    const counts: SeedCounts = {inquiry:0, gsc:0, semrush:0, questions:0, recommendations:0, reused:0};
    for (const kind of ['inquiry','semrush'] as const) {
      const records = kind === 'inquiry' ? inquiry.records : topics.map(t => t.signal);
      const id = 'studio-import-' + newUuid();
      await tx`INSERT INTO studio_import_batches(id,kind,row_count,created_by,content_fingerprint)
        VALUES(${id},${kind},${records.length},${actor},${baselineFingerprints[kind]})`;
      const rows = records.map(record => ({id: kind + '-' + newUuid(), batch_id: id, record: tx.json(record)}));
      if (kind === 'inquiry') await tx`INSERT INTO studio_demand_signals ${tx(rows, 'id','batch_id','record')}`;
      else await tx`INSERT INTO studio_search_signals ${tx(rows, 'id','batch_id','record')}`;
      counts[kind] = rows.length;
    }
    for (const {signal, title, key, needsCard} of topics) {
      const {question} = await insertQuestion(tx, questionDocument(signal, title), actor, key);
      counts.questions++;
      if (needsCard) {
        await insertCard(tx, signal, question, actor, key);
        counts.recommendations++;
      }
    }
    await tx`INSERT INTO settings(key,value,updated_by) VALUES(${weeklyKey},'8','seo-geo-baseline'),(${daysKey},'30','seo-geo-baseline')
      ON CONFLICT (key) DO NOTHING`;
    await audit(actor, 'studio.seo_geo.seed_baseline', 'studio-seo-geo:baseline', null, null, counts, {db: tx});
    return counts;
  });
}

export async function withdrawChipshowSeoGeoBaseline(actor: string): Promise<WithdrawSeedCounts> {
  return sql.begin(async tx => {
    await tx`LOCK TABLE studio_search_signals, studio_questions, studio_recommendations IN SHARE ROW EXCLUSIVE MODE`;
    const cards = await tx`DELETE FROM studio_recommendations r WHERE r.input_key LIKE 'seo-geo-baseline:%'
      AND r.status IN ('pending','later') AND r.task_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM studio_tasks t WHERE t.request#>>'{editorial_plan,card_id}' = r.id)`;
    const [used] = await tx<{in_use: boolean}[]>`SELECT
      EXISTS(SELECT 1 FROM studio_recommendations WHERE input_key LIKE 'seo-geo-baseline:%' OR question_id LIKE 'seo-geo-baseline:%')
      OR EXISTS(SELECT 1 FROM studio_questions WHERE id LIKE 'seo-geo-baseline:%' AND version > 1) AS in_use`;
    if (used.in_use) {
      throw Object.assign(new Conflict('基线问题或选题卡已被编辑、处理或关联，无法整批撤回。'), {statusCode: 409});
    }
    const questions = await tx`DELETE FROM studio_questions WHERE id LIKE 'seo-geo-baseline:%'`;
    const batches = await tx`DELETE FROM studio_import_batches WHERE content_fingerprint IN ${tx(Object.values(baselineFingerprints))}`;
    const settings = await tx`DELETE FROM settings WHERE updated_by='seo-geo-baseline'
      AND ((key=${weeklyKey} AND value='8') OR (key=${daysKey} AND value='30'))`;
    const counts = {batches: batches.count, questions: questions.count, recommendations: cards.count, settings: settings.count};
    await audit(actor, 'studio.seo_geo.withdraw_baseline', 'studio-seo-geo:baseline', null, null, counts, {db: tx});
    return counts;
  });
}
