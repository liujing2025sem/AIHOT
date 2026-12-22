import type postgres from 'postgres';
import type { BoundClaim, TopicBridgeBinding } from './index.ts';
import type { BoundMediaAsset } from './media.ts';

// Use claim IDs from the reviewed artifact inventory; a missing ID stays missing for the gate.
export async function readBoundClaims(db:postgres.Sql | postgres.TransactionSql, ids:readonly string[]):Promise<BoundClaim[]> {
  if (!ids.length) return [];
  return db<BoundClaim[]>`SELECT c.claim_id,c.text,c.text_sha256,c.site,coalesce(jsonb_agg(jsonb_build_object(
    'record_id',r.record_id,'publishable',r.publishable AND p.id IS NOT NULL,
    'normalized_state',r.normalized_state,'record_type',r.record_type,'region_scope',r.region_scope,
    'source_url',r.source_url,'neutral_physical_spec',coalesce(p.neutral_physical_spec,false),
    'signed_physical_text',CASE WHEN r.use_permission='SIGNED_PHYSICAL_SCOPE' AND p.target_site=c.site
      AND btrim(r.source_doc_ref)<>'' AND btrim(r.source_snapshot_ref)<>'' THEN r.source_value END,
    'signed_document_sha256',CASE WHEN r.use_permission='SIGNED_PHYSICAL_SCOPE' AND p.target_site=c.site
      AND btrim(r.source_doc_ref)<>'' AND btrim(r.source_snapshot_ref)<>'' THEN r.source_snapshot_ref END)
    ORDER BY r.record_id) FILTER (WHERE r.record_id IS NOT NULL),'[]'::jsonb) AS records
    FROM claims c LEFT JOIN claim_bindings b USING (claim_id)
    LEFT JOIN kb_records r USING (record_id) LEFT JOIN kb_promotions p USING (record_id)
    WHERE c.claim_id IN ${db([...ids])} GROUP BY c.claim_id ORDER BY c.claim_id`;
}

export async function readBoundMediaAssets(
  db: postgres.Sql | postgres.TransactionSql,
  artifactId: string,
): Promise<BoundMediaAsset[]> {
  return db<BoundMediaAsset[]>`
    SELECT m.asset_id, m.source_origin, m.source_sha256, m.derivative_sha256, m.webp_sha256,
           m.ocr_pixel_cjk_clean, m.exif_stripped, m.quarantine_state, m.region_scope,
           m.vms_roadway_only, m.publishable, b.public_jpg_url, b.public_webp_url, b.jsonld_sha256
    FROM artifact_media_bindings b
    JOIN media_lineage_assets m USING (asset_id)
    WHERE b.artifact_id = ${artifactId}
    ORDER BY m.asset_id`;
}

export async function readTopicBridge(
  db: postgres.Sql | postgres.TransactionSql,
  workItemId: string, questionId?: string,
) {
  type TopicRow = TopicBridgeBinding & {work_item_id:string|null};
  const [row] = await db<TopicRow[]>`
    SELECT work_item_id, question_id, slug, owner_site, source_sqlite_sha256, bridge_mode,
           topic_status, is_vms_topic, community_signal_scope
    FROM topic_bridge_322
    WHERE ${questionId === undefined ? db`work_item_id = ${workItemId}` : db`question_id = ${questionId}`}
    LIMIT 1`;
  return row;
}
