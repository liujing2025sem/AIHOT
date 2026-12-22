import { reportingMembership } from '../publication/scope.ts';
import { publicationAttribution, publishedReceipts } from './studio-receipts.ts';
import { newsVersions } from '../../../../industry/news-eligibility.ts';
import { editorialVersionSourceIds } from '../../../../site/editorial-sources.ts';
import { sql, type Db } from '../db.ts';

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

// New receipts freeze the credits at publication. Only historical multi-source drafts
// with no recorded credits need reconstruction from their bound evidence.
async function reportedCoverage(db: Db) {
  const history = publishedReceipts('history');
  const legacy = await db<{
    id: string; packet: Parameters<typeof publicationAttribution>[0]; draft: Parameters<typeof publicationAttribution>[1];
  }[]>`SELECT d.id, t.request AS packet, d.document AS draft
    FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id
    WHERE d.id IN (SELECT draft FROM (${history}) r WHERE source_ids IS NULL)
      AND jsonb_array_length(t.request->'articles') > 1
      AND d.document->'brief' IS NULL AND d.document->'source' IS NOT NULL
      AND d.document->'evidence' IS NOT NULL AND d.document->'body_en' IS NOT NULL`;
  const recovered = Object.fromEntries(legacy.map(r => [r.id, publicationAttribution(r.packet, r.draft).sourceIds]));
  const records = await db<UsedSource[]>`WITH released AS (
      SELECT DISTINCT draft, source_ids FROM (${history}) r
    ), used AS (
      SELECT source.article_id, t.request FROM released
      JOIN studio_drafts d ON d.id=released.draft JOIN studio_tasks t ON t.id=d.task_id
      CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(released.source_ids, ${db.json(recovered)}::jsonb->d.id,
        CASE WHEN d.document#>'{brief,items}' IS NOT NULL
          THEN jsonb_path_query_array(d.document,'$.brief.items[*].sources[*].article_id')
        WHEN t.response#>>'{producer,agent_id}'='studio-one-click'
          THEN jsonb_path_query_array(t.response,'$.decisions[*] ? (@.decision == "KEEP").article_id')
        ELSE jsonb_build_array(coalesce(d.document#>>'{source,article_id}',d.article_id)) END)
      ) source(article_id)
    )
    SELECT used.article_id, frozen.event_id, live.fact_id::text, original.title, original.body_text
    FROM used JOIN articles a ON a.id=used.article_id
    LEFT JOIN LATERAL (
      SELECT e->>'event_id' AS event_id FROM jsonb_array_elements(used.request#>'{brief,events}') e
      WHERE e->>'article_id'=used.article_id LIMIT 1
    ) frozen ON true
    LEFT JOIN LATERAL (${reportingMembership(db`used.article_id`)}) live ON frozen.event_id IS NULL OR frozen.event_id LIKE 'story-%'
    LEFT JOIN LATERAL (
      SELECT x->>'title' AS title, x->>'body_text' AS body_text FROM jsonb_array_elements(used.request->'articles') x
      WHERE x#>>'{binding,article_id}'=used.article_id LIMIT 1
    ) original ON a.source_id=ANY(${editorialVersionSourceIds})`;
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
    coalesce(s.config->'detail'->>'publishedAtUtcOffset',s.config->>'publishedAtUtcOffset','+08:00') AS source_utc_offset,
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
  const { events, editions } = await reportedCoverage(db);
  const materials = rows.map(row => {
    const versions = editorialVersionSourceIds.includes(row.source_id) ? newsVersions(row.title, row.body_text) : [];
    const event_id = eventKey(row.event_id, versions);
    const used = editions.get(row.id)?.some(old => !old.length || versions.every(v => old.includes(v)));
    const prior = history.get(row.id);
    const first = prior?.find(r => r.versions.length);
    // Adding a reference to the baseline edition must not refresh a version already observed.
    const added = versions.filter(v => !first?.versions.includes(v));
    const observed = prior?.find(r => added.length && added.every(v => r.versions.includes(v)));
    return { ...row, event_id, already_published: !!used || (event_id !== null && events.has(event_id)),
      baseline_title: first ? first.title : row.previous_title, baseline_body: first ? first.body_text : row.previous_body,
      version_observed_at: observed?.created_at ?? row.version_observed_at };
  });
  if (!('ids' in scope) || urls.length) return materials;
  const byId = new Map(materials.map(row => [row.id, row]));
  return scope.ids.flatMap(id => byId.get(id) ?? []);
}
