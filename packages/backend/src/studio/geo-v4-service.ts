import { z } from 'zod';
import { readFile } from 'node:fs/promises';
import { sentinelEvidence, runWrite } from '@aihot/contracts/geo-v4';
import { CHIPSHOW_SITES } from '@aihot/contracts/chipshow-sites';
import {
  auditRecord,
  belongsToSite,
  checkWrite,
  generateWrite,
  type Audit,
  type AuditView,
  type Fact,
  type Overview,
  type Site,
  type offlineAudit,
  type liveAudit,
} from '@aihot/contracts/geo-v4';
import { config } from '../config.ts';
import type { Sql, Tx } from '../db.ts';
import { markdownBody } from '../content/markdown.ts';
import { sha256, stableJson } from '../lib/ids.ts';
import { readGeoOutcomeProjection } from './studio-geo-outcomes.ts';
import { evaluate18, extractPageFacts } from './geo-site-audit-18.ts';
import {
  canonicalUrl,
  attributedWeek,
  breakdown,
  compareRuns,
  deriveOperations,
  pagesAt,
  moneyLine,
} from './geo-monitor-diff.ts';
import { scoreFlows } from './geo-flows-engine.ts';
import { checkContent, generateContent } from './geo-content-policy.ts';
import { captureAuditPage } from './live-url-sentinel.ts';
import { GeoProblem, NewerGeoVersion, readSiteState, saveAudit, saveRun } from './geo-v4-store.ts';

