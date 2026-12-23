import { ACTIVE_PACK, LEGACY_INSTALLATION_PACK_ID } from '@aihot/site/pack';
import { geo } from '@aihot/industry/taxonomy';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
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
import { config, REPO_ROOT } from '@aihot/backend/config';
import {
  createSignalRecommendationCard, getSeoGeoCommandBoard, promoteSearchSignalToQuestion,
  recordStudioPersonaPreflight,
  saveStudioGeoPersonas, seedChipshowSeoGeoBaseline, withdrawChipshowSeoGeoBaseline,
} from '@aihot/backend/studio/studio-seo-geo';
import { sendProblem } from '../http/respond.ts';
import { adminHandler } from './admin-auth.ts';
import { body, orNotFound, param } from './admin.ts';
import { GEO_API_ROOT,baselineWrite,checkWrite,configWrite,generateWrite,geoId,geoSite,liveAudit,offlineAudit,runWrite,type Site } from '@aihot/contracts/geo-v4';
import { createAudit,contentCheck,contentGenerate,overview,readConfig,readRun } from '@aihot/backend/studio/geo-v4-service';
import {
  brandKnowledgeSyncWrite, reportImport, draftReference, monitorWrite, rightsGrant, rightsRevoke, visionSelection, visionDownload, channelRegistryWrite, channelWithdrawWrite, geoCopilotQuery, geoExportQuery, gscPreflightWrite, remediationDecisionWrite, rewritePreviewWrite,
} from '@aihot/contracts/geo-v5';
import {
  listDistributionChannels, previewGeoRewrite, readAuditRemediation, readCitationRadar, registerDistributionChannels,
  runGscPreflightCheck, saveRemediationDecision, withdrawDistributionChannel,
} from '@aihot/backend/studio/geo-v5-service';
import { readGeoCopilot, readGeoExport, reportTemplate } from '@aihot/backend/studio/geo-v5-export';
import { changeMonitoring,deleteRun,GeoProblem,readDraftContext,saveRun,setBaseline,updateConfig } from '@aihot/backend/studio/geo-v4-store';
import { writeRights } from '@aihot/backend/studio/studio-figure-auth';
import { visionContext, prepareVision } from '@aihot/backend/studio/studio-engineering-vision';
import { importReport } from '@aihot/backend/studio/geo-report-import';
import { readPMFacts, syncBrandKnowledge } from '@aihot/backend/studio/geo-v5-kb-sync';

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

const commercialRoot = path.join(REPO_ROOT, '.data', 'commercial-kb');
export function registerAdminStudioSeoGeo(app: FastifyInstance, readKnowledge = createCommercialKbReader(
  ACTIVE_PACK.packId === LEGACY_INSTALLATION_PACK_ID ? commercialRoot : path.join(commercialRoot, ACTIVE_PACK.packId),
)) {
  const base = '/api/admin/studio/seo-geo';
  const { campaigns } = ACTIVE_PACK.slot5Delivery;
  registerGeoV4(app);
  app.get(base, adminHandler(async req => {
    const board = await getSeoGeoCommandBoard(seoGeoBoardOptions.parse(req.query));
    if (!geo.graphics.length || !('view' in board) || board.view !== 'preflight' || !board.selectedDraftPersonaInput) return board;
    const { draftId, version } = board.selectedDraftPersonaInput;
    return { ...board, draftSources: await draftPreflightSources({ draftId, draftVersion: version }) };
  }));
  if (!ACTIVE_PACK.slot1Identity.ownedSites.length) return;
  app.post(base + '/citation-batches', adminHandler(async (req,_reply,admin) => ingestCitationBatch(sql,body(req),actorOf(admin))));
  if (Object.hasOwn(campaigns, 'outdoorCslim')) {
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
  }
  if (Object.hasOwn(campaigns, 'cmax4k')) {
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
  }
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
  if (geo.graphics.length) {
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
  }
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
  if (geo.baseline) {
    app.post(base + '/seed-baseline', adminHandler(async (_req, _reply, admin) => seedChipshowSeoGeoBaseline(actorOf(admin))));
    app.post(base + '/withdraw-baseline', adminHandler(async (_req, _reply, admin) => withdrawChipshowSeoGeoBaseline(actorOf(admin))));
  }
  app.post(base + '/promote-signal', adminHandler(async (req, _reply, admin) => promoteSearchSignalToQuestion(body(req), actorOf(admin))));
  app.post(base + '/create-upgrade-card', adminHandler(async (req, _reply, admin) => createSignalRecommendationCard(body(req), actorOf(admin))));
}

