import type { FastifyInstance } from 'fastify';
import path from 'node:path';
import { readStudioInterlockDocument } from '@aihot/backend/studio/studio-interlock-document';
import type { DraftPreflightSources, InterlockDraftRequest } from '@aihot/contracts/studio-interlock';
import { z } from 'zod';
import { geoOutcomesFilter, commercialKbQuery, interlockDraftRequest, threeSitePreflightRequest, seoGeoBoardOptions } from '@aihot/contracts/studio-seo-geo';
import { listPublishedGeoOutcomes, upsertPublishedGeoOutcome, recordAiCitationCheck, deletePublishedGeoOutcome, recordGscPageClickObservation, recordQualifiedInquiryConfirmation } from '@aihot/backend/studio/studio-geo-outcomes';
import { ingestCitationBatch } from '@aihot/backend/studio/geo-citation-batch';
import { sql } from '@aihot/backend/db';
import { dryRunInterlockPreflight, dryRunThreeSitePreflight } from '@aihot/backend/interlock/release';
import { compileLocalSiteDraftPack } from '@aihot/backend/studio/site-draft-pack';
import { compileCmax4kPack } from '@aihot/backend/studio/cmax-4k-draft-pack';
import { compileOutdoorCslimPack, outdoorGlobalHold } from '@aihot/backend/studio/outdoor-cslim-draft-pack';
import { diffOutdoorDependencies, outdoorDependencies, outdoorMarkets } from '@aihot/contracts/studio-outdoor-eval';
import { replayCmaxInquiry } from '@aihot/contracts/studio-4k-configurator';
import { zipDraftFiles } from '@aihot/backend/studio/draft-pack-assembler';
import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { verifyTenderNotice } from '@aihot/backend/sources/tender-probe';
import { actorOf } from '@aihot/backend/admin/auth';
import { changeProjectCard } from '@aihot/backend/studio/studio';
import { REPO_ROOT } from '@aihot/backend/config';
import {
  createSignalRecommendationCard, getSeoGeoCommandBoard, promoteSearchSignalToQuestion,
  recordStudioPersonaPreflight,
  saveStudioGeoPersonas, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline,
} from '@aihot/backend/studio/studio-seo-geo';
import { sendProblem } from '../http/respond.ts';
import { adminHandler } from './admin-auth.ts';
import { body, orNotFound, param } from './admin.ts';

/** Editorial provenance for the selected revision. Only the dry-run endpoint issues a verdict. */
function draftPreflightSources(input: InterlockDraftRequest): Promise<DraftPreflightSources | null> {
  return sql.begin('isolation level repeatable read read only', async tx => {
    const loaded = await readStudioInterlockDocument(tx, input);
    if (!loaded.doc || loaded.failures.includes('DRAFT_VERSION')) return null;
    const review = loaded.review;
    const [source] = await tx<{ region: DraftPreflightSources['site']; synced_at: Date | null }[]>`
      SELECT w.region, t.synced_at
      FROM interlock_work_items w JOIN interlock_artifacts a ON a.work_item_id = w.id
      LEFT JOIN topic_bridge_322 t ON t.work_item_id = w.id AND t.question_id = ${review.questionId} AND t.owner_site = w.site
      WHERE w.id = ${review.workItemId} AND w.site = ${review.site} AND a.id = ${review.artifactId}`;
    if (!source) return null;
    const claims = review.claimIds.length ? await tx<DraftPreflightSources['claims']>`
      SELECT c.claim_id AS "claimId", r.record_id AS "recordId", r.display_title AS title,
             r.source_family AS "sourceFamily", r.requested_family AS "requestedFamily", r.source_locator AS locator
      FROM claims c JOIN claim_bindings b USING (claim_id) JOIN kb_records r USING (record_id)
      WHERE c.claim_id IN ${tx(review.claimIds)} AND c.site = ${source.region}
      ORDER BY c.claim_id, r.record_id` : [];
    return { site: source.region, jurisdiction: review.projectJurisdiction ?? null,
      topicSyncedAt: source.synced_at?.toISOString() ?? null, claims };
  });
}