type Media = { asset: string; artifact: string; jpg: string; webp: string; real: boolean };
type Cached = { fingerprint: string; facts: Map<string, Fact>; count: number; approved: number };
const caches = new WeakMap<Sql, Map<Site, Cached>>();
/** In this immutable import the only in-place fact update is a promotion, timestamped by kb_promotions.ts. */
export async function projection(tx: Tx, db: Sql, site: Site): Promise<Cached & { media: Media[] }> {
  let cache = caches.get(db);
  if (!cache) {
    cache = new Map();
    caches.set(db, cache);
  }
  const cached = cache.get(site);
  const [row] = await tx<{ fingerprint: string; count: number; rows: Fact[] | null; media: Media[] }[]>`
    WITH records AS MATERIALIZED (
      SELECT r.record_id AS id,r.cfg_id AS entity,r.item_label AS field,r.source_value AS value,r.scope_text AS scope,
        r.source_url AS "sourceUrl",lower(coalesce(p.target_site,r.region_scope)) AS site,
        p.ts AS updated_at,(r.publishable AND r.normalized_state='VERIFIED' AND p.to_state='VERIFIED'
        AND p.target_site=${site.toUpperCase()} AND (r.region_scope IN (${site.toUpperCase()},'GLOBAL') OR
        (r.region_scope='US_EU' AND p.target_site IN ('US','EU')) OR (r.region_scope='UNSCOPED' AND p.neutral_physical_spec))) IS TRUE AS approved
      FROM kb_records r LEFT JOIN kb_promotions p USING(record_id)
    ), stamp AS (SELECT count(*)::int AS n,count(*)::text||'/'||coalesce(max(updated_at)::text,'') AS fp FROM records)
    SELECT n AS count,fp AS fingerprint,CASE WHEN fp IS DISTINCT FROM ${cached?.fingerprint ?? null}
      THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'entity',entity,'field',field,'value',value,
        'sourceUrl',"sourceUrl",'scope',scope,'site',CASE WHEN site IN ('us','eu','global') THEN site ELSE ${site} END,'approved',approved,'publicAllowed',approved)), '[]') FROM records)
      ELSE NULL END AS rows,(SELECT coalesce(jsonb_agg(jsonb_build_object('asset',m.asset_id,'artifact',b.artifact_id,'webp',b.public_webp_url,'jpg',b.public_jpg_url,'real',figure->>'evidenceLevel'='photograph')),'[]')
        FROM media_lineage_assets m JOIN artifact_media_bindings b USING(asset_id)
        JOIN studio_drafts d ON d.document->'interlock'->>'artifactId'=b.artifact_id AND d.status='approved'
        CROSS JOIN LATERAL jsonb_array_elements(d.document->'interlock'->'figures') figure
        WHERE m.publishable AND d.document->'interlock'->>'site'=${site.toUpperCase()} AND figure->>'assetId'=m.asset_id
        AND figure->>'sourceSha256'=m.source_sha256 AND figure->>'webpSha256'=m.webp_sha256 AND figure->>'webpPath'=b.public_webp_url
        AND (figure->>'licenseScope' IN ('GLOBAL_WEB',${site.toUpperCase() + '_WEB'}) OR (figure->>'licenseScope'='US_EU_WEB' AND ${site}<>'global'))) AS media FROM stamp`;
  if (!row) throw Error('缺少事实投影指纹');
  if (row.rows === null) {
    if (!cached) throw Error('事实投影缓存不一致');
    return { ...cached, media: row.media };
  }
  const facts = new Map(row.rows.map((f) => [f.id, f])),
    value = {
      fingerprint: row.fingerprint,
      count: row.count,
      approved: row.rows.filter((f) => f.approved).length,
      facts,
    };
  cache.set(site, value);
  return { ...value, media: row.media };
}
export function requireSiteUrl(raw: string, site: Site) {
  if (!belongsToSite(raw, site)) throw new GeoProblem(422, '网址不属于当前站点，或属于独立的语言站');
}
export async function importRun(db: Sql, site: Site, input: z.infer<typeof runWrite>, actor: string, asOf: string) {
  if (!input.reachabilityDay) return saveRun(db, site, input, actor, asOf);
  let text: string;
  try {
    text = await readFile(
      'D:/CHIPSHOW_ANALYTICS/supervision_v1/daily/' + input.reachabilityDay + '/live_sentinel_snapshot.json',
      'utf8',
    );
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') throw new GeoProblem(404, '所选日期还没有已存的受控访问快照');
    throw e;
  }
  const raw = z
    .object({ origin: z.literal('production_measured'), results: z.array(sentinelEvidence) })
    .parse(JSON.parse(text.replace(/^\uFEFF/, '')));
  const rows = raw.results.filter(
    (r) =>
      r.state === 'live' &&
      belongsToSite(r.url, site) &&
      Date.parse(r.observedAt) >= Date.parse(input.windowStart) &&
      Date.parse(r.observedAt) <= Date.parse(input.windowEnd) &&
      Date.parse(r.observedAt) <= Date.parse(asOf),
  );
  if (!rows.length) throw new GeoProblem(422, '该快照在所选站点与监测窗口内没有线上观测');
  return saveRun(db, site, input, actor, asOf, rows);
}
async function readContext(db: Sql, site: Site) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const state = await readSiteState(tx, site),
      truth = await projection(tx, db, site),
      outcomes = await readGeoOutcomeProjection(tx, site);
    return { state, truth, outcomes };
  });
}
function deriveOverview(
  context: Awaited<ReturnType<typeof readContext>> | null,
  site: Site,
  now: string,
  selected?: string,
  comparison: 'prev' | 'baseline' = 'prev',
): Overview {
  if (!context && selected) throw new NewerGeoVersion();
  const evidence = { facts: context?.truth.facts ?? new Map<string, Fact>(), independent: new Set<string>() };
  const state = context?.state,
    records = state?.runs ?? [],
    superseded = new Set(records.map((r) => r.input.supersedesRunId));
  const runs = records
    .filter((r) => !superseded.has(r.id))
    .sort((a, b) => Date.parse(b.input.windowEnd) - Date.parse(a.input.windowEnd));
  const selectedRun = selected ? records.find((r) => r.id === selected) : runs[0];
  if (selected && !selectedRun) throw new GeoProblem(404, '本站没有这期监测');
  const asOf = selected && selectedRun ? selectedRun.input.windowEnd : now;
  const run = selectedRun ?? null,
    prior =
      run &&
      (comparison === 'baseline'
        ? records.find((r) => r.id === state?.index.baseline)
        : runs.find((r) => Date.parse(r.input.windowEnd) <= Date.parse(run.input.windowStart)));
  const assets = new Map(
    (context?.truth.media ?? []).flatMap((m) =>
      [m.jpg, m.webp].map((url) => [url, { authorized: true, real: m.real }] as const),
    ),
  );
  const auditsAt = (cutoff: string) => (state?.audits ?? [])
    .filter((a) => Date.parse(a.observedAt) <= Date.parse(cutoff))
    .map((a) => ({
      audit: a,
      rules: evaluate18(a.facts, a.pageKind, { ...a, ...evidence, asOf: cutoff, assets }),
    }));
  const audits = auditsAt(asOf);
  const history = context?.outcomes.history ?? [];
  const pages = pagesAt(history, asOf);
  const flow = scoreFlows(run, evidence, audits, pages, asOf);
  const diff = run && prior ? compareRuns(prior, run, evidence, auditsAt, history) : null;
  const views: AuditView[] = audits.map(({ audit: a, rules }) => {
    const counts = { PASS: 0, FAIL: 0, GRAY: 0, PENDING_PM: 0, NA: 0 },
      groups = ['D', 'U', 'T'].map((prefix) => ({ prefix, counts: { ...counts } }));
    for (const r of rules) {
      counts[r.state]++;
      groups.find((g) => r.id.startsWith(g.prefix))!.counts[r.state]++;
    }
    return { id: a.id, targetUrl: a.targetUrl, observedAt: a.observedAt, rules, counts, groups };
  });
  const ops = deriveOperations({
    site,
    asOf,
    run,
    flow,
    pages,
    diff,
    audits: views,
    reachHistory: runs.flatMap((r) => r.sentinel ?? []),
    liveAudits: audits.filter((a) => a.audit.origin === 'CONTROLLED_FETCH'),
    money: moneyLine(asOf, attributedWeek(run, evidence, asOf)),
    trends: {
      baseline: runs.find((r) => r.id === state?.index.baseline),
      runs,
      evidence,
      clicks: context?.outcomes.pageClicks ?? [],
    },
  });
  return {
    site,
    asOf,
    revision: state?.index.revision ?? 0,
    baseline: state?.index.baseline ?? null,
    newer: !context,
    valves: {
      studioDeliveryMode: config.studioDeliveryMode,
      wpDraftPushEnabled: config.wpDraftPushEnabled,
      collectEnabled: config.collectEnabled,
    },
    flow,
    diff,
    ...ops,
    audits: views,
    runs: runs.map((r) => ({ id: r.id, start: r.input.windowStart, end: r.input.windowEnd })),
    breakdown: breakdown(run),
    pages,
    facts: { available: context?.truth.count ?? 0, approved: context?.truth.approved ?? 0 },
  };
}
export async function overview(db: Sql, site: Site, asOf: string) {
  const context = await readContext(db, site).catch((e) => {
    if (e instanceof NewerGeoVersion) return null;
    throw e;
  });
  return deriveOverview(context, site, asOf);
}
export async function readConfig(db: Sql, site: Site) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const state = await readSiteState(tx, site);
    return state.config;
  });
}
export async function readRun(db: Sql, site: Site, id: string, asOf: string, compare: 'prev' | 'baseline') {
  const context = await readContext(db, site),
    data = deriveOverview(context, site, asOf, id, compare);
  const raw = context.state.runs.find((r) => r.id === id);
  if (!raw) throw new GeoProblem(404, '本站没有这期监测');
  return { run: raw, asOf: data.asOf, flow: data.flow, diff: data.diff, breakdown: data.breakdown };
}
export async function createAudit(
  db: Sql,
  site: Site,
  input: z.infer<typeof offlineAudit> | z.infer<typeof liveAudit>,
  actor: string,
  asOf: string,
  read = captureAuditPage,
) {
  const live = 'explicitUserAction' in input;
  if (live && !config.collectEnabled) throw new GeoProblem(403, '在线体检当前关闭，可粘贴本地源代码');
  requireSiteUrl(input.targetUrl, site);
  let html: string,
    origin: Audit['origin'],
    capture: Audit['capture'] = null,
    observedAt = asOf;
  if (live) {
    origin = 'CONTROLLED_FETCH';
    try {
      ({ html, capture } = await read(site, input.targetUrl));
    } catch (e) {
      throw new GeoProblem(
        e instanceof RangeError ? 422 : e instanceof Error && e.name === 'TimeoutError' ? 504 : 502,
        '受控单页访问失败，请检查网址或使用离线体检',
      );
    }
  } else {
    origin = input.source.kind;
    if (input.source.kind === 'LOCAL_DRAFT') {
      const { draftId, draftVersion } = input.source;
      const [r] = await db.begin(
        'read only',
        async (tx) => tx<
          { title: string; body: string; canonical: string | null }[]
        >`SELECT document->>'title_en' AS title,document->>'body_en' AS body,
        document->'interlock'->>'canonicalUrl' AS canonical FROM studio_drafts WHERE id=${draftId} AND version=${draftVersion}`,
      );
      if (!r) throw new GeoProblem(404, '没有找到该版本草稿');
      if (r.canonical && canonicalUrl(r.canonical) !== canonicalUrl(input.targetUrl))
        throw new GeoProblem(422, '草稿网址与当前页面不符');
      const title = r.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      html =
        '<title>' + title + '</title><main><h1>' + title + '</h1>' + markdownBody(r.body, input.targetUrl) + '</main>';
    } else {
      html = input.source.html;
      if (input.source.kind === 'IMPORTED_SNAPSHOT') observedAt = input.source.observedAt;
    }
  }
  if (Buffer.byteLength(html) > 2097152) throw new GeoProblem(413, '源代码超过 2 MB');
  const audit = auditRecord.parse({
    schemaVersion: 1,
    id: input.requestId,
    site,
    createdAt: asOf,
    observedAt,
    pageKind: input.pageKind,
    targetUrl: input.targetUrl,
    origin,
    capture,
    facts: extractPageFacts(html),
    evidence: live ? {} : input.evidence,
  });
  return saveAudit(db, site, audit, sha256(stableJson(input)), actor);
}
export async function contentCheck(db: Sql, site: Site, input: z.infer<typeof checkWrite>) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const truth = await projection(tx, db, site);
    const { config } = await readSiteState(tx, site);
    const { bindingStates: _, ...policy } = checkContent(
      input,
      { facts: truth.facts, independent: new Set() },
      new Map(truth.media.map((m) => [m.asset + '\0' + m.artifact, m.real])),
      config.brand.narratives,
    );
    return policy;
  });
}
export async function contentGenerate(db: Sql, site: Site, input: z.infer<typeof generateWrite>) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const truth = await projection(tx, db, site),
      panel = await readGeoOutcomeProjection(tx, site);
    const owner = Object.values(CHIPSHOW_SITES).find((s) => s.geoKey === site)!;
    return generateContent(input, site, { facts: truth.facts, independent: new Set() }, [
      { url: 'https://' + owner.canonicalHost + '/', title: 'Chipshow' },
      ...panel.outcomes
        .filter((o) => o.publicationState === 'published_verified')
        .map((o) => ({ url: o.publishedUrl, title: o.draftTitleEn ?? o.publishedUrl })),
    ]);
  });
}
