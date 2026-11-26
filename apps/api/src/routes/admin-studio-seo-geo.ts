import type { FastifyInstance } from 'fastify';
import path from 'node:path';
import { z } from 'zod';
import { commercialKbQuery, seoGeoBoardOptions } from '@aihot/contracts/studio-seo-geo';
import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { verifyTenderNotice } from '@aihot/backend/sources/tender-probe';
import { actorOf } from '@aihot/backend/admin/auth';
import { changeProjectCard } from '@aihot/backend/studio/studio';
import { REPO_ROOT } from '@aihot/backend/config';
import {
  createSignalRecommendationCard, getSeoGeoCommandBoard, listPublishedGeoOutcomes, promoteSearchSignalToQuestion,
  recordStudioPersonaPreflight, removeStudioGeoOutcome, saveStudioAiCitationCheck, saveStudioGeoOutcome,
  saveStudioGeoPersonas, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline,
} from '@aihot/backend/studio/studio-seo-geo';
import { adminHandler } from './admin-auth.ts';
import { body, orNotFound, param } from './admin.ts';

export function registerAdminStudioSeoGeo(app: FastifyInstance, readKnowledge = createCommercialKbReader(path.join(REPO_ROOT, '.data', 'commercial-kb'))) {
  const base = '/api/admin/studio/seo-geo';
  app.get(base, adminHandler(async req => getSeoGeoCommandBoard(seoGeoBoardOptions.parse(req.query))));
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
  app.get(base + '/outcomes', adminHandler(async () => listPublishedGeoOutcomes()));
  app.post(base + '/outcomes', adminHandler(async (req, _reply, admin) => saveStudioGeoOutcome(body(req), actorOf(admin))));
  app.post(base + '/outcomes/:id/citation', adminHandler(async (req, reply, admin) => {
    const idempotencyKey = typeof req.headers['idempotency-key'] === 'string'
      ? req.headers['idempotency-key'].trim().slice(0, 200)
      : undefined;
    return orNotFound(req, reply, await saveStudioAiCitationCheck(param(req, 'id'), body(req), actorOf(admin), { idempotencyKey }));
  }));
  app.delete(base + '/outcomes/:id', adminHandler(async (req, reply, admin) =>
    orNotFound(req, reply, await removeStudioGeoOutcome(param(req, 'id'), actorOf(admin)))));
  app.post(base + '/persona-preflight', adminHandler(async (req, _reply, admin) => recordStudioPersonaPreflight(body(req), actorOf(admin))));
  app.post(base + '/personas', adminHandler(async (req, _reply, admin) => saveStudioGeoPersonas(body(req), actorOf(admin))));
  app.post(base + '/seed-baseline', adminHandler(async (_req, _reply, admin) => seedChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/withdraw-baseline', adminHandler(async (_req, _reply, admin) => withdrawChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/promote-signal', adminHandler(async (req, _reply, admin) => promoteSearchSignalToQuestion(body(req), actorOf(admin))));
  app.post(base + '/create-upgrade-card', adminHandler(async (req, _reply, admin) => createSignalRecommendationCard(body(req), actorOf(admin))));
}
