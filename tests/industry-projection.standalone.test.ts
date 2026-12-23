// Exercise the real selection module in a fresh process per pack. No worker is allowed to
// rewrite site/selected-pack.ts while other tests are rendering the installed site.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { listPackIds, readPackRaw, renderSelectedPackModule, REPO_ROOT } from '../scripts/aihot-pack.ts';

const inspection = String.raw`import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const selected = pathToFileURL(resolve('site/selected-pack.ts')).href;
const source = readFileSync(0, 'utf8');
registerHooks({
  load(url, context, next) {
    return url === selected ? { shortCircuit: true, format: 'module-typescript', source } : next(url, context);
  },
});

const { ACTIVE_PACK: pack } = await import('@aihot/site/pack');
const { sourceConfig, topicDirectory, researchPages, researchSites, questionExamples } = await import('@aihot/backend/industry');
const { CATEGORIES, ENTITIES, geo } = await import('@aihot/industry/taxonomy');
const { demandCsvTemplate, parseDemandCsv } = await import('@aihot/backend/studio/studio-demand-csv');
assert.equal(parseDemandCsv(demandCsvTemplate).ok, true);
const { promptText } = await import('@aihot/backend/editorial/prompts');
const { questionSchema, customerRoles, questionDimensions } = await import('@aihot/backend/admin/studio-questions');
const { writingHandoffFiles } = await import('@aihot/backend/studio/studio-handoff');
const questions = questionExamples().questions;
assert.equal(pack.packId, process.argv[1]);
assert.deepEqual(CATEGORIES.map(c => c.key), pack.slot3Sources.categories.map(c => c.key));
assert.deepEqual(sourceConfig.sources.map(s => s.id).sort(), [...pack.slot3Sources.editorialSourceIds].sort());
assert.ok(questions.length);
for (const question of questions) questionSchema.parse(question);

const names = ['prefilter', 'content-understanding', 'selection-score', 'rules-editorial-writing',
  'studio-pitch-keywords', 'studio-pitch-outline', 'studio-pitch-subquestions', 'studio-pitch-fragment',
  'studio-pitch-edit-plan', 'studio-pitch-update-plan'];
const prompts = Object.fromEntries(names.map(name => [name, promptText(name)]));
assert.ok(prompts['studio-pitch-keywords'].includes(pack.slot4Editorial.draftPromptContextEn));
assert.ok(prompts['studio-pitch-outline'].includes(pack.brandName));
assert.ok(prompts['studio-pitch-subquestions'].includes(pack.slot2Strategy.l0BrandSoul.proofBoundary));
assert.ok(Object.values(prompts).every(text => !text.includes('{{')));
const files = writingHandoffFiles({ task_id: 'probe', draft_article_ids: [], articles: [] });

const { geoSite } = await import('@aihot/contracts/geo-v4');
const { reportSite, visionTemplate, workspaceSite, workspaceSummary } = await import('@aihot/contracts/geo-v5');
const { packBacklink, PACK_SITE_CODES } = await import('@aihot/contracts/chipshow-sites');
const { CHIPSHOW_CRM_WIN_BASELINE, buildCadConversionCalloutEn, evaluateCommercialConversionReadiness, detectStockSeries } =
  await import('@aihot/contracts/commercial-conversion');
const { upsertPublishedGeoOutcomeCommand } = await import('@aihot/contracts/studio-geo-revenue');
const { registerAdminStudioSeoGeo } = await import('./apps/api/src/routes/admin-studio-seo-geo.ts');
const { engineeringGraphic } = await import('@aihot/backend/studio/studio-engineering-vision');
const { chipshowSemrushBaselineTopics } = await import('@aihot/backend/studio/studio-seo-geo');
const { default: fastify } = await import('fastify');
const api = fastify();
registerAdminStudioSeoGeo(api);
const post = path => api.hasRoute({ method: 'POST', url: '/api/admin/studio/seo-geo/' + path });
for (const path of ['outdoor-cslim-pack','outdoor-cslim-tco-diff','cmax-4k-pack','cmax-4k-inquiry','three-site-preflight','local-draft-pack','seed-baseline']) {
  assert.equal(post(path), pack.packId === 'chipshow', path);
}
assert.equal(post('outcomes'), pack.slot1Identity.ownedSites.length > 0);
await api.close();
assert.deepEqual(PACK_SITE_CODES, pack.slot1Identity.ownedSites.map(s => s.geoKey));
assert.deepEqual(geoSite.options, PACK_SITE_CODES);
assert.deepEqual(CHIPSHOW_CRM_WIN_BASELINE, pack.slot2Strategy.crmBaseline);
assert.equal(workspaceSite, pack.slot1Identity.ownedSites.find(site => site.ownedDomain === pack.slot1Identity.workspaceIdentity.domain)?.geoKey);
for (const lane of pack.slot2Strategy.strategicLanes) {
  const prompt = geo.questions[lane.key];
  assert.ok(customerRoles.includes(prompt.role));
  assert.ok(questionDimensions.includes(prompt.dimension));
}
if (pack.packId === 'chipshow') {
  assert.equal(reportSite, 'global');
  assert.equal(geo.productChecks.length, 20);
  assert.equal(visionTemplate.options.length, 4);
  assert.equal(chipshowSemrushBaselineTopics().length, 6);
  assert.equal(packBacklink, 'https://www.chipshow.com/');
}

if (pack.packId !== 'chipshow') {
  assert.equal(packBacklink, null);
  assert.equal(reportSite, undefined);
  assert.equal(workspaceSummary.shape.market.safeParse('United States (US)').success, false);
  assert.equal(visionTemplate.safeParse('cabinet_fit').success, false);
  assert.throws(() => engineeringGraphic('cabinet_fit', ['6 x 3 m','500 x 500 mm']));
  assert.throws(() => chipshowSemrushBaselineTopics(), /未配置/);
  assert.throws(() => buildCadConversionCalloutEn(), /未配置/);
  assert.deepEqual(detectStockSeries('C-Slim and C-Max for US warehouse'), []);
  const check = evaluateCommercialConversionReadiness({ titleEn: 'Question', bodyEn: 'Which evidence supports this claim?' });
  assert.deepEqual(check.checks.map(c => c.id), ['evidence_and_zero_hype']);
  const row = { draftId: 'fixture', draftVersion: 1, site: 'global', publishedAt: '2026-12-23',
    publishedUrl: pack.slot1Identity.defaultPlaceholderGuideUrl };
  assert.equal(upsertPublishedGeoOutcomeCommand.safeParse(row).success, false);
  const sandbox = upsertPublishedGeoOutcomeCommand.safeParse({ ...row, origin: 'isolated_fixture' });
  assert.equal(sandbox.success, PACK_SITE_CODES.length > 0);
  if (sandbox.success) {
    assert.equal(sandbox.data.cadHookEnabled, false);
    assert.equal(upsertPublishedGeoOutcomeCommand.safeParse({ ...sandbox.data, linkedSeries: ['C-Slim'] }).success, false);
  }
  assert.equal(sourceConfig.sources.length, 0);
  assert.deepEqual(topicDirectory.topics.map(t => t.slug), CATEGORIES.map(c => c.key));
  assert.ok(questions.every(q => !q.active));
  const projected = JSON.stringify({ demandCsvTemplate, topicDirectory, researchPages, researchSites, questions, CATEGORIES,
    ENTITIES, customerRoles, questionDimensions, prompts, files, geo });
  assert.equal(projected.match(/\bLED\b|[Cc]hipshow|[Nn]ova[Ss]tar|[Nn]ation[Ss]tar|C-MAX-A|consumer-display|显示屏|灯珠|齐普|DOOH|MicroLED|箱体|整屏|商显|billboard|NovaLCT/g), null);
}
`;

for (const id of listPackIds()) {
  test('active industry governs source, topic, buyer and prompt projections: ' + id, () => {
    const { pack, sha256 } = readPackRaw(id);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', inspection, id], {
      cwd: REPO_ROOT,
      input: renderSelectedPackModule(pack, sha256),
      encoding: 'utf8',
    });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, result.stderr);
  });
}
