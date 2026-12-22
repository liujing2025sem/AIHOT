import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import Fastify from 'fastify';
import { passwordLogin, SESSION_COOKIE, sessionPrincipal } from '@aihot/backend/admin/auth';
import { registerAdminStudio } from '../apps/api/src/routes/admin-studio.ts';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { Conflict } from '@aihot/backend/audit';
import { selectStudioFigure } from '@aihot/backend/studio/studio-figure-lineage';
import { studioDraftWithReport } from '@aihot/backend/studio/studio-ledger';
import { reviewStudioDraft, saveStudioDraft, studioDraftFigures } from '@aihot/backend/studio/studio';
import { bindArtifactMedia, registerMediaLineageAsset } from '@aihot/backend/kb-ingest/media-lineage';
import './setup.ts';

const actor = 'test:figure-lineage';
const source = 'source-' + randomUUID();
const jpgDir = path.join(config.dataDir, 'studio-figures');
const sha = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex');
before(async () => {
  await sql`INSERT INTO sources (id,name,kind,enabled) VALUES (${source},'Fixture','web_list',false)`;
});
after(closeDb);

async function fixture() {
  const id = randomUUID(), article = randomUUID(), task = randomUUID(), artifactId = randomUUID();
  const url = 'https://example.test/' + article;
  const text = 'The sample uses two cabinets. The rear view identifies the power inlet and the service opening for the maintenance team.';
  const binding = { article_id: article, revision: 1, content_sha256: sha(JSON.stringify(['Cabinets', 'ok', text])), url, published_at: null };
  const document = { source: binding, title_en: 'Cabinet samples', title_zh: '样品', review_zh: '核对样品',
    body_en: text, evidence: [{ claim: text, quote: text }], questions_zh: [], keyword_hypothesis: 'cabinet',
    meta_description_en: text, figures: ['Front', 'Rear'].map(alt_en => ({ template: 'layer-stack', params: {}, alt_en, caption_en: alt_en })) };
  const packet = { schema: 'aihot-editorial-pilot/1', task_id: task, created_at: new Date().toISOString(),
    scope: 'LOCAL_AGENT_HANDOFF_NOT_AUTOMATED_AIHOT_PIPELINE', draft_article_ids: [article],
    articles: [{ binding, source_id: source, source_name: 'Fixture', title: 'Cabinets', body_status: 'ok', body_text: text }] };
  await sql`INSERT INTO articles (id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${article},${source},${article},${url},'Cabinets',now(),now(),'ok',${text})`;
  await sql`INSERT INTO studio_tasks (id,request,created_by) VALUES (${task},${sql.json(packet)},${actor})`;
  await sql`INSERT INTO studio_drafts (id,task_id,article_id,document,updated_by)
    VALUES (${id},${task},${article},${sql.json(document)},${actor})`;
  await sql`INSERT INTO interlock_work_items (id,lane,site,region) VALUES (${id},1,'US','US')`;
  await sql`INSERT INTO interlock_artifacts (id,work_item_id,content_hash) VALUES (${artifactId},${id},${sha(id)})`;
  return { id, artifactId, document };
}

async function candidate(artifactId: string, color: string, ocr: boolean) {
  const assetId = randomUUID();
  const original = await sharp({ create: { width: 12, height: 10, channels: 3, background: color } }).png().toBuffer();
  const [bytes, webp] = await Promise.all([sharp(original).jpeg().toBuffer(), sharp(original).webp().toBuffer()]);
  const sourceSha256 = sha(original), derivativeSha256 = sha(bytes);
  const asset = { asset_id: assetId, source_origin: 'HOME_SQLITE_VAULT', source_sha256: sourceSha256,
    derivative_sha256: derivativeSha256, webp_sha256: sha(webp), ocr_pixel_cjk_clean: ocr,
    exif_stripped: true, quarantine_state: 'HOLD', region_scope: 'US', vms_roadway_only: false, publishable: false } as const;
  await registerMediaLineageAsset(sql, asset, bytes);
  await bindArtifactMedia(sql, { artifact_id: artifactId, asset_id: assetId, article_is_vms: false,
    public_jpg_url: 'https://www.chipshowledusa.com/media/figures/test.jpg',
    public_webp_url: 'https://www.chipshowledusa.com/media/figures/test.webp', jsonld_sha256: sha(assetId) });
  const file = path.join(jpgDir, derivativeSha256 + '.jpg');
  return { ref: { artifactId, assetId, sourceSha256, derivativeSha256 }, file, bytes, asset };
}

