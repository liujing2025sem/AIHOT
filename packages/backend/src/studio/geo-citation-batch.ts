import { z } from 'zod';
import { geoPageKey } from '@aihot/contracts/geo-url';
import { AI_CITATION_PLATFORMS, recordAiCitationCheckCommand, DataOriginTag } from '@aihot/contracts/studio-seo-geo';
import type { Sql } from 'postgres';
import { audit, Conflict } from '../audit.ts';
import { sha256,stableJson } from '../lib/ids.ts';
import { listPublishedGeoOutcomes,recordAiCitationCheck } from './studio-geo-outcomes.ts';

const text=z.string().trim().min(1).max(240);
const spec=z.strictObject({cfgId:text,field:text,value:text});
const sampleSchema=z.strictObject({
  queryId:text.min(2),engine:z.enum(AI_CITATION_PLATFORMS),brandMention:z.boolean(),
  citationUrl:z.httpUrl().nullable(),claims:z.array(spec).max(100),sampledAt:z.iso.datetime({offset:true}),
});
const batchSchema=z.strictObject({outcomeId:text,origin:DataOriginTag,batchId:text,samples:z.array(sampleSchema).min(1).max(200)});
type Spec=z.infer<typeof spec>;
type Sample=z.infer<typeof sampleSchema>;

export function assessSample(sample:Sample,expectedUrl:string,truth:Spec[]) {
  const issues=new Set<string>();
  if (sample.citationUrl && geoPageKey(sample.citationUrl)!==geoPageKey(expectedUrl)) issues.add('WRONG_URL');
  for (const claim of sample.claims) {
    const values=new Set(truth.filter(r=>r.cfgId===claim.cfgId && r.field===claim.field).map(r=>r.value.trim()));
    if (values.size!==1) issues.add('MISSING_TRUTH');
    else if (!values.has(claim.value.trim())) issues.add('SPEC_MISMATCH');
  }
  const record=issues.size ? null : recordAiCitationCheckCommand.parse({
    query:sample.queryId,platform:sample.engine,checkedAt:sample.sampledAt,citedUrl:sample.citationUrl,
    status:sample.citationUrl?'cited':sample.brandMention?'mentioned':'absent',
  });
  return {record,issues:[...issues]};
}

export async function ingestCitationBatch(db:Sql,input:unknown,actor:string) {
  const batch=batchSchema.parse(input);
  return db.begin(async tx=>{
    await tx`SELECT pg_advisory_xact_lock(hashtext('studio.geo_outcomes'))`;
    const panel=await listPublishedGeoOutcomes(tx,{origin:batch.origin});
    const target=panel.outcomes.find(o=>o.id===batch.outcomeId);
    if (!target) throw Object.assign(Error('Unknown registered outcome'),{statusCode:404});
    const market=target.site.toUpperCase();
    const truth=await tx<Spec[]>`SELECT DISTINCT r.cfg_id AS "cfgId",r.item_label AS field,r.source_value AS value
      FROM kb_records r JOIN kb_promotions p USING(record_id)
      WHERE r.publishable AND r.normalized_state='VERIFIED' AND r.record_type='SPEC_PARAM'
      AND EXISTS (SELECT 1 FROM claim_bindings b JOIN claims c USING(claim_id)
        JOIN studio_drafts d ON (d.document->'interlock'->'claimIds') ? c.claim_id
        WHERE b.record_id=r.record_id AND c.site=${market} AND d.id=${target.draftId}
          AND d.version=${target.draftVersion} AND d.status='approved')
      AND p.to_state='VERIFIED' AND p.target_site=${market} AND r.cfg_id<>''
      AND (r.region_scope IN ('GLOBAL',${market}) OR (r.region_scope='US_EU' AND ${market} IN ('US','EU'))
        OR (r.region_scope='UNSCOPED' AND p.neutral_physical_spec))`;
    const results=[];
    for (const sample of batch.samples) {
      const assessed=assessSample(sample,target.publishedUrl,truth);
      if (target.targetGeoTopicId && sample.queryId!==target.targetGeoTopicId) {
        assessed.issues.push('WRONG_QUERY');
        assessed.record=null;
      }
      const key='sample-'+sha256([target.id,sample.engine,sample.queryId,sample.sampledAt].join('\0')).slice(0,32);
      if (assessed.record) await recordAiCitationCheck(tx,target.id,{...assessed.record,origin:batch.origin},actor,{idempotencyKey:key});
      const entry={key,sampleHash:sha256(stableJson(sample)),queryId:sample.queryId,url:target.publishedUrl,origin:batch.origin,sampledAt:sample.sampledAt,...assessed};
      const subject='studio-geo-sample:'+key;
      const [previous]=await tx`SELECT after FROM audit_log WHERE subject=${subject}
        AND action='studio.geo.sample_assessed' ORDER BY id DESC LIMIT 1`;
      if (previous && previous.after.sampleHash!==entry.sampleHash) throw new Conflict('Conflicting replay of the same sample');
      if (!previous) await audit(actor,'studio.geo.sample_assessed',subject,null,null,entry,{db:tx});
      results.push(entry);
    }
    return {batchId:batch.batchId,origin:batch.origin,results};
  });
}
