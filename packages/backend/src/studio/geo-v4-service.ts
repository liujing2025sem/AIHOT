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
  opportunities,
  compareRuns,
  deriveOperations,
  pagesAt,
  moneyLine,
} from './geo-monitor-diff.ts';
import { scoreFlows } from './geo-flows-engine.ts';
import { checkContent, generateContent } from './geo-content-policy.ts';
import { captureAuditPage } from './live-url-sentinel.ts';
import { GeoProblem, NewerGeoVersion, readDraftContext, readSiteState, saveAudit, saveRun } from './geo-v4-store.ts';

type Media = { provenanceId: string | null; rightsId: string | null; jpg: string; webp: string; real: boolean };
export async function projection(tx: Tx, site: Site) {
  const [row] = await tx<{ rows: Fact[]; media: Media[] }[]>`
    WITH records AS MATERIALIZED (
      SELECT r.record_id AS id,r.cfg_id AS entity,r.item_label AS field,r.source_value AS value,r.scope_text AS scope,
        r.source_url AS "sourceUrl",lower(coalesce(p.target_site,r.region_scope)) AS site,
        (r.publishable AND r.normalized_state='VERIFIED' AND p.to_state='VERIFIED'
        AND p.target_site=${site.toUpperCase()} AND (r.region_scope IN (${site.toUpperCase()},'GLOBAL') OR
        (r.region_scope='US_EU' AND p.target_site IN ('US','EU')) OR (r.region_scope='UNSCOPED' AND p.neutral_physical_spec))) IS TRUE AS approved
      FROM kb_records r LEFT JOIN kb_promotions p USING(record_id)
    )
    SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'entity',entity,'field',field,'value',value,
        'sourceUrl',"sourceUrl",'scope',scope,'site',CASE WHEN site IN ('us','eu','global') THEN site ELSE ${site} END,'approved',approved,'publicAllowed',approved)), '[]') FROM records)
      AS rows,(SELECT coalesce(jsonb_agg(jsonb_build_object('provenanceId',figure->>'provenanceId','rightsId',figure->>'rightsId','webp',b.public_webp_url,'jpg',b.public_jpg_url,'real',figure->>'evidenceLevel'='photograph')),'[]')
        FROM media_lineage_assets m JOIN artifact_media_bindings b USING(asset_id)
        JOIN studio_drafts d ON d.document->'interlock'->>'artifactId'=b.artifact_id AND d.status='approved'
        CROSS JOIN LATERAL jsonb_array_elements(d.document->'interlock'->'figures') figure
        LEFT JOIN LATERAL (
          SELECT after AS evidence FROM audit_log
          WHERE action='studio.figure.rights' AND subject=concat_ws('/', 'studio.geo.rights', ${site}::text, d.id, d.version, b.artifact_id, m.asset_id)
          ORDER BY id DESC LIMIT 1
        ) permission ON true
        WHERE m.publishable AND m.ocr_pixel_cjk_clean AND m.exif_stripped
        AND m.quarantine_state IN ('APPROVED','APPROVED_CROP_ONLY')
        AND (m.region_scope IN ('GLOBAL',${site.toUpperCase()}) OR (m.region_scope='US_EU' AND ${site}<>'global'))
        AND figure->>'derivedJpgSha256'=m.derivative_sha256
        AND d.document->'interlock'->>'draftVersion'=d.version::text
        AND (figure->>'expiresAt' IS NULL OR (figure->>'expiresAt')::timestamptz > now())
        AND (figure->>'revokedAt' IS NULL OR (figure->>'revokedAt')::timestamptz > now())
        AND ((permission.evidence IS NULL AND NOT (figure ?| ARRAY['rightsId','provenanceId']) AND (figure->>'deterministic') IS DISTINCT FROM 'true')
          OR (permission.evidence->>'rightsId'=figure->>'rightsId' AND permission.evidence->>'provenanceId'=figure->>'provenanceId'
          AND permission.evidence->>'sourceSha256'=m.source_sha256 AND permission.evidence->>'artifactId'=b.artifact_id
          AND permission.evidence->>'licenseScope'=figure->>'licenseScope'
          AND permission.evidence->>'draftVersion'=d.version::text AND permission.evidence->>'draftId'=d.id
          AND permission.evidence->>'revokedAt' IS NULL AND permission.evidence->'purposes' ? 'web'
          AND (permission.evidence->>'expiresAt' IS NULL OR (permission.evidence->>'expiresAt')::timestamptz > now())))
        AND d.document->'interlock'->>'site'=${site.toUpperCase()} AND figure->>'assetId'=m.asset_id
        AND figure->>'sourceSha256'=m.source_sha256 AND figure->>'webpSha256'=m.webp_sha256 AND figure->>'webpPath'=b.public_webp_url
        AND (figure->>'licenseScope' IN ('GLOBAL_WEB',${site.toUpperCase() + '_WEB'}) OR (figure->>'licenseScope'='US_EU_WEB' AND ${site}<>'global'))) AS media`;
  if (!row) throw Error('未取得品牌事实与素材记录');
  const facts = new Map(row.rows.map(f => [f.id, f]));
  return { facts, media: row.media, count: facts.size, approved: row.rows.filter(f => f.approved).length };
}
export function authorizedMedia(media: Media[]) {
  return new Map(media.filter(m => m.provenanceId && m.rightsId).map(m => [m.provenanceId + '\0' + m.rightsId, m.real]));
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
      truth = await projection(tx, site),
      outcomes = await readGeoOutcomeProjection(tx, site);
    return { state, truth, outcomes };
  });
}
function deriveOverview(
  context: Awaited<ReturnType<typeof readContext>> | null,
  site: Site,
  now: string,
  selected?: string,
  comparison: string = 'prev',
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
        : comparison === 'prev'
          ? runs.find((r) => Date.parse(r.input.windowEnd) <= Date.parse(run.input.windowStart))
          : records.find(r => r.id === comparison));
  if (comparison !== 'prev' && comparison !== 'baseline' && !prior) throw new GeoProblem(404, '本站没有对应比较期');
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
    return { id: a.id, pageKind: a.pageKind, contentHash: a.facts.contentHash, targetUrl: a.targetUrl, observedAt: a.observedAt, rules, counts, groups };
  });
  const plan = state?.config.plan;
  const latest = runs.find(r => r.plan.version === plan?.version);
  const status = !plan?.concepts.length || !plan.engines.length ? 'unplanned' :
    state?.config.monitoring === 'completed' || state?.config.monitoring === 'paused' ? state.config.monitoring :
    latest ? 'active' : 'ready';
  const dueAt = status === 'active' && latest && plan ?
    new Date(Date.parse(latest.input.windowEnd) + plan.cadenceDays * 86400000).toISOString() : null;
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
    schedule: { status, revision: state?.config.revision ?? 0, version: plan?.version ?? null, dueAt },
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
    opportunities: opportunities(run),
    pages,
    facts: { available: context?.truth.count ?? 0, approved: context?.truth.approved ?? 0 },
  };
}
export async function overview(db: Sql, site: Site, asOf: string, selected?: string) {
  const context = await readContext(db, site).catch((e) => {
    if (e instanceof NewerGeoVersion) return null;
    throw e;
  });
  return deriveOverview(context, site, asOf, selected);
}
export async function readConfig(db: Sql, site: Site) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const state = await readSiteState(tx, site);
    return state.config;
  });
}
export async function readReport(db: Sql, site: Site, asOf: string, selected?: string, compare = 'prev') {
  const context = await readContext(db, site);
  const board = deriveOverview(context, site, asOf, selected, compare);
  const id = selected ?? board.runs[0]?.id;
  const run = context.state.runs.find(r => r.id === id);
  return { board, run };
}
export async function readRun(db: Sql, site: Site, id: string, asOf: string, compare: string) {
  const { run, board } = await readReport(db, site, asOf, id, compare);
  if (!run) throw new GeoProblem(404, '本站没有这期监测');
  return { run, asOf: board.asOf, flow: board.flow, diff: board.diff, breakdown: board.breakdown };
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
      const r = await db.begin('read only', tx => readDraftContext(tx, site, draftId, draftVersion));
      if (!r.title || !r.body) throw new GeoProblem(422, '请先补齐英文标题和正文');
      if (r.canonical && canonicalUrl(r.canonical) !== canonicalUrl(input.targetUrl))
        throw new GeoProblem(422, '草稿网址与当前页面不符');
      const title = r.title.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
      html =
        '<title>' + title + '</title><main><h1>' + title + '</h1>' + markdownBody(r.body, input.targetUrl) + '</main>';
    } else {
      html = input.source.html;
      if (input.source.kind === 'IMPORTED_SNAPSHOT') {
        observedAt = input.source.observedAt;
        if (Date.parse(observedAt) > Date.parse(asOf)) throw new GeoProblem(422, '采样时间晚于当前时间');
      }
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
    const truth = await projection(tx, site);
    const { config } = await readSiteState(tx, site);
    const { bindingStates: _, ...policy } = checkContent(
      input,
      { facts: truth.facts, independent: new Set() },
      authorizedMedia(truth.media),
      config.brand.narratives,
    );
    return policy;
  });
}
export async function contentGenerate(db: Sql, site: Site, input: z.infer<typeof generateWrite>) {
  return db.begin('isolation level repeatable read read only', async (tx) => {
    const truth = await projection(tx, site),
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
