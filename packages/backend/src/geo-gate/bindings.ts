import type postgres from 'postgres';
import type { BoundClaim } from './index.ts';

// Use claim IDs from the reviewed artifact inventory; a missing ID stays missing for the gate.
export async function readBoundClaims(db:postgres.Sql | postgres.TransactionSql, ids:readonly string[]):Promise<BoundClaim[]> {
  if (!ids.length) return [];
  return db<BoundClaim[]>`SELECT c.claim_id,c.text,c.text_sha256,c.site,coalesce(jsonb_agg(jsonb_build_object(
    'record_id',r.record_id,'publishable',r.publishable AND p.id IS NOT NULL,
    'normalized_state',r.normalized_state,'record_type',r.record_type,'region_scope',r.region_scope,
    'source_url',r.source_url,'neutral_physical_spec',coalesce(p.neutral_physical_spec,false))
    ORDER BY r.record_id) FILTER (WHERE r.record_id IS NOT NULL),'[]'::jsonb) AS records
    FROM claims c LEFT JOIN claim_bindings b USING (claim_id)
    LEFT JOIN kb_records r USING (record_id) LEFT JOIN kb_promotions p USING (record_id)
    WHERE c.claim_id IN ${db([...ids])} GROUP BY c.claim_id ORDER BY c.claim_id`;
}
