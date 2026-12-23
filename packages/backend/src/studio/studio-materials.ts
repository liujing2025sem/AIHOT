import { DEFAULT_SOURCE_OFFSET } from '../sources/dates.ts';
import { reportingMembership } from '../publication/scope.ts';
import { historicalSourceIds, publishedReceipts } from './studio-receipts.ts';
import { newsVersions } from '@aihot/industry/news-eligibility';
import { editorialVersionSourceIds } from '@aihot/site/editorial-sources';
import { sql, type Db } from '../db.ts';

export const sourceUtcOffset = sql`coalesce(s.config->'detail'->>'publishedAtUtcOffset',s.config->>'publishedAtUtcOffset',${DEFAULT_SOURCE_OFFSET}::text)`;

export type BriefMaterial = {
  id: string; title: string; url: string; revision: number; source_id: string; source_name: string;
  body_text: string | null; body_status: string; published_at: Date | string | null; publication_time: string | null;
  source_utc_offset: string; category: string | null; event_id: string | null; backfill_reason: string | null;
  discovered_at: Date | string; source_baseline_at: string | null; baseline_title: string | null;
  baseline_body: string | null; version_observed_at: Date | string | null; reference_only: boolean; already_published: boolean;
};

type Material = BriefMaterial & {
  first_party: boolean; source_kind: string;
  previous_revision: number | null; previous_title: string | null; previous_body: string | null;
};
export type PlanningMaterial = Pick<Material, 'id' | 'revision' | 'title' | 'body_text' | 'body_status' | 'url' | 'source_id' | 'published_at'>
  & Partial<Material> & { item_type?: string | null };

type Selection = { urls?: string[] } & (
  | { ids: string[] }
  | { sources: string[]; lastScan: string | null; scanAt: string; days: number }
);

type UsedSource = {
  article_id: string; event_id: string | null; fact_id: string | null;
  title: string | null; body_text: string | null;
};

function eventKey(eventId: string | null, versions: string[]) {
  return eventId && versions.length ? eventId + ':version:' + versions.join(',') : eventId;
}

type Release = { primary_id: string; sources: UsedSource[]; legacy: unknown };

// One query reads all public versions, but only returns candidates relevant to this selection.
// Older receipts lack frozen credits. Reconstruct those from the published body and the original
// evidence when the working document has since been edited. Never use a later unsent revision.
async function reportedCoverage(db: Db, materials: Pick<Material, 'id' | 'event_id'>[]) {
  const ids = materials.map(row => row.id);
  const eventIds = materials.flatMap(row => row.event_id ? [row.event_id] : []);
  const releases = await db<Release[]>`WITH snapshots AS (
      SELECT d.article_id, t.request, t.response, r.source_ids, r.published_body,
        CASE WHEN r.version=d.version::text OR (r.version IS NULL AND d.version=1) THEN d.document
          WHEN r.version='1' THEN (
          SELECT item FROM jsonb_array_elements(t.response->'drafts') item
          WHERE item#>>'{source,article_id}'=d.article_id LIMIT 1
        ) END AS doc
      FROM (${publishedReceipts('history')}) r
      JOIN studio_drafts d ON d.id=r.draft JOIN studio_tasks t ON t.id=d.task_id
    ), credits AS (
      SELECT request, article_id, doc, coalesce(published_body,doc->>'body_en') AS body,
        CASE WHEN source_ids IS NOT NULL THEN source_ids
          WHEN doc#>>'{brief,items}' IS NOT NULL THEN jsonb_path_query_array(doc,'$.brief.items[*].sources[*].article_id')
          WHEN request->'articles'->1 IS NOT NULL AND coalesce(published_body,doc->>'body_en') IS NOT NULL THEN NULL
          WHEN response#>>'{producer,agent_id}'='studio-one-click' AND doc->>'source' IS NULL
            THEN jsonb_path_query_array(response,'$.decisions[*] ? (@.decision == "KEEP").article_id')
          ELSE jsonb_build_array(article_id) END AS credited
      FROM snapshots
    )
    SELECT article_id AS primary_id, matches.sources,
      CASE WHEN credited IS NULL THEN jsonb_build_object(
        'articles', request->'articles', 'primary', article_id, 'body', body,
        'quotes', coalesce(jsonb_path_query_array(doc,'$.evidence[*].quote'), '[]'::jsonb),
        'facts', jsonb_path_query_array(request,'$.pitch.fragments_plan.facts[*]'),
        'used', CASE WHEN request#>>'{pitch,fragments_plan,fragments}' IS NOT NULL THEN
          jsonb_path_query_array(request,'$.pitch.fragments_plan.fragments[*].used_facts[*]') END
      ) END AS legacy
    FROM credits CROSS JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('article_id',a.id,'event_id',frozen.event_id,'fact_id',live.fact_id::text,
        'title',original.title,'body_text',original.body_text)) AS sources
      FROM jsonb_array_elements_text(coalesce(credited,jsonb_path_query_array(request,'$.articles[*].binding.article_id'))) used(id)
      JOIN articles a ON a.id=used.id
      LEFT JOIN LATERAL (
        SELECT e->>'event_id' AS event_id FROM jsonb_array_elements(request#>'{brief,events}') e
        WHERE e->>'article_id'=a.id LIMIT 1
      ) frozen ON true
      LEFT JOIN LATERAL (${reportingMembership(db`a.id`)}) live ON frozen.event_id IS NULL OR frozen.event_id LIKE 'story-%'
      LEFT JOIN LATERAL (
        SELECT x->>'title' AS title, x->>'body_text' AS body_text FROM jsonb_array_elements(request->'articles') x
        WHERE x#>>'{binding,article_id}'=a.id LIMIT 1
      ) original ON a.source_id=ANY(${editorialVersionSourceIds})
      WHERE a.id=ANY(${ids}) OR split_part(frozen.event_id,':version:',1)=ANY(${eventIds})
        OR 'fact-'||live.fact_id::text=ANY(${eventIds})
    ) matches WHERE matches.sources IS NOT NULL`;
  const records = releases.flatMap(({ primary_id, sources, legacy }) => {
    if (legacy === null) return sources;
    const used = historicalSourceIds(legacy);
    if (used) return sources.filter(row => used.has(row.article_id));
    // The draft's own binding is proven independently. Do not infer any secondary credit.
    console.warn(JSON.stringify({ level: 'warn', msg: 'invalid historical source evidence', articleId: primary_id }));
    return sources.filter(row => row.article_id === primary_id);
  });
  const events = new Set<string>();
  const editions = new Map<string, string[][]>();
  for (const row of records) {
    const versions = row.title ? newsVersions(row.title, row.body_text) : [];
    if (row.event_id) events.add(row.event_id);
    if (row.fact_id) events.add(eventKey('fact-' + row.fact_id, versions)!);
    const history = editions.get(row.article_id) ?? [];
    history.push(versions);
    editions.set(row.article_id, history);
  }
  return { events, editions };
}

