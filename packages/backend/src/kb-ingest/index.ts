import type postgres from 'postgres';
import { initialMapping, originalStatuses, readSnapshot, resolveState } from './snapshot.ts';
import { regionCompatible, strictPolicy, type GateConfig, type KbState, type Region, type Site } from './policy.ts';

export async function importCommercialKb(db: postgres.Sql, directory: string) {
  const { rows, totals } = await readSnapshot(directory);
  await db.begin(async tx => {
    const mappings = Object.keys(totals.statuses).sort().filter(s => initialMapping(s) !== 'BLOCKED'
      || s === 'CONFLICT_OR_GAP_OPEN' || s === 'PENDING_CRM_SOURCE')
      .map(raw_status => ({raw_status, normalized_state:initialMapping(raw_status)}));
    if (mappings.length) await tx`INSERT INTO kb_status_map ${tx(mappings)} ON CONFLICT (raw_status) DO NOTHING`;
    const stored = await tx<{raw_status:string; normalized_state:KbState}[]>`SELECT * FROM kb_status_map`;
    const map = new Map(stored.map(r => [r.raw_status,r.normalized_state]));
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i,i+200).map(r => ({...r, normalized_state:resolveState(r.record_status,map)}));
      await tx`INSERT INTO kb_records ${tx(batch)} ON CONFLICT (record_id) DO NOTHING`;
      const existing = await tx`SELECT record_id, content_hash FROM kb_records WHERE record_id IN ${tx(batch.map(r => r.record_id))}`;
      const hashes = new Map(existing.map(r => [r.record_id,r.content_hash]));
      for (const row of batch) {
        if (hashes.get(row.record_id) !== row.content_hash) throw Error('Content hash conflict: ' + row.record_id);
      }
    }
  });
  return totals;
}

const topPages = ['billboard-size-6098','vms-csgeo004','rental-prices'] as const;
export interface PromotionReview {
  recordId:string; contentHash:string; actor:string; reason:string; target:Site;
  reviewedRegion?:Site;
  /** Explicit human classification of pure physical/electrical specs, excluding regional terms of sale/compliance. */
  neutralPhysicalSpec?:boolean;
  requiredForPage?:typeof topPages[number];
}

export async function promoteKbRecord(db: postgres.Sql, review: PromotionReview, policy: GateConfig = strictPolicy) {
  if (!review.actor.trim() || !review.reason.trim()) throw Error('Human actor and reason required');
  return db.begin(async tx => {
    // Serialize the initial cohort limit even when two reviewers approve different records.
    await tx`LOCK TABLE kb_promotions IN SHARE ROW EXCLUSIVE MODE`;
    const [row] = await tx`SELECT * FROM kb_records WHERE record_id=${review.recordId} FOR UPDATE`;
    if (!row || row.content_hash !== review.contentHash) throw Error('Unknown record or content hash');
    if (row.publishable || !['CANDIDATE','BLOCKED'].includes(row.normalized_state)
      || !['SPEC_PARAM','ANSWER'].includes(row.record_type)) throw Error('Ineligible promotion');
    const original = originalStatuses.includes(row.record_status) && row.normalized_state === 'CANDIDATE';
    const extra = policy.promotionPolicy === 'originals_plus_top_three' && row.record_type === 'SPEC_PARAM'
      && review.requiredForPage && topPages.includes(review.requiredForPage)
      && !['CONFLICT_OR_GAP_OPEN','PENDING_CRM_SOURCE'].includes(row.record_status);
    if (!original && !extra) throw Error('Outside reviewed cohort');
    if (policy.promotionPolicy === 'originals_plus_top_three'
      && (await tx`SELECT count(*)::int AS n FROM kb_promotions`)[0].n >= 150) throw Error('Promotion cohort limit');
    let region = row.region_scope as Region;
    if (review.reviewedRegion) {
      if (region !== 'UNSCOPED' && !regionCompatible(region,review.reviewedRegion,row.record_type,false,policy)) throw Error('Conflicting region');
      region = review.reviewedRegion;
    }
    const terms = [row.item_label,row.source_value,row.scope_text,row.commercial_copy].join('\n');
    const regionalTerms = /认证|合规|价格|报价|交期|保修|质保|\b(?:certifi\w*|compliance|conformity|pric(?:e|es|ing)|lead[- ]?times?|warrant(?:y|ies))\b/i;
    const neutral = review.neutralPhysicalSpec === true && region === 'UNSCOPED' && !regionalTerms.test(terms);
    if (!regionCompatible(region,review.target,row.record_type,neutral,policy)) throw Error('Incompatible region');
    const [receipt] = await tx`INSERT INTO kb_promotions
      (record_id,actor,from_state,to_state,reason,neutral_physical_spec,target_site,reviewed_page)
      VALUES (${row.record_id},${review.actor},${row.normalized_state},'VERIFIED',${review.reason},${neutral},${review.target},${review.requiredForPage ?? null})
      RETURNING id, ts`;
    await tx`UPDATE kb_records SET normalized_state='VERIFIED', region_scope=${region}, publishable=true WHERE record_id=${row.record_id}`;
    return receipt;
  });
}

if (import.meta.main) {
  const {sql,closeDb} = await import('../db.ts');
  try { console.log(JSON.stringify(await importCommercialKb(sql, process.argv[2] ?? '.data/commercial-kb'), null, 2)); }
  finally { await closeDb(); }
}
