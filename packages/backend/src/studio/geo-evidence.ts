import { reviewedFigureSchema, CHIPSHOW_SITES } from '@aihot/contracts/studio-interlock';
import type { Fact, Site } from '@aihot/contracts/geo-v4';
import { rightsRecord } from '@aihot/contracts/geo-v5';
import type { Tx } from '../db.ts';
import { mediaLineageFailures, type BoundMediaAsset } from '../geo-gate/media.ts';
import { selectedFigureBindings } from './studio-figure-lineage.ts';
import { checkRights, matchesFigure, rightsPrefix } from './studio-figure-auth.ts';

type Selection = { draftId: string; draftVersion: number; artifactId: string; available: string;
  figure: unknown; asset: BoundMediaAsset; roadway: boolean; history: { at: string; grant: unknown }[] };

// One read for the dossier, including the ledger entries needed by both comparison windows.
export async function geoEvidence(tx: Tx, site: Site) {
  const release = Object.values(CHIPSHOW_SITES).find(s => s.geoKey === site)!.releaseKey;
  const [row] = await tx<{ rows: Fact[]; media: Selection[] }[]>`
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
      AS rows,(SELECT coalesce(jsonb_agg(jsonb_build_object(
          'draftId',s.id,'draftVersion',s.version,'artifactId',s.pick->>'artifactId',
          'available',greatest(s.selected_at,s.reviewed_at),'figure',figure,'asset',s.asset,'roadway',s.article_is_vms,
          'history',(SELECT coalesce(jsonb_agg(jsonb_build_object('at',created_at,'grant',after) ORDER BY id DESC),'[]')
            FROM audit_log WHERE action='studio.figure.rights'
            AND subject=concat_ws('/',${rightsPrefix(site)}::text,s.id,s.version,s.pick->>'artifactId',s.pick->>'assetId')))), '[]')
        FROM (${selectedFigureBindings(tx)}) s
        CROSS JOIN LATERAL jsonb_array_elements(s.review->'figures') figure
        WHERE s.status='approved' AND s.asset IS NOT NULL AND s.review->>'site'=${release}
          AND s.review->>'draftVersion'=s.version::text AND s.review->>'artifactId'=s.pick->>'artifactId'
          AND (s.pick->>'adoptedVersion')::int<=s.version AND figure->>'slot'=s.slot::text) AS media`;
  if (!row) throw Error('未取得品牌事实与素材记录');
  const facts = new Map(row.rows.map(f => [f.id, f]));
  const candidates = row.media.flatMap(({ figure, asset, available, history, roadway, ...context }) => {
    const item = reviewedFigureSchema.parse(figure);
    if (!matchesFigure(item, asset) || mediaLineageFailures([asset], release, roadway, true).length) return [];
    const grants = history.map(h => ({ at: Date.parse(h.at), record: rightsRecord.parse(h.grant) }));
    return [{ item, asset, context: { ...context, site: release }, since: Date.parse(available), grants }];
  });
  function mediaAt(now: Date) {
    const assets = new Map<string, { authorized: boolean; real: boolean }>();
    const authorized = new Map<string, boolean>();
    for (const { item, asset, context, since, grants } of candidates) {
      if (since > now.getTime()) continue;
      const grant = grants.find(g => g.at <= now.getTime())?.record ?? null;
      if (checkRights(grant, item, context, 'web', now).length) continue;
      const real = item.evidenceLevel === 'photograph';
      for (const url of [asset.public_jpg_url, asset.public_webp_url]) assets.set(url, { authorized: true, real });
      if (grant) authorized.set(grant.provenanceId + '\0' + grant.rightsId, real);
    }
    return { assets, authorized };
  }
  return { facts, mediaAt, count: facts.size, approved: row.rows.filter(f => f.approved).length };
}