/** Selection, refresh and adoption share event identity. Reference pages can inform an update only. */
export async function editorialMaterials(scope: Selection, db: Db = sql): Promise<Material[]> {
  const urls = scope.urls ?? [];
  if ('ids' in scope && !scope.ids.length && !urls.length) return [];
  const candidate = 'ids' in scope ? db`a.id=ANY(${scope.ids})` : db`a.source_id=ANY(${scope.sources}) AND
    (a.updated_at>COALESCE(${scope.lastScan}::timestamptz,${scope.scanAt}::timestamptz-${scope.days}*interval '1 day')
     OR coalesce(a.published_at,a.discovered_at)>=${scope.scanAt}::timestamptz-${scope.days}*interval '1 day')`;
  const rows = await db<Omit<Material, 'already_published' | 'baseline_title' | 'baseline_body'>[]>`SELECT a.id,a.title,a.url,a.revision,a.source_id,
    a.body_text,a.body_status,a.published_at,a.publication_time,a.discovered_at,a.backfill_reason,
    s.name AS source_name,s.kind AS source_kind,s.first_party,s.cursor->>'initializedAt' AS source_baseline_at,
    ${sourceUtcOffset} AS source_utc_offset,
    coalesce(analysis.category,p.category) AS category,
    'fact-'||bound.fact_id::text AS event_id,
    old.revision AS previous_revision,old.title AS previous_title,old.body_text AS previous_body,
    a.updated_at AS version_observed_at,
    (a.source_id='studio-reference-pages' OR NOT (${candidate})) AS reference_only
    FROM articles a JOIN sources s ON s.id=a.source_id LEFT JOIN publications p ON p.article_id=a.id
    LEFT JOIN LATERAL(${reportingMembership(db`a.id`)}) bound ON true
    LEFT JOIN LATERAL(SELECT revision,title,body_text FROM article_revisions WHERE article_id=a.id AND revision<a.revision ORDER BY revision DESC LIMIT 1) old ON true
    LEFT JOIN LATERAL(SELECT category FROM analyses WHERE article_id=a.id AND input_revision=a.revision ORDER BY id DESC LIMIT 1) analysis ON true
    WHERE (${candidate}) ${urls.length ? db`OR a.url=ANY(${urls})` : db``}`;
  if (!rows.length) return [];
  // Only software feeds need the whole sequence. A list-only revision is not an edition.
  const tracked = rows.filter(r => r.revision > 1 && editorialVersionSourceIds.includes(r.source_id)).map(r => r.id);
  const revisions = tracked.length ? await db<{ article_id: string; title: string; body_text: string | null; created_at: Date }[]>`
    SELECT article_id,title,body_text,created_at FROM article_revisions
    WHERE article_id=ANY(${tracked}) ORDER BY article_id,revision` : [];
  const history = Map.groupBy(revisions.map(r => ({ ...r, versions: newsVersions(r.title, r.body_text) })), r => r.article_id);
  const { events, editions } = await reportedCoverage(db, rows);
  const materials = rows.map(row => {
    const versions = editorialVersionSourceIds.includes(row.source_id) ? newsVersions(row.title, row.body_text) : [];
    const event_id = eventKey(row.event_id, versions);
    const used = editions.get(row.id)?.some(old => !old.length || versions.every(v => old.includes(v)));
    const prior = history.get(row.id);
    const first = prior?.find(r => r.versions.length);
    // Keep each edition's first observation, even when a later revision lists several old versions together.
    const added = versions.filter(v => !first?.versions.includes(v));
    const dates = added.map(v => prior?.find(r => r.versions.includes(v))?.created_at);
    const observed = dates.length && dates.every(d => d !== undefined)
      ? new Date(Math.max(...dates.map(d => d.getTime()))) : row.version_observed_at;
    return { ...row, event_id, already_published: !!used || (event_id !== null && events.has(event_id)),
      baseline_title: first ? first.title : row.previous_title, baseline_body: first ? first.body_text : row.previous_body,
      version_observed_at: observed };
  });
  if (!('ids' in scope) || urls.length) return materials;
  const byId = new Map(materials.map(row => [row.id, row]));
  return scope.ids.flatMap(id => byId.get(id) ?? []);
}