export function registerAdminStudioSeoGeo(app: FastifyInstance, readKnowledge = createCommercialKbReader(path.join(REPO_ROOT, '.data', 'commercial-kb'))) {
  const base = '/api/admin/studio/seo-geo';
  app.post(base + '/citation-batches', adminHandler(async (req,_reply,admin) => ingestCitationBatch(sql,body(req),actorOf(admin))));
  app.post(base + '/outdoor-cslim-pack', adminHandler(async (req,reply) => {
    const request = z.union([interlockDraftRequest.extend({market:outdoorMarkets.optional()}),
      z.strictObject({market:z.literal('GLOBAL').optional()})]).parse(body(req));
    if (!('draftId' in request)) return outdoorGlobalHold;
    const result = await compileOutdoorCslimPack(sql,{draftId:request.draftId,draftVersion:request.draftVersion},request.market);
    if (!result.ok) return reply.code(422).send(result);
    const {files,receipt,manifest,archive} = result.pack;
    if (req.headers.accept === 'application/zip') return reply.type('application/zip').send(archive);
    return {ok:true,pack:{receipt,manifest,files:Object.keys(files)},externalWrites:0,releaseWritten:false};
  }));
  app.post(base + '/outdoor-cslim-tco-diff', adminHandler(async (req,reply) => {
    const {prev,next} = z.strictObject({prev:outdoorDependencies,next:outdoorDependencies}).parse(body(req));
    try {
      return {...diffOutdoorDependencies(prev,next),externalWrites:0,releaseWritten:false};
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return reply.code(422).send({ok:false,errorCode:error.message,externalWrites:0,releaseWritten:false});
    }
  }));
  app.post(base + '/cmax-4k-pack', adminHandler(async (req,reply) => {
    const result = await compileCmax4kPack(sql,interlockDraftRequest.parse(body(req)));
    if (!result.ok) return reply.code(422).send(result);
    const {files,receipt,manifest} = result.pack;
    return {...result,pack:{receipt,manifest,files:Object.keys(files)}};
  }));
  app.post(base + '/cmax-4k-inquiry', adminHandler(async (req,reply) => {
    const request = z.strictObject({intent:z.string().max(1800),action:z.enum(['inquiry','submittal']).optional()}).parse(body(req));
    const result = replayCmaxInquiry(request.intent,request.action);
    return reply.code(result.ok ? 200 : 422).send({...result,externalWrites:0,releaseWritten:false});
  }));
  app.get(base, adminHandler(async req => {
    const board = await getSeoGeoCommandBoard(seoGeoBoardOptions.parse(req.query));
    if (!('view' in board) || board.view !== 'preflight' || !board.selectedDraftPersonaInput) return board;
    const { draftId, version } = board.selectedDraftPersonaInput;
    return { ...board, draftSources: await draftPreflightSources({ draftId, draftVersion: version }) };
  }));
  app.get(base + '/commercial-kb', adminHandler(async req => readKnowledge(commercialKbQuery.parse(req.query))));
  app.post(base + '/commercial-kb/bind', adminHandler(async (req, reply, admin) => {
    const input = z.object({taskId:z.string().min(1),kind:z.enum(['reply','replacement']),remove:z.boolean().optional(),id:z.string().trim().min(1).max(200)}).strict().parse(body(req));
    if(input.remove) return orNotFound(req,reply,await changeProjectCard(input.taskId,{kind:input.kind,id:input.id,title:'',evidenceIds:[]},true,actorOf(admin)));
    const result = await readKnowledge({scope:input.kind,q:input.id,page:1,cardId:input.id});
    if(result.state!=='ready' || !result.card || result.card.id!==input.id || result.card.kind!==input.kind)
      return orNotFound(req,reply,null);
    const {id,title,kind,references}=result.card;
    const evidenceIds=references.flatMap(({evidence})=>evidence && evidence.kind!=='competitor' && evidence.status==='verified' ? [evidence.id] : []);
    return orNotFound(req,reply,await changeProjectCard(input.taskId,{id,title,kind,evidenceIds},false,actorOf(admin)));
  }));
  app.post(base + '/tender-probe', adminHandler(async req => verifyTenderNotice(body(req))));
  app.get(base + '/outcomes', adminHandler(async req => listPublishedGeoOutcomes(sql, geoOutcomesFilter.parse(req.query))));
  app.post(base + '/interlock-preflight', adminHandler(async (req, reply) => {
    const {page: _page, ...result} = await dryRunInterlockPreflight(sql, interlockDraftRequest.parse(body(req)));
    if (result.verdict.status === 'FAIL') return reply.code(422).send({...result, ok:false, errorCode:result.verdict.failures[0], pack:null});
    return result;
  }));
  app.post(base + '/three-site-preflight', adminHandler(async req =>
    dryRunThreeSitePreflight(sql, threeSitePreflightRequest.parse(body(req)).drafts)));
  app.post(base + '/local-draft-pack', adminHandler(async (req, reply) => {
    const result = await compileLocalSiteDraftPack(sql, interlockDraftRequest.parse(body(req)));
    if (!result.ok) return reply.code(422).send(result);
    const {files, ...response} = result;
    return response;
  }));
  app.get(base + '/local-draft-pack/:file', adminHandler(async (req, reply) => {
    const file = z.enum(['index.html', 'project-rfq.html', 'draft.zip']).parse(param(req, 'file'));
    const input = interlockDraftRequest.extend({draftVersion:z.coerce.number().int().positive()}).strip().parse(req.query);
    const result = await compileLocalSiteDraftPack(sql, input, file === 'draft.zip' ? 'archive' : 'data-uri');
    if (!result.ok) return reply.code(422).send(result);
    if (file === 'draft.zip') return reply.header('Content-Disposition', 'attachment; filename="site-draft-v'+input.draftVersion+'.zip"')
      .type('application/zip').send(zipDraftFiles(result.files));
    return reply.header('X-Robots-Tag', 'noindex, nofollow').type('text/html; charset=utf-8')
      .send(file === 'index.html' ? result.pack.html : result.pack.rfqDraftHtml);
  }));
  app.post(base + '/outcomes', adminHandler(async (req, _reply, admin) => upsertPublishedGeoOutcome(sql, body(req), actorOf(admin))));
  app.post(base + '/outcomes/gsc-clicks', adminHandler(async (req, _reply, admin) =>
    recordGscPageClickObservation(sql,body(req),actorOf(admin))));
  app.post(base + '/outcomes/:id/inquiry-confirmation', adminHandler(async (req, reply, admin) => {
    const key = z.string().trim().min(1).max(200).optional().parse(req.headers['idempotency-key']);
    try {
      return orNotFound(req,reply,await recordQualifiedInquiryConfirmation(sql,param(req,'id'),body(req),actorOf(admin),key));
    } catch (error) {
      if (!(error instanceof z.ZodError) || !error.issues.some(issue => issue.path[0] === 'channelEventType')) throw error;
      return sendProblem(req,reply,{status:400, code:'NOT_QUALIFIED_INQUIRY', detail:'仅接收销售核准的 CRM 有效询盘'});
    }
  }));
  app.post(base + '/outcomes/:id/citation', adminHandler(async (req, reply, admin) => {
    const idempotencyKey = z.string().trim().min(1).max(200).optional().parse(req.headers['idempotency-key']);
    return orNotFound(req, reply, await recordAiCitationCheck(sql, param(req, 'id'), body(req), actorOf(admin), { idempotencyKey }));
  }));
  app.delete(base + '/outcomes/:id', adminHandler(async (req, reply, admin) =>
    orNotFound(req, reply, await deletePublishedGeoOutcome(sql, param(req, 'id'), actorOf(admin)))));
  app.post(base + '/persona-preflight', adminHandler(async (req, _reply, admin) => recordStudioPersonaPreflight(body(req), actorOf(admin))));
  app.post(base + '/personas', adminHandler(async (req, _reply, admin) => saveStudioGeoPersonas(body(req), actorOf(admin))));
  app.post(base + '/seed-baseline', adminHandler(async (_req, _reply, admin) => seedChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/withdraw-baseline', adminHandler(async (_req, _reply, admin) => withdrawChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/promote-signal', adminHandler(async (req, _reply, admin) => promoteSearchSignalToQuestion(body(req), actorOf(admin))));
  app.post(base + '/create-upgrade-card', adminHandler(async (req, _reply, admin) => createSignalRecommendationCard(body(req), actorOf(admin))));
}
