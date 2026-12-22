import { reviewedFigureSchema, CHIPSHOW_SITES } from '@aihot/contracts/studio-interlock';
import type { Fact, Site } from '@aihot/contracts/geo-v4';
import { rightsRecord } from '@aihot/contracts/geo-v5';
import type { Tx } from '../db.ts';
import { mediaLineageFailures, type BoundMediaAsset } from '../geo-gate/media.ts';
import { approvedFigureBindings } from './studio-figure-lineage.ts';
import { checkRights, matchesFigure, rightsPrefix } from './studio-figure-auth.ts';

type Selection = { draftId: string; draftVersion: number; artifactId: string; available: string;
  figure: unknown; asset: BoundMediaAsset; roadway: boolean; history: { at: string; grant: unknown }[] };

function factRows(tx: Tx, site: Site) {
  return tx`WITH records AS (
      SELECT r.record_id AS id,r.cfg_id AS entity,r.item_label AS field,r.source_value AS value,r.scope_text AS scope,
        r.source_url AS "sourceUrl",lower(coalesce(p.target_site,r.region_scope)) AS site,
        (r.publishable AND r.normalized_state='VERIFIED' AND p.to_state='VERIFIED'
        AND p.target_site=${site.toUpperCase()} AND (r.region_scope IN (${site.toUpperCase()},'GLOBAL') OR
        (r.region_scope='US_EU' AND p.target_site IN ('US','EU')) OR (r.region_scope='UNSCOPED' AND p.neutral_physical_spec))) IS TRUE AS approved
      FROM kb_records r LEFT JOIN kb_promotions p USING(record_id)
    )
    SELECT id,entity,field,value,scope,"sourceUrl",approved,approved AS "publicAllowed",
      CASE WHEN site IN ('us','eu','global') THEN site ELSE ${site} END AS site FROM records`;
}

export async function geoFacts(tx: Tx, site: Site) {
  const facts = await tx<Fact[]>`${factRows(tx, site)}`;
  return new Map(facts.map(f => [f.id, f]));
}

// Read the same facts and the media ledger in one statement for the two comparison windows.
export async function geoEvidence(tx: Tx, site: Site) {
  const release = Object.values(CHIPSHOW_SITES).find(s => s.geoKey === site)!.releaseKey;
  const [row] = await tx<{ rows: Fact[]; media: Selection[]; snapshot: Date }[]>`
    SELECT statement_timestamp() AS snapshot,
      (SELECT coalesce(jsonb_agg(f),'[]') FROM (${factRows(tx, site)}) f) AS rows,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
          'draftId',s.id,'draftVersion',s.version,'artifactId',s.artifact,
          'available',s.available,'figure',s.figure,'asset',s.asset,'roadway',s.roadway,
          'history',(SELECT coalesce(jsonb_agg(jsonb_build_object('at',created_at,'grant',after) ORDER BY id DESC),'[]')
            FROM audit_log WHERE action='studio.figure.rights'
            AND subject=concat_ws('/',${rightsPrefix(site)}::text,s.id,s.version,s.artifact,s.asset->>'asset_id')))
          ORDER BY s.id,s.slot),'[]')
        FROM (${approvedFigureBindings(tx, release)}) s) AS media`;
  if (!row) throw Error('未取得品牌事实与素材记录');
  const facts = new Map(row.rows.map(f => [f.id, f]));
  const candidates = row.media.flatMap(({ figure, asset, available, history, roadway, ...context }) => {
    const parsed = reviewedFigureSchema.safeParse(figure);
    if (!parsed.success) {
      console.warn(JSON.stringify({ level: 'warn', msg: 'invalid reviewed figure', site, draftId: context.draftId }));
      return [];
    }
    const item = parsed.data;
    if (!matchesFigure(item, asset) || mediaLineageFailures([asset], release, roadway, true).length) return [];
    const grants = history.map(h => {
      const result = rightsRecord.safeParse(h.grant);
      if (!result.success) {
        console.warn(JSON.stringify({ level: 'warn', msg: 'invalid figure authorization', site, draftId: context.draftId }));
        // A broken revocation still supersedes earlier grants. Do not filter it out.
        return { at: Date.parse(h.at), record: null };
      }
      const recorded = Date.parse(h.at), revoked = result.data.revokedAt;
      return { at: revoked ? Math.min(recorded, Date.parse(revoked)) : recorded, record: result.data };
    });
    return [{ item, asset, context: { ...context, site: release }, since: Date.parse(available), grants }];
  });
  const snapshot = row.snapshot;
  function mediaAt(cutoff?: Date) {
    const now = cutoff ?? snapshot;
    const assets = new Map<string, { authorized: boolean; real: boolean }>();
    const authorized = new Map<string, boolean>();
    for (const { item, asset, context, since, grants } of candidates) {
      if (since > now.getTime()) continue;
      const entry = cutoff ? grants.find(g => g.at <= now.getTime()) : grants[0];
      if (entry && (!entry.record || entry.record.revokedAt)) continue;
      const grant = entry?.record ?? null;
      if (checkRights(grant, item, context, 'web', now).length) continue;
      const real = item.evidenceLevel === 'photograph';
      for (const url of [asset.public_jpg_url, asset.public_webp_url]) assets.set(url, { authorized: true, real });
      if (grant) authorized.set(grant.provenanceId + '\0' + grant.rightsId, real);
    }
    return { assets, authorized };
  }
  return { facts, mediaAt, count: facts.size, approved: row.rows.filter(f => f.approved).length };
}