test('a bad old figure cannot obstruct a text edit or move an adopted slot with extension metadata', async () => {
  const { id, artifactId, document } = await fixture();
  const asset = await candidate(artifactId, 'silver', true);
  const figures = [
    { template:'retired-unknown', alt_en:'Old caption' },
    { template:'signal-flow', params:{ source:'HDMI', grid:[8,4], ports:4, backup:true },
      alt_en:'Display connection', caption_en:'', editor_note:'retain-for-correlation' },
  ];
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{figures}',${sql.json(figures)}) WHERE id=${id}`;
  await selectStudioFigure(id, { version:1, figureIndex:1, ...asset.ref }, actor);
  const view = await studioDraftWithReport(id);
  assert.equal(view?.version, 2);
  const preview = await studioDraftFigures(id);
  assert.equal(preview?.figures.length, 1);
  assert.ok(preview?.issues.some(issue => issue.code === 'figure_missing'));
  await saveStudioDraft(id, { ...document, title_zh:'保留原图位', version:2 }, actor);
  const edited = await studioDraftWithReport(id);
  assert.deepEqual(edited?.document.figures, figures);
  assert.equal(edited?.deliverables.figures.items[0]?.figureIndex, 1);
  assert.equal(edited?.deliverables.figures.items[0]?.state, 'bound');
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{figures}','null') WHERE id=${id}`;
  assert.equal((await studioDraftWithReport(id))?.version, 3);
  assert.ok((await studioDraftFigures(id))?.issues.some(issue => issue.code === 'figure_missing'));
});

test('switching a single adopted figure keeps the other slot and reads a coherent draft version', async t => {
  const { id, artifactId } = await fixture();
  const a = await candidate(artifactId, 'red', true), b = await candidate(artifactId, 'blue', false);
  assert.deepEqual((await studioDraftWithReport(id))!.deliverables.figures, { configuredCount: 2, boundVersion: 1, items: [] });
  await selectStudioFigure(id, { version: 1, figureIndex: 0, ...a.ref }, actor);
  await selectStudioFigure(id, { version: 2, figureIndex: 1, ...b.ref }, actor);
  const [before, during, switched] = await Promise.all([
    studioDraftWithReport(id), studioDraftWithReport(id), selectStudioFigure(id, { version: 3, figureIndex: 0, ...b.ref }, actor),
  ]);
  assert.equal(switched!.version, 4);
  for (const view of [before!, during!, (await studioDraftWithReport(id))!]) {
    const [first, second] = view.deliverables.figures.items;
    assert.equal(view.version, view.deliverables.figures.boundVersion);
    const latest = view.version === 4;
    assert.deepEqual(first, { ...(latest ? b.ref : a.ref), figureIndex: 0, adoptedVersion: latest ? 4 : 2,
      state: 'bound', ocrPixelCjkClean: !latest, localPreviewPath: latest ? b.file : a.file });
    assert.deepEqual(second, { ...b.ref, figureIndex: 1, adoptedVersion: 3, state: 'bound', ocrPixelCjkClean: false, localPreviewPath: b.file });
    assert.equal(sha(await readFile(first.localPreviewPath!)), first.derivativeSha256);
  }
  const times: number[] = [];
  for (let batch = 0; batch < 21; batch++) {
    const elapsed = await Promise.all(Array.from({ length: 4 }, async () => {
      const start = performance.now();
      const view = await studioDraftWithReport(id);
      assert.equal(view!.deliverables.figures.items.length, 2);
      return performance.now() - start;
    }));
    if (batch > 0) times.push(...elapsed);
  }
  const sorted = times.toSorted((x, y) => x - y), p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
  t.diagnostic(JSON.stringify({ scope: 'studioDraftWithReport', warmup: 4, concurrency: 4, samples: sorted.length,
    p50_ms: sorted[Math.ceil(sorted.length / 2) - 1], p95_ms: p95, max_ms: sorted.at(-1) }));
  assert.ok(p95 < 200, 'full draft projection p95: ' + p95);
});

test('failed derivative leaves the adoption intact; recovered bytes can be selected and later drift is explicit', async () => {
  const { id, artifactId } = await fixture();
  const old = await candidate(artifactId, 'orange', true), next = await candidate(artifactId, 'green', false);
  await selectStudioFigure(id, { version: 1, figureIndex: 0, ...old.ref }, actor);
  const pick = { version: 2, figureIndex: 0, ...next.ref };
  await assert.rejects(registerMediaLineageAsset(sql, next.asset, old.bytes), /does not match/);
  await unlink(next.file);
  await assert.rejects(selectStudioFigure(id, pick, actor), /尚未收到/);
  await writeFile(next.file, old.bytes);
  await assert.rejects(selectStudioFigure(id, pick, actor), /哈希不一致/);
  const afterFailure = (await studioDraftWithReport(id))!;
  assert.equal(afterFailure.version, 2);
  assert.equal(afterFailure.deliverables.figures.items[0].assetId, old.ref.assetId);
  await registerMediaLineageAsset(sql, next.asset, next.bytes);
  await selectStudioFigure(id, pick, actor);
  const recovered = (await studioDraftWithReport(id))!.deliverables.figures.items[0];
  assert.equal(recovered.adoptedVersion, 3);
  assert.deepEqual(await readFile(recovered.localPreviewPath!), next.bytes);
  await sql.begin(async writer => {
    await writer`UPDATE media_lineage_assets SET derivative_sha256=${sha('replacement')}, ocr_pixel_cjk_clean=true WHERE asset_id=${next.ref.assetId}`;
    const visible = (await studioDraftWithReport(id))!;
    assert.deepEqual(visible.deliverables.figures.items, [recovered]);
  });
  assert.deepEqual((await studioDraftWithReport(id))!.deliverables.figures.items, [
    { ...next.ref, figureIndex: 0, adoptedVersion: 3, state: 'binding_changed', ocrPixelCjkClean: null, localPreviewPath: null },
  ]);
});

