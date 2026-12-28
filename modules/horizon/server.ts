import { defineServerModule } from '@aihot/backend/modules';
import { actorOf } from '@aihot/backend/admin/auth';
import { adminHandler } from '@aihot/api/routes/admin-auth';
import { sql, one } from '@aihot/backend/db';
import { apiPath } from './module.ts';
import { catalog } from './backend/runs.ts';
import { decide, importBatch } from './backend/radar.ts';
import { addCandidates, freezeQuestion, reviewPage, submitBallot } from './backend/reviews.ts';
import { desk, pulse } from './backend/desk.ts';

export default defineServerModule({
  name: 'horizon',
  admin: {
    workbench: pulse,
    counts: {
      horizon: async () =>
        one(await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM horizon_signals WHERE state='inbox'`).n,
    },
  },
  http(app) {
    app.get(
      apiPath,
      adminHandler(async (req) => desk(req.query)),
    );
    app.get(
      apiPath + '/runs',
      adminHandler(async () => catalog()),
    );
    app.get(
      apiPath + '/reviews',
      adminHandler(async (req, _reply, user) => reviewPage(req.query, actorOf(user))),
    );
    app.post(
      apiPath + '/reviews',
      adminHandler(async (req, _reply, user) => freezeQuestion(req.body, actorOf(user))),
    );
    app.post(
      apiPath + '/reviews/pair',
      adminHandler(async (req, _reply, user) => addCandidates(req.body, actorOf(user))),
    );
    app.post(
      apiPath + '/reviews/vote',
      adminHandler(async (req, _reply, user) => submitBallot(req.body, actorOf(user))),
    );
    app.post(
      apiPath + '/imports',
      adminHandler(async (req, _reply, user) => importBatch(req.body, actorOf(user))),
    );
    app.post(
      apiPath + '/decisions',
      adminHandler(async (req, _reply, user) => decide(req.body, actorOf(user))),
    );
  },
});