const pagination = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  cursor: geoId.optional(),
});
function page<T extends { id: string }>(rows: T[], query: unknown) {
  const { limit, cursor } = pagination.parse(query),
    position = cursor ? rows.findIndex((r) => r.id === cursor) : -1;
  if (cursor && position < 0) throw new GeoProblem(422, '分页位置已失效，请从首条重新读取');
  const items = rows.slice(position + 1, position + 1 + limit);
  return { items, nextCursor: position + 1 + limit < rows.length ? items.at(-1)!.id : null };
}
type Action = (req: FastifyRequest, reply: FastifyReply, site: Site, actor: string, now: string) => Promise<unknown>;
function geoHandler(fn: Action) {
  return adminHandler(async (req, reply, admin) => {
    try {
      return await fn(req, reply, geoSite.parse(param(req, 'site')), actorOf(admin), new Date().toISOString());
    } catch (e) {
      if (e instanceof z.ZodError)
        return sendProblem(req, reply, {
          status: 422,
          code: 'invalid_geo_input',
          detail: '提交内容不符合要求，请核对字段与所选站点',
        });
      if (e instanceof GeoProblem)
        return sendProblem(req, reply, { status: e.statusCode, code: 'geo_request', detail: e.message });
      req.log.error({ err: e }, 'geo v4 request failed');
      return sendProblem(req, reply, { status: 500, code: 'geo_read_error', detail: '无法读取证据，请重试' });
    }
  });
}
export function registerGeoV4(app: FastifyInstance) {
  const base = GEO_API_ROOT + ':site';
  app.get(base + '/reports/template', geoHandler(async (req, reply, site) => {
    const { format } = z.strictObject({ format: z.enum(['json','csv','xlsx']) }).parse(req.query);
    const file = await reportTemplate(sql, site, format);
    const tplPrefix = `${ACTIVE_PACK.brandName.replace(/[^A-Za-z0-9_-]/g, '-')}-${ACTIVE_PACK.slot1Identity.workspaceIdentity.workspaceId}`;
    return reply.header('Content-Disposition', `attachment; filename="${tplPrefix}.${format}"`)
      .type({ csv: 'text/csv; charset=utf-8', json: 'application/json', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }[format])
      .send(file);
  }));
  for (const action of ['preview', 'commit']) {
    app.post(base + '/reports/' + action, { bodyLimit: 3145728 }, geoHandler(async (req, _, site, actor, now) =>
      importReport(sql, site, reportImport.parse(req.body), actor, now, action === 'commit')));
  }
  app.put(base + '/monitoring', geoHandler(async (req, _, site, actor, now) =>
    changeMonitoring(sql, site, monitorWrite.parse(req.body), actor, now)));
  app.get(base + '/copilot', geoHandler(async (req, _, site) =>
    readGeoCopilot(sql, site, geoCopilotQuery.parse(req.query))));
  app.get(base + '/export', geoHandler(async (req, reply, site) => {
    const result = await readGeoExport(sql, site, geoExportQuery.parse(req.query));
    return reply.header('Content-Disposition', `attachment; filename="${result.filename}"`)
      .type(result.contentType).send(result.body);
  }));
  app.get(base + '/runs/:id/citation-radar', geoHandler(async (req, _, site) =>
    readCitationRadar(sql, site, geoId.parse(param(req, 'id')))));
  app.get(base + '/audits/:id/remediation', geoHandler(async (req, _, site) =>
    readAuditRemediation(sql, site, geoId.parse(param(req, 'id')))));
  app.post(base + '/audits/:id/remediation', geoHandler(async (req, _, site, actor) =>
    saveRemediationDecision(sql, site, geoId.parse(param(req, 'id')), remediationDecisionWrite.parse(req.body), actor)));
  app.post(base + '/preflight/gsc', { bodyLimit: 2097152 }, geoHandler(async (req, _, site) =>
    runGscPreflightCheck(site, gscPreflightWrite.parse(req.body))));
  app.get(base + '/vision', geoHandler(async (req, _, site) => {
    const ref = draftReference.parse(req.query);
    return sql.begin('isolation level repeatable read read only', tx => visionContext(tx, site, ref));
  }));
  app.post(base + '/vision/rights', geoHandler(async (req, _, site, actor, now) =>
    writeRights(sql, site, rightsGrant.parse(req.body), actor, now)));
  app.post(base + '/vision/revoke', geoHandler(async (req, _, site, actor, now) =>
    writeRights(sql, site, rightsRevoke.parse(req.body), actor, now)));
  app.post(base + '/vision/preview', geoHandler(async (req, _, site) =>
    prepareVision(sql, site, visionSelection.parse(req.body))));
  app.post(base + '/vision/download', geoHandler(async (req, reply, site) => {
    const { selection, signature } = visionDownload.parse(req.body);
    const pack = await prepareVision(sql, site, selection, signature);
    if (!Buffer.isBuffer(pack)) throw Error('Expected a verified engineering package');
    return reply.header('Content-Disposition', `attachment; filename="${ACTIVE_PACK.slot1Identity.brandFolderMap.owned}-engineering.zip"`)
      .type('application/zip').send(pack);
  }));
  app.get(base + '/workshop/draft', geoHandler(async (req, _, site) => {
    const ref = draftReference.parse(req.query);
    const row = await sql.begin('read only', tx => readDraftContext(tx, site, ref.draftId, ref.draftVersion));
    if (!row.title || !row.body) throw new GeoProblem(422, '请先补齐英文标题和正文');
    return { ...ref, title: row.title, body: row.body, status: row.status, canonical: row.canonical };
  }));
  app.post(base + '/workshop/rewrite-preview', geoHandler(async (req, _, site) =>
    previewGeoRewrite(sql, site, rewritePreviewWrite.parse(req.body))));
  app.get(base + '/channels', geoHandler(async (_req, _, site) => listDistributionChannels(sql, site)));
  app.post(base + '/channels', geoHandler(async (req, _, site, actor) =>
    registerDistributionChannels(sql, site, channelRegistryWrite.parse(req.body), actor)));
  app.post(base + '/channels/:entryId/withdraw', geoHandler(async (req, _, site, actor) =>
    withdrawDistributionChannel(sql, site, geoId.parse(param(req, 'entryId')), channelWithdrawWrite.parse(req.body), actor)));
  app.get(
    base + '/overview',
    geoHandler(async (req, _reply, site, _actor, now) => {
      const { runId } = z.strictObject({ runId: geoId.optional() }).parse(req.query);
      return overview(sql, site, now, runId);
    }),
  );
  app.get(
    base + '/runs',
    geoHandler(async (req, _reply, site, _actor, now) => page((await overview(sql, site, now)).runs, req.query)),
  );
  app.post(
    base + '/runs',
    { bodyLimit: 2097152 },
    geoHandler(async (req, reply, site, actor, now) => {
      const result = await saveRun(sql, site, runWrite.parse(req.body), actor, now);
      return reply.code(result.replayed ? 200 : 201).send(result);
    }),
  );
  app.get(
    base + '/runs/:id',
    geoHandler(async (req, _reply, site, _actor, now) => {
      const { compare } = z.strictObject({ compare: geoId.default('prev') }).parse(req.query);
      return readRun(sql, site, geoId.parse(param(req, 'id')), now, compare);
    }),
  );
  app.delete(
    base + '/runs/:id',
    geoHandler(async (req, _reply, site, actor) => deleteRun(sql, site, geoId.parse(param(req, 'id')), actor)),
  );
  app.put(
    base + '/baseline',
    geoHandler(async (req, _reply, site, actor) => {
      const v = baselineWrite.parse(req.body);
      return setBaseline(sql, site, v.runId, v.expectedRevision, actor);
    }),
  );
  app.get(
    base + '/audits',
    geoHandler(async (req, _reply, site, _actor, now) => page((await overview(sql, site, now)).audits, req.query)),
  );
  app.post(
    base + '/audits',
    { bodyLimit: 2097152 },
    geoHandler(async (req, reply, site, actor, now) => {
      const result = await createAudit(sql, site, offlineAudit.parse(req.body), actor, now);
      return reply.code(result.replayed ? 200 : 201).send(result);
    }),
  );
  app.post(
    base + '/audits/live',
    geoHandler(async (req, reply, site, actor, now) => {
      if (!config.collectEnabled) throw new GeoProblem(403, '在线体检当前关闭，可粘贴本地源代码');
      const result = await createAudit(sql, site, liveAudit.parse(req.body), actor, now);
      return reply.code(result.replayed ? 200 : 201).send(result);
    }),
  );
  app.get(
    base + '/config',
    geoHandler(async (_req, _reply, site) => readConfig(sql, site)),
  );
  app.put(
    base + '/config',
    geoHandler(async (req, _reply, site, actor, now) => {
      const v = configWrite.parse(req.body);
      return updateConfig(sql, site, v, actor, now);
    }),
  );
  app.get(base + '/brand-knowledge/facts', geoHandler(async (_req, _reply, site) => readPMFacts(sql, site)));
  app.post(
    base + '/brand-knowledge/sync',
    geoHandler(async (req, _reply, site, actor, now) =>
      syncBrandKnowledge(sql, site, brandKnowledgeSyncWrite.parse(req.body), actor, now)),
  );
  app.post(
    base + '/content/check',
    geoHandler(async (req, _reply, site) => contentCheck(sql, site, checkWrite.parse(req.body))),
  );
  app.post(
    base + '/content/generate',
    geoHandler(async (req, _reply, site) => contentGenerate(sql, site, generateWrite.parse(req.body))),
  );
}
