import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { actorOf } from '@aihot/backend/admin/auth';
import { composeStudioBrief, inspectBriefSelection, studioBriefStatus } from '@aihot/backend/studio/studio-brief';
import { adminHandler } from './admin-auth.ts';
import { body, orNotFound, param } from './admin.ts';

const id = z.string().trim().min(1);
const inspectionQuery = z.object({
  article_ids: z.union([id.transform(value => [value]), z.array(id).min(1).max(12)])
    .refine(ids => new Set(ids).size === ids.length, '选材编号不能重复。'),
});

export function registerAdminStudioBrief(app: FastifyInstance) {
  app.get('/api/admin/studio/briefs/inspection', adminHandler(async (request) => {
    return inspectBriefSelection(inspectionQuery.parse(request.query).article_ids);
  }));
  app.post('/api/admin/studio/briefs', adminHandler(async (request, reply, admin) =>
    reply.code(202).send(await composeStudioBrief(body(request), actorOf(admin)))));
  app.get('/api/admin/studio/briefs/:id', adminHandler(async (request, reply) =>
    orNotFound(request, reply, await studioBriefStatus(param(request, 'id')))));
}
