import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { readBoundClaims, readBoundMediaAssets, readTopicBridge } from '../geo-gate/bindings.ts';
import { artifactHash, evaluateRelease, type ReleaseCandidate } from '../geo-gate/index.ts';
import { strictPolicy, type GateConfig } from '../kb-ingest/policy.ts';
import { touchesSharedTemplate, transitionWorkItem, type ApprovalReceipt, type WorkItem } from './index.ts';

/** Server-side entry for a reviewed artifact. Claim, media lineage, and topic-bridge permissions
 * come from the same REPEATABLE READ DB snapshot as the release decision. */
export async function releaseReviewedArtifact(db:postgres.Sql, workItemId:string,
  doc:Omit<ReleaseCandidate,'claims'>, changedPaths:readonly string[], owner?:ApprovalReceipt, config:GateConfig = strictPolicy) {
  return db.begin('isolation level repeatable read',async tx => {
    const [item] = await tx<WorkItem[]>`SELECT w.state,w.lane,w.site,a.id AS "artifactId",a.content_hash AS "contentHash"
      FROM interlock_work_items w JOIN interlock_artifacts a ON a.work_item_id=w.id
      WHERE w.id=${workItemId} AND a.id=${doc.artifactId} FOR UPDATE OF w,a`;
    if (!item) throw Error('Unknown work item or artifact');
    if (changedPaths.some(touchesSharedTemplate)) {
      const state = transitionWorkItem(item,{to:'RELEASED',changedPaths});
      await tx`UPDATE interlock_work_items SET state=${state},template_touch_blocked=true WHERE id=${workItemId}`;
      return {state,verdict:null,releaseId:null};
    }
    if (item.contentHash !== artifactHash(doc) || item.site !== doc.site) throw Error('Artifact version mismatch');
    const claims = await readBoundClaims(tx,doc.inventory?.claimIds ?? []);
    const dbMedia = await readBoundMediaAssets(tx,doc.artifactId);
    const dbTopic = await readTopicBridge(tx,workItemId);
    const mediaAssets = dbMedia.length || config.requireMediaLineage ? dbMedia : doc.mediaAssets;
    const topicBridge = dbTopic ?? doc.topicBridge;
    const verdict = evaluateRelease({...doc,claims,mediaAssets,topicBridge},config);
    const gate = {id:randomUUID(),verdict};
    const state = transitionWorkItem(item,{to:'RELEASED',changedPaths,owner,gate});
    const releaseId = randomUUID();
    await tx`INSERT INTO interlock_releases
      (id,work_item_id,artifact_id,content_hash,lane,site,gate_verdict,gate_receipt_id,owner_receipt_id)
      VALUES (${releaseId},${workItemId},${item.artifactId},${item.contentHash},${item.lane},${item.site},
        ${verdict.status},${gate.id},${owner?.id ?? null})`;
    await tx`UPDATE interlock_work_items SET state=${state} WHERE id=${workItemId}`;
    return {state,verdict,releaseId};
  });
}
