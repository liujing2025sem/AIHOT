import { z } from 'zod';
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

const binding = z.object({ article_id: z.string().min(1) });
const publication = z.object({
  primary_id: z.string(),
  items: z.array(z.object({ sources: z.array(binding) })).nullable(),
  articles: z.array(z.object({ binding, title: z.string(), body_text: z.string().nullish() })).nullable(),
  events: z.array(z.object({ event_id: z.string().nullable() })).nullable(),
});

// "Ever reported" is historical. A push, a private test or a public grouping is not a release.
async function reportedCoverage(db: Db) {
  const records = await db`SELECT coalesce(d.document->'source'->>'article_id',d.article_id) AS primary_id,
      d.document#>'{brief,items}' AS items,t.request->'articles' AS articles,t.request#>'{brief,events}' AS events
    FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id
    WHERE EXISTS (SELECT 1 FROM audit_log l WHERE l.action='studio.publishing.receipt'
      AND l.after->>'draft_id'=d.id AND l.after->>'status'='published'
      AND l.after->>'visibility'='public' AND l.after->>'wp_status'='publish')`;
  const events = new Set<string>();
  const editions = new Map<string, string[][]>();
  for (const row of records) {
    const { primary_id, items, articles, events: selected } = publication.parse(row);
    for (const event of selected ?? []) if (event.event_id) events.add(event.event_id);
    const used = items ? items.flatMap(item => item.sources) : [{ article_id: primary_id }];
    for (const { article_id } of used) {
      const source = articles?.find(a => a.binding.article_id === article_id);
      // Old receipts without a frozen text prove use, but cannot prove a newer version.
      const versions = source ? newsVersions(source.title, source.body_text) : [];
      const history = editions.get(article_id) ?? [];
      history.push(versions);
      editions.set(article_id, history);
    }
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
  const rows = await db<Omit<Material, 'already_published'>[]>`SELECT a.id,a.title,a.url,a.revision,a.source_id,
    a.body_text,a.body_status,a.published_at,a.publication_time,a.discovered_at,a.backfill_reason,
    s.name AS source_name,s.kind AS source_kind,s.first_party,s.cursor->>'initializedAt' AS source_baseline_at,
    coalesce(s.config->'detail'->>'publishedAtUtcOffset',s.config->>'publishedAtUtcOffset','+08:00') AS source_utc_offset,
    coalesce(analysis.category,p.category) AS category,
    coalesce('fact-'||p.fact_id::text,'fact-'||bound.fact_id::text,'story-'||p.story_id::text) AS event_id,
    old.revision AS previous_revision,old.title AS previous_title,old.body_text AS previous_body,
    baseline.title AS baseline_title,baseline.body_text AS baseline_body,
    coalesce(version_first.created_at,a.updated_at) AS version_observed_at,
    (a.source_id='studio-reference-pages' OR NOT (${candidate})) AS reference_only
    FROM articles a JOIN sources s ON s.id=a.source_id LEFT JOIN publications p ON p.article_id=a.id
    LEFT JOIN LATERAL(SELECT fact_id FROM fact_articles WHERE article_id=a.id AND role<>'mention' ORDER BY fact_id LIMIT 1) bound ON true
    LEFT JOIN LATERAL(SELECT revision,title,body_text FROM article_revisions WHERE article_id=a.id AND revision<a.revision ORDER BY revision DESC LIMIT 1) old ON true
    LEFT JOIN LATERAL(SELECT title,body_text FROM article_revisions WHERE article_id=a.id AND revision<a.revision ORDER BY revision LIMIT 1) baseline ON true
    LEFT JOIN LATERAL(SELECT created_at FROM article_revisions WHERE article_id=a.id AND title=a.title ORDER BY revision LIMIT 1) version_first ON true
    LEFT JOIN LATERAL(SELECT category FROM analyses WHERE article_id=a.id AND input_revision=a.revision ORDER BY id DESC LIMIT 1) analysis ON true
    WHERE (${candidate}) OR a.url=ANY(${urls})`;
  if (!rows.length) return [];
  const { events, editions } = await reportedCoverage(db);
  const materials = rows.map(row => {
    const versions = editorialVersionSourceIds.includes(row.source_id) ? newsVersions(row.title, row.body_text) : [];
    const event_id = row.event_id && versions.length ? row.event_id + ':version:' + versions.join(',') : row.event_id;
    const used = editions.get(row.id)?.some(old => !old.length || versions.every(v => old.includes(v)));
    return { ...row, event_id, already_published: !!used || (event_id !== null && events.has(event_id)) };
  });
  if (!('ids' in scope) || urls.length) return materials;
  const byId = new Map(materials.map(row => [row.id, row]));
  return scope.ids.flatMap(id => byId.get(id) ?? []);
}