test('figure selection preserves an active revision and can proceed after it is released', async () => {
  const { id, artifactId } = await fixture();
  const before = await candidate(artifactId, 'purple', true), next = await candidate(artifactId, 'cyan', true);
  await selectStudioFigure(id, { version: 1, figureIndex: 0, ...before.ref }, actor);
  const pick = { version: 2, figureIndex: 0, ...next.ref };
  for (const status of ['queued', 'running', 'unknown'] as const) {
    const revision = { version: pick.version, status, goals: [], note: '', base_hash: sha(id) };
    await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{revision_request}',${sql.json(revision)})
      WHERE id=${id}`;
    await assert.rejects(selectStudioFigure(id, pick, actor), { code: 'conflict', message: /修订尚未结束/ });
    const view = (await studioDraftWithReport(id))!;
    assert.equal(view.version, pick.version);
    assert.deepEqual(view.revision_request, revision);
    assert.deepEqual(view.deliverables.figures.items.map(item => item.assetId), [before.ref.assetId]);
  }
  const released = await reviewStudioDraft(id, { version: pick.version, action: 'keep_revision_original' }, actor);
  assert.equal(released!.version, 3);
  assert.equal((await studioDraftWithReport(id))!.revision_request?.status, 'cancelled');
  const result = await selectStudioFigure(id, { ...pick, version: released!.version }, actor);
  assert.equal(result!.version, 4);
  assert.deepEqual((await studioDraftWithReport(id))!.deliverables.figures.items.map(item => item.assetId), [next.ref.assetId]);
});

test('an editor and figure selector racing on one draft version produce exactly one committed change', async t => {
  const { id, artifactId, document } = await fixture(), asset = await candidate(artifactId, 'pink', true);
  const pick = { version: 1, figureIndex: 0, ...asset.ref };
  const [figure, edit] = await Promise.allSettled([selectStudioFigure(id, pick, actor),
    saveStudioDraft(id, { ...document, version: 1, title_zh: '新标题' }, actor)]);
  assert.deepEqual([figure.status, edit.status].sort(), ['fulfilled', 'rejected']);
  const loser = figure.status === 'rejected' ? figure : edit;
  assert.ok(loser.status === 'rejected' && loser.reason instanceof Conflict);
  const view = (await studioDraftWithReport(id))!;
  assert.equal(view.version, 2);
  assert.equal(view.document.title_zh, edit.status === 'fulfilled' ? '新标题' : document.title_zh);
  assert.deepEqual(view.deliverables.figures.items.map(item => item.assetId), figure.status === 'fulfilled' ? [asset.ref.assetId] : []);
  const app = Fastify();
  registerAdminStudio(app);
  const previous = config.adminPassword;
  t.after(async () => { config.adminPassword = previous; await app.close(); });
  config.adminPassword = randomUUID();
  const { token } = await passwordLogin(config.adminPassword, '/admin', actor);
  const cookie = SESSION_COOKIE + '=' + token;
  const headers = { cookie, 'x-csrf-token': (await sessionPrincipal(cookie))!.csrf };
  const url = '/api/admin/studio/drafts/' + id;
  const stale = await app.inject({ method: 'POST', url: url + '/figure-selection', headers, payload: pick });
  assert.equal(stale.statusCode, 409, stale.body);
  const result = await app.inject({ method: 'POST', url: url + '/figure-selection', headers, payload: { ...pick, version: 2, figureIndex: 1 } });
  assert.equal(result.statusCode, 200, result.body);
  const detail = await app.inject({ url, headers });
  assert.equal(detail.statusCode, 200, detail.body);
  assert.deepEqual(detail.json().deliverables.figures.items.at(-1), {
    ...asset.ref, figureIndex: 1, adoptedVersion: 3, state: 'bound', ocrPixelCjkClean: true, localPreviewPath: asset.file,
  });
});
