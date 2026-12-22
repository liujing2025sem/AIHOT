import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';
import { site, type ThreeSiteRequests, type InterlockDraftRequest, type InterlockPreflightDryRunResult } from '@aihot/contracts/studio-interlock';
import { readBoundClaims, readBoundMediaAssets, readTopicBridge } from '../geo-gate/bindings.ts';
import { artifactHash, evaluateRelease, type BoundClaim, type ReleaseCandidate } from '../geo-gate/index.ts';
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

type PublicDraft = Pick<ReturnType<typeof projectSiteCopy>, 'titleEn'|'metaDescriptionEn'|'articleHtml'|'faqs'|'graph'|'figures'|'routing'|'candidates'|'relatedLinks'|'engineeringBasis'> & {
  studio: StudioInterlockDocument; contentHash: string; claims: BoundClaim[];
};
type Snapshot = InterlockPreflightDryRunResult & {page: PublicDraft | null};
export function dryRunInterlockPreflight(db: postgres.Sql, workItemId: string, doc: CandidateDocument, config?: GateConfig): Promise<Snapshot>;
export function dryRunInterlockPreflight(db: postgres.Sql, draft: InterlockDraftRequest): Promise<Snapshot>;
export async function dryRunInterlockPreflight(db: postgres.Sql, source: string | InterlockDraftRequest,
  suppliedDoc?: CandidateDocument, config: GateConfig = wave12InterlockPreset): Promise<Snapshot> {
  return db.begin('isolation level repeatable read read only', tx => readPreflight(tx, source, suppliedDoc, config));
}

export async function readPreflight(tx:postgres.TransactionSql, source:string | InterlockDraftRequest, suppliedDoc?:CandidateDocument,
  config:GateConfig = wave12InterlockPreset, targetSite?:StudioInterlockDocument['review']['site']):Promise<Snapshot> {
  const policy = {...config, requireMediaLineage:true};
  const loaded = typeof source === 'string' ? undefined : await readStudioInterlockDocument(tx, source);
  if (loaded && !loaded.doc) return {
    verdict:{status:'FAIL', failures:[loaded.error], site:null, artifactId:null, contentHash:null, seoScore:null, conversion:null},
    downgradedClaims:[], adoptedMedia:[], topicBridge:null, routing:null, page:null, releaseWritten:false, externalWrites:0,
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
  if (!bound.topicBridge || bound.topicBridge.work_item_id !== workItemId) failures.push('TOPIC_BRIDGE_MISSING');
  if (studio && bound.topicBridge && (bound.topicBridge.question_id !== studio.review.questionId || bound.topicBridge.owner_site !== studio.review.site))
    failures.unshift('TOPIC_BRIDGE_SITE');
  if (targetSite && targetSite !== doc.site) failures.push('TOPIC_BRIDGE_SITE', 'SITE_OWNERSHIP_CONFLICT');
  const adopted = studio ? await readAdoptedFigures(tx, studio, bound.mediaAssets) : undefined;
  if (adopted) failures.push(...adopted.failures);
  const copy = studio && adopted ? projectSiteCopy(doc, studio.review, adopted.figures, bound.claims, policy, bound.topicBridge?.is_vms_topic) : undefined;
  const candidate = copy?.candidate ?? doc;
  const gate = evaluateBoundArtifact(candidate, {...bound, claims:copy?.claims ?? bound.claims}, policy);
  failures.push(...gate.failures, ...(copy?.failures ?? []));
  if (item && !matchesArtifact(item, candidate)) failures.push('ARTIFACT_VERSION');
  const verdict = {...gate, status:failures.length ? 'FAIL' as const : 'PASS' as const, failures:[...new Set(failures)]};
  const downgradedClaims = copy?.downgradedClaims ?? downgradeUnverifiedPhysicalClaims(
    [doc.titleEn, doc.metaDescriptionEn, ...publicBody(doc.markdown).split(/\n+|(?<=[.!?])\s+/),
      ...bound.claims.map(c => c.text), ...(doc.proposedClaims ?? []),
      ...(studio?.review.engineeringBasis ? [studio.review.engineeringBasis] : []),
      ...(studio?.review.relatedLinks ?? []).map(l => l.label)], bound.claims, doc.site, policy);
  const topic = bound.topicBridge;
  return {verdict, routing:copy?.routing ?? null, downgradedClaims, adoptedMedia:adopted?.figures.map(f => f.media) ?? [],
    topicBridge:topic ? {questionId:topic.question_id, ownerSite:topic.owner_site, sourceSnapshotSha256:topic.source_sqlite_sha256, reviewStatus:topic.topic_status} : null,
    page:verdict.status === 'PASS' && studio && copy ? {studio, claims:copy.claims, routing:copy.routing, candidates:copy.candidates, contentHash:gate.contentHash, titleEn:copy.titleEn, metaDescriptionEn:copy.metaDescriptionEn, articleHtml:copy.articleHtml, graph:copy.graph, faqs:copy.faqs, figures:copy.figures, relatedLinks:copy.relatedLinks, engineeringBasis:copy.engineeringBasis} : null,
    releaseWritten:false, externalWrites:0};
}

export function dryRunThreeSitePreflight(db:postgres.Sql, requests:ThreeSiteRequests) {
  return db.begin('isolation level repeatable read read only', async tx => {
    const sites = await Promise.all(site.options.map(async target => {
      const request = requests.find(r => r.site === target);
      if (!request || !('draftId' in request)) return {site:target, status:'MISSING_TOPIC' as const,
        reason:request?.missingReason ?? 'No buyer question assigned to '+target};
      const {page:_page, ...result} = await readPreflight(tx, request, undefined, wave12InterlockPreset, target);
      return {site:target, status:result.verdict.status, ...result};
    }));
    return {sites, externalWrites:0, releaseWritten:false} as const;
  });
}
