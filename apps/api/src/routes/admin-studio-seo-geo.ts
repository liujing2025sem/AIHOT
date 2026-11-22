import type { FastifyInstance } from 'fastify';
import { seoGeoBoardOptions } from '@aihot/contracts/studio-seo-geo';
import { actorOf } from '@aihot/backend/admin/auth';
import { createSignalRecommendationCard, getSeoGeoCommandBoard, promoteSearchSignalToQuestion, recordStudioPersonaPreflight, saveStudioGeoPersonas, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline } from '@aihot/backend/studio/studio-seo-geo';
import { adminHandler } from './admin-auth.ts';
import { body } from './admin.ts';

export function registerAdminStudioSeoGeo(app: FastifyInstance) {
  const base = '/api/admin/studio/seo-geo';
  app.get(base, adminHandler(async req => getSeoGeoCommandBoard(seoGeoBoardOptions.parse(req.query))));
  app.post(base + '/persona-preflight', adminHandler(async (req, _reply, admin) => recordStudioPersonaPreflight(body(req), actorOf(admin))));
  app.post(base + '/personas', adminHandler(async (req, _reply, admin) => saveStudioGeoPersonas(body(req), actorOf(admin))));
  app.post(base + '/seed-baseline', adminHandler(async (_req, _reply, admin) => seedChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/withdraw-baseline', adminHandler(async (_req, _reply, admin) => withdrawChipshowSeoGeoBaseline(actorOf(admin))));
  app.post(base + '/promote-signal', adminHandler(async (req, _reply, admin) => promoteSearchSignalToQuestion(body(req), actorOf(admin))));
  app.post(base + '/create-upgrade-card', adminHandler(async (req, _reply, admin) => createSignalRecommendationCard(body(req), actorOf(admin))));
}
