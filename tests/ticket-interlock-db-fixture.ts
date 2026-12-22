import { selectStudioFigure } from '@aihot/backend/studio/studio-figure-lineage';
import { registerMediaLineageAsset, bindArtifactMedia } from '@aihot/backend/kb-ingest/media-lineage';
import { syncTopicBridge322 } from '@aihot/backend/kb-ingest/topic-bridge';
import { promoteKbRecord } from '@aihot/backend/kb-ingest/index';
import { wave12InterlockPreset } from '@aihot/backend/kb-ingest/policy';
import { sql } from '@aihot/backend/db';
import type { exampleDraft } from './ticket-02-fixture.ts';

export async function registerInterlockFixture(f:Awaited<ReturnType<typeof exampleDraft>>) {
  const {site, input, draft, review, media, binding, topic, jpg, claim, recordId, pack} = f;
  const id = input.draftId, url = review.canonicalUrl;
  await sql`INSERT INTO sources(id,name,kind,enabled,first_party) VALUES(${id},${id},'external',false,true)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES(${id},${id},${id},${url},${draft.title_en},now(),now(),'ok',${claim.text})`;
  await sql`INSERT INTO studio_tasks(id,request,created_by) VALUES(${id},${JSON.stringify({writing:{target_url:url}})}::text::jsonb,'fixture')`;
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by) VALUES(${id},${id},${id},${JSON.stringify(draft)}::text::jsonb,'fixture')`;
  await sql`INSERT INTO interlock_work_items(id,lane,site,region) VALUES(${review.workItemId},1,${site},${site})`;
  await sql`INSERT INTO interlock_artifacts VALUES(${review.artifactId},${review.workItemId},${pack.contentHash})`;
  await syncTopicBridge322(sql, {source_sqlite_sha256:topic.source_sqlite_sha256, topics:[topic]});
  await registerMediaLineageAsset(sql, media, jpg);
  await bindArtifactMedia(sql, binding);
  await selectStudioFigure(id,{version:1,figureIndex:0,artifactId:review.artifactId,assetId:media.asset_id,
    sourceSha256:media.source_sha256,derivativeSha256:media.derivative_sha256},'fixture');
  await sql`UPDATE studio_drafts SET created_at='2026-12-05T00:00:00Z', updated_at='2026-12-05T00:00:00Z' WHERE id=${id}`;
  await sql`INSERT INTO kb_records(record_id,cfg_id,record_type,display_title,item_label,source_value,commercial_copy,record_status,
    use_permission,scope_text,source_family,requested_family,source_locator,source_doc_ref,source_snapshot_ref,source_url,
    content_hash,normalized_state,region_scope,publishable) VALUES(${recordId},'','ANSWER',${draft.title_en},'Project check',${claim.text},'',
    'ORIGINAL_DOCUMENT_READ','EDUCATIONAL','Project guide','drawing','drawing','sheet 1','fixture drawing','fixture snapshot',
    ${url},${claim.text_sha256},'CANDIDATE',${site},false)`;
  await promoteKbRecord(sql,{recordId,contentHash:claim.text_sha256,target:site,actor:'fixture',reason:'Reviewed local example'},wave12InterlockPreset);
  await sql`INSERT INTO claims VALUES(${claim.claim_id},${claim.text},${claim.text_sha256},${site})`;
  await sql`INSERT INTO claim_bindings VALUES(${claim.claim_id},${recordId})`;
}
