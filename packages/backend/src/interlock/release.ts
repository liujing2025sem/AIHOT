import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import type { InterlockDraftRequest, InterlockPreflightDryRunResult } from '@aihot/contracts/studio-interlock';
import { readBoundClaims, readBoundMediaAssets, readTopicBridge } from '../geo-gate/bindings.ts';
import { artifactHash, evaluateRelease, type ReleaseCandidate } from '../geo-gate/index.ts';
import { publicBody } from '../geo-gate/schema.ts';
import { strictPolicy, wave12InterlockPreset, type GateConfig } from '../kb-ingest/policy.ts';
import { readAdoptedFigures, readStudioInterlockDocument, type CandidateDocument, type StudioInterlockDocument } from '../studio/studio-interlock-document.ts';
import { touchesSharedTemplate, transitionWorkItem, type ApprovalReceipt, type WorkItem } from './index.ts';
import { downgradeUnverifiedPhysicalClaims } from './physical-claims.ts';
import { projectSiteCopy } from './site-copy.ts';

async function readItem(tx: postgres.TransactionSql, workItemId: string, artifactId: string, lock: boolean) {
  const [item] = await tx<WorkItem[]>`SELECT w.state,w.lane,w.site,a.id AS "artifactId",a.content_hash AS "contentHash"
    FROM interlock_work_items w JOIN interlock_artifacts a ON a.work_item_id=w.id
    WHERE w.id=${workItemId} AND a.id=${artifactId} ${lock ? tx`FOR UPDATE OF w,a` : tx``}`;
  return item;
}

async function readBindings(tx: postgres.TransactionSql, workItemId: string, doc: CandidateDocument, questionId?: string) {
  const [claims, mediaAssets, topicBridge] = await Promise.all([
    readBoundClaims(tx, doc.inventory?.claimIds ?? []), readBoundMediaAssets(tx, doc.artifactId), readTopicBridge(tx, workItemId, questionId),
  ]);
  return {claims, mediaAssets, topicBridge};
}

function matchesArtifact(item: WorkItem, doc: CandidateDocument) {
  return item.contentHash === artifactHash(doc) && item.site === doc.site;
}

function evaluateBoundArtifact(doc: CandidateDocument, bound: Awaited<ReturnType<typeof readBindings>>, config: GateConfig,
  documentTopic?: ReleaseCandidate['topicBridge']) {
  const mediaAssets = bound.mediaAssets.length || config.requireMediaLineage ? bound.mediaAssets : doc.mediaAssets;
  return evaluateRelease({...doc, claims:bound.claims, mediaAssets, topicBridge:bound.topicBridge ?? documentTopic}, config);
}

/** The formal release owns the write locks and retains its original policy and receipt semantics. */
export async function releaseReviewedArtifact(db:postgres.Sql, workItemId:string,
  doc:Omit<ReleaseCandidate,'claims'>, changedPaths:readonly string[], owner?:ApprovalReceipt, config:GateConfig = strictPolicy) {
  return db.begin('isolation level repeatable read',async tx => {
    const item = await readItem(tx, workItemId, doc.artifactId, true);
    if (!item) throw Error('Unknown work item or artifact');
    if (changedPaths.some(touchesSharedTemplate)) {
      const state = transitionWorkItem(item,{to:'RELEASED',changedPaths});
      await tx`UPDATE interlock_work_items SET state=${state},template_touch_blocked=true WHERE id=${workItemId}`;
      return {state,verdict:null,releaseId:null};
    }
    if (!matchesArtifact(item, doc)) throw Error('Artifact version mismatch');
    const bound = await readBindings(tx, workItemId, doc);
    const verdict = evaluateBoundArtifact(doc, bound, config, doc.topicBridge);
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

type PublicDraft = Pick<ReturnType<typeof projectSiteCopy>, 'articleHtml'|'faqs'|'graph'|'figures'> & {
  studio: StudioInterlockDocument; contentHash: string;
};
type Snapshot = InterlockPreflightDryRunResult & {page: PublicDraft | null};
export function dryRunInterlockPreflight(db: postgres.Sql, workItemId: string, doc: CandidateDocument, config?: GateConfig): Promise<Snapshot>;
export function dryRunInterlockPreflight(db: postgres.Sql, draft: InterlockDraftRequest): Promise<Snapshot>;
export async function dryRunInterlockPreflight(db: postgres.Sql, source: string | InterlockDraftRequest,
  suppliedDoc?: CandidateDocument, config: GateConfig = wave12InterlockPreset): Promise<Snapshot> {
  const policy = {...config, requireMediaLineage:true};
  return db.begin('isolation level repeatable read read only', async (tx): Promise<Snapshot> => {
    const loaded = typeof source === 'string' ? undefined : await readStudioInterlockDocument(tx, source);
    if (loaded && !loaded.doc) return {
      verdict:{status:'FAIL', failures:[loaded.error], site:null, artifactId:null, contentHash:null, seoScore:null, conversion:null},
      downgradedClaims:[], adoptedMedia:[], topicBridge:null, page:null, releaseWritten:false, externalWrites:0,
    };
    const studio = loaded?.doc ? loaded : undefined;
    const doc = studio?.doc ?? suppliedDoc;
    if (!doc) throw Error('A reviewed release document is required');
    const workItemId = typeof source === 'string' ? source : studio!.review.workItemId;
    const item = await readItem(tx, workItemId, doc.artifactId, false);
    const bound = await readBindings(tx, workItemId, doc, studio?.review.questionId);
    const failures = [...(studio?.failures ?? [])];
    if (!item) failures.push('ARTIFACT_MISSING');
    else if (item.state === 'BLOCKED' || item.state === 'DERAILED') failures.push('WORK_ITEM_'+item.state);
    if (!bound.topicBridge) failures.push('TOPIC_BRIDGE_MISSING');
    const adopted = studio ? await readAdoptedFigures(tx, studio, bound.mediaAssets) : undefined;
    if (adopted) failures.push(...adopted.failures);
    const copy = studio && adopted ? projectSiteCopy(doc, studio.review, adopted.figures, bound.claims, policy) : undefined;
    const candidate = copy?.candidate ?? doc;
    const gate = evaluateBoundArtifact(candidate, {...bound, claims:copy?.claims ?? bound.claims}, policy);
    failures.push(...gate.failures, ...(copy?.failures ?? []));
    if (item && !matchesArtifact(item, candidate)) failures.push('ARTIFACT_VERSION');
    const verdict = {...gate, status:failures.length ? 'FAIL' as const : 'PASS' as const, failures:[...new Set(failures)]};
    const downgradedClaims = copy?.downgradedClaims ?? downgradeUnverifiedPhysicalClaims(
      [doc.titleEn, doc.metaDescriptionEn, ...publicBody(doc.markdown).split(/\n+|(?<=[.!?])\s+/),
        ...bound.claims.map(c => c.text), ...(doc.proposedClaims ?? [])], bound.claims, doc.site, policy);
    const topic = bound.topicBridge;
    return {verdict, downgradedClaims, adoptedMedia:adopted?.figures.map(f => f.media) ?? [],
      topicBridge:topic ? {questionId:topic.question_id, ownerSite:topic.owner_site, sourceSnapshotSha256:topic.source_sqlite_sha256, reviewStatus:topic.topic_status} : null,
      page:verdict.status === 'PASS' && studio && copy ? {studio, contentHash:gate.contentHash, articleHtml:copy.articleHtml, graph:copy.graph, faqs:copy.faqs, figures:copy.figures} : null,
      releaseWritten:false, externalWrites:0};
  });
}
