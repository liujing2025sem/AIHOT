import assert from 'node:assert/strict';
import { mkdtemp, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import nodePath from 'node:path';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import {
  CHIPSHOW_CRM_WIN_BASELINE, CHIPSHOW_DEFAULT_GEO_PERSONAS, CHIPSHOW_STRATEGIC_LANES,
  qualifiedInquiryCommand, commercialKbQuery, evaluateSeoGeoReadiness, latestPlatformCitationStatus,
  recordAiCitationCheckCommand, recordPersonaPreflightCommand, saveGeoPersonasCommand,
  summarizeGeoOutcomes, summarizeGlobalStudioReceipts, upsertPublishedGeoOutcomeCommand,
  type GscRow, type ReconciledGeoOutcome, type SeoGeoBoardResponse,
} from '@aihot/contracts/studio-seo-geo';
import { createCommercialKbReader } from '@aihot/backend/studio/commercial-kb';
import { fakeApi, startWebServer, visit, writeCommercialKbFixture } from './web-server.ts';

async function launchBrowser() {
  try { return await chromium.launch(); }
  catch { return await chromium.launch({ channel: 'msedge' }); }
}

const base = '/api/admin/studio/seo-geo', path = '/admin/studio/seo-geo';
function fixture(): SeoGeoBoardResponse {
  const draft = {draftId:'cabinet',taskId:'task',version:2,status:'in_review' as const,updatedAt:'2026-11-01T10:00:00Z',
    titleEn:'Cabinet service guide',titleZh:'机柜检修指南',metaDescriptionEn:'Check the clearance specified on the installation drawing.',bodyEn:'Check the specified clearance. Inspect the receiving card.',
    keywordHypothesis:'cabinet',sourceUrl:'https://example.org/guide',sourcePublishedAt:null,evidence:[],figures:[]};
  const ledger = summarizeGlobalStudioReceipts([{receiptId:1,attempt:1,subject:'studio-task:blocked',purpose:'studio_generate',service:'fixture',
    model:null,status:'failed',cost:null,currency:null,costBasis:null}],{draftIds:new Set(),tasks:new Map([['blocked',{state:'blocked',draftCount:0}]]),recommendations:new Map()});
  return {
    geoPersonas:[...CHIPSHOW_DEFAULT_GEO_PERSONAS], geoPersonasCustomized:false, draftOptions:[{draftId:draft.draftId,titleEn:draft.titleEn,titleZh:draft.titleZh,version:draft.version,status:draft.status},
      {draftId:'outdoor',titleEn:'Outdoor draft',titleZh:'户外稿',version:1,status:'draft'}], selectedDraftPersonaInput:draft, personaJudgments:[],
    baselineSeedPresent:false,
    demand:{recordCount:0,groupCount:0,roleCount:0,batchCount:0}, questions:{totalQuestions:0,activeQuestions:0,boundExistingUrlCount:0,geoGapCount:0,
      byLane:{defend_lead:0,direct_tutorial:0,blue_ocean:0,component_selection:0}},
    recommendations:{pendingCount:0,weeklyLimit:null,lookbackDays:null,adoptedCount:0,rejectedCount:0,adoptionRate:null,updateOpportunityCount:0,updatesCompletedCount:0,manualTotalCount:0},
    drafts:{totalCount:1,draftCount:0,inReviewCount:1,approvedCount:0,wordpressShadowDeliveredCount:0},
    social:{totalCount:0,linkedinCount:0,facebookCount:0,approvedCount:0,enCount:0,zhCount:0},
    connectors: [{id:'gsc_api',label:'Google Search Console API'}, {id:'ga4_api',label:'GA4'},{id:'bing_api',label:'Bing Webmaster API'}].map(c => ({
      ...c,state:c.id === 'gsc_api' ? 'pending_auth' : 'not_connected',badgeText:c.id === 'gsc_api' ? '待鉴权（当前使用 CSV 快照导入）' : '未接入（待配置鉴权与结果回流）',importedBatches:0,importedRows:0,
    })) as SeoGeoBoardResponse['connectors'],
    gscPanel:{totalRows:0,latestPeriod:null,strikingDistanceCount:0,lowCtrHighImpressionCount:0,rows:[],batches:[]},
    semrushPanel:{totalRows:0,latestPeriod:null,competitorGapCount:0,rows:[],batches:[],lanes:CHIPSHOW_STRATEGIC_LANES.map(l =>
      ({...l,ownSignalCount:0,competitorGapCount:0,totalQuestionCount:0,blankGapQuestionCount:0}))},
    draftAudits:[{...draft,...evaluateSeoGeoReadiness(draft)}],receiptLedger:ledger,
  };
}
test('commercial knowledge opens on demand across editorial pages and copies only the edited manual card', async t => {
  const root = await mkdtemp(nodePath.join(tmpdir(), 'commercial-ui-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const read = createCommercialKbReader(root), requests: string[] = [], writes: string[] = [];
  const board = fixture();
  const api = fakeApi(async (url, _res, req) => {
    if (url.pathname.startsWith('/api/admin/') && req.method !== 'GET' && req.method !== 'HEAD') writes.push(url.pathname);
    if (url.pathname === '/api/admin/me') return {name:'Operator',csrf:'fixture',dev:false};
    if (url.pathname === base) return { ...board, view: url.searchParams.get('view') };
    if (url.pathname === base + '/commercial-kb') {
      requests.push(req.method!);
      return read(commercialKbQuery.parse(Object.fromEntries(url.searchParams)));
    }
    if (url.pathname.endsWith('/questions')) return { rows: [], options: { roles: [], dimensions: [], sources: [] } };
    if (url.pathname.endsWith('/recommendations')) return { rows: [], metrics: { adoptionRate:null, reasons:[] } };
    if (url.pathname.startsWith('/api/admin/studio/')) return { rows: [] };
  });
  const web = await startWebServer(api);
  t.after(web.stop);
  const manifest = await writeCommercialKbFixture(root);
  for (const route of [path, path + '?view=preflight', '/admin/studio/planning', '/admin/studio/planning?tab=questions', '/admin/studio/pitch']) {
    const res = await fetch(web.origin + route);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /商业知识库/);
    assert.doesNotMatch(html, /unprojected-fixture|internal\/table|Measure the indoor|INQ-1|abc123/);
  }
  for (const route of ['/about']) {
    const res = await fetch(web.origin + route);
    assert.equal(res.status, 200);
    assert.doesNotMatch(await res.text(), /商业知识库|INQ-1|internal\/table|Measure the indoor/);
  }
  assert.deepEqual(requests, []);
  const browser = await launchBrowser();
  t.after(() => browser.close());
  const context = await browser.newContext({viewport:{width:390,height:844}, permissions:['clipboard-read','clipboard-write']});
  const page = await context.newPage();
  await visit(page, web.origin + path);
  assert.deepEqual(requests, []);
  const panel = page.locator('details').filter({has:page.getByText('商业知识库',{exact:true})});
  await page.getByText('商业知识库',{exact:true}).click();
  await expect(panel.getByText(/竞对 2 条 · 本轮已核 1 · 其余候选 1/)).toBeVisible();
  const search = panel.getByRole('textbox',{name:'记录编号、配置编号或中英文名称'});
  await search.fill('CFG-12 bracket');
  await panel.getByRole('button',{name:'查询',exact:true}).click();
  await expect(panel.getByRole('article').first()).toContainText('R-200');
  await panel.getByLabel('检索范围').selectOption('competitor');
  await search.fill('rival 检修');
  await panel.getByRole('button',{name:'查询',exact:true}).click();
  await expect(panel.getByRole('article')).toHaveCount(2);
  await expect(panel.getByRole('article').last()).toContainText('历史存档');
  await search.fill('');
  await panel.getByLabel('检索范围').selectOption('source');
  await expect(panel.getByRole('article').last()).toContainText('本轮未核实');
  await panel.getByRole('button',{name:'首次询盘回复包'}).click();
  await panel.getByLabel('选择卡片').selectOption('INQ-2');
  await expect(panel.getByLabel('首次询盘回复正文')).toHaveValue('Which voltage is available?');
  await panel.getByLabel('选择卡片').selectOption('INQ-1');
  const reply = panel.getByLabel('首次询盘回复正文');
  await expect(reply).toHaveValue('Please share the mounting dimensions.');
  await panel.getByText(/查看原依据/).click();
  await expect(panel.getByRole('link',{name:'来源文档'})).toHaveAttribute('href','https://evidence.example.test/internal/table#row4');
  await expect(panel.getByRole('link',{name:'Bracket drawing'})).toHaveAttribute('href','https://files.example.test/drawing.pdf');
  await expect(panel.getByText(/确认安装尺寸后发送图纸/)).toBeVisible();
  await reply.fill('Please send the revised drawing.');
  await panel.getByRole('button',{name:'复制回复正文'}).click();
  await expect(panel.getByText('已复制当前正文')).toBeVisible();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Please send the revised drawing.');
  await panel.getByRole('button',{name:'旧页替换稿'}).click();
  await panel.getByLabel('选择卡片').selectOption('PAGE-1');
  await expect(panel.getByRole('link',{name:'https://owned.example.test/guide'})).toBeVisible();
  for (const line of ['Installation / paragraph 3','Every layout needs the same clearance.','原句遗漏安装条件'])
    await expect(panel.getByText(line,{exact:true})).toBeVisible();
  await panel.getByLabel('英文替换段落（人工采用）').fill('Use the clearance on your approved drawing.');
  await panel.getByRole('button',{name:'复制替换段落'}).click();
  await expect(panel.getByText('已复制当前正文')).toBeVisible();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Use the clearance on your approved drawing.');
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await visit(page, web.origin + path + '?view=preflight');
  await page.getByText('商业知识库',{exact:true}).click();
  await panel.getByRole('button',{name:'首次询盘回复包'}).click();
  await panel.getByLabel('选择卡片').selectOption('INQ-1');
  const binding = page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/commercial-kb/bind'));
  await panel.getByRole('button',{name:'关联到当前项目资料体检'}).click();
  assert.deepEqual((await binding).postDataJSON(),{taskId:'task',kind:'reply',id:'INQ-1'});
  await unlink(nodePath.join(root, manifest.cardFile));
  await panel.getByRole('button',{name:'查询',exact:true}).click();
  await expect(panel.getByText(/资料包不完整/)).toBeVisible();
  await expect(panel.getByRole('button',{name:'复制替换段落'})).toHaveCount(0);
  await unlink(nodePath.join(root, 'manifest.json'));
  await visit(page, web.origin + '/admin/studio/planning');
  await page.getByText('商业知识库',{exact:true}).click();
  await expect(page.getByText('本机尚未安装商业知识库资料包。')).toBeVisible();
  await expect(page.getByRole('button',{name:'整理今日建议'})).toBeVisible();
  assert.ok(requests.length > 0 && requests.every(method => method === 'GET'));
  assert.deepEqual(writes, [base+'/commercial-kb/bind']);
});

for (const viewport of [{width:1440,height:900},{width:390,height:844}]) test('operator actions and snapshot boundaries at '+viewport.width, async () => {
  const board = fixture(), writes: {method:string;path:string;input:unknown}[] = [];
  const outcomes: ReconciledGeoOutcome[] = [];
  const gsc: GscRow = {id:'gsc-1',query:'service clearance',page:'https://www.chipshow.com/service/',position:4.2,period:null,
    ownership:'own',lane:'component_selection',matchedQuestionId:null,matchedRecommendationId:null,impressions:1400,clicks:12,
    ctr:12/1400,lowCtrHighImpression:true,opportunityKind:'striking_distance'};
  const tutorial: GscRow = {...gsc,id:'gsc-2',query:'HDPlayer setup',page:'https://www.chipshow.com/hdplayer/',lane:'direct_tutorial',
    position:8,impressions:100,clicks:15,ctr:0.15,lowCtrHighImpression:false};
  const api = fakeApi(async (url, res, req) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      writes.push({method:req.method!,path:url.pathname,input:raw ? JSON.parse(raw) : null});
    }
    if (url.pathname === '/api/admin/me') return {name:'Operator',csrf:'fixture',dev:false};
    if (url.pathname === '/api/admin/studio/pitches' || url.pathname === '/api/admin/studio/questions') return {rows:[]};
    if (url.pathname === base) {
      const view = url.searchParams.get('view');
      assert.ok(['discover','preflight','outcomes','ops'].includes(view!));
      const selectedDraftPersonaInput = url.searchParams.get('draftId') === 'outdoor'
        ? {...board.draftOptions[1], bodyEn:'Check the front-service clearance for a 6m x 3m (18 sqm) C-Slim US warehouse LED cabinet layout CAD drawing.'}
        : board.selectedDraftPersonaInput;
      return {
        ...board, view, selectedDraftPersonaInput,
        outcomesSummary: summarizeGeoOutcomes(outcomes),
        outcomesPanel: {window:{windowStart:"2026-11-01",windowEnd:"2026-11-30"}, summary: summarizeGeoOutcomes(outcomes), outcomes, crmBaseline: CHIPSHOW_CRM_WIN_BASELINE },
        connectors:board.connectors.map(c => c.id === 'gsc_api' ? {...c, importedRows: board.gscPanel.totalRows} : c),
        gscBatches:board.gscPanel.batches, semrushBatches:board.semrushPanel.batches,
      };
    }
    if (url.pathname === base + '/outcomes' && req.method === 'POST') {
      const input = upsertPublishedGeoOutcomeCommand.parse(writes.at(-1)?.input);
      const latestApproved = 2;
      const entry: ReconciledGeoOutcome = {
        origin:input.origin, googleOrganicClicks:null, clickObservation:null, versionAttribution:'single_version',
        confirmationIds:[], inquiryCoverage:'unmeasured', publicationState:'unverified_registration',
        id: input.id ?? 'out-' + (outcomes.length + 1),
        draftId: input.draftId,
        draftVersion: input.draftVersion,
        publishedUrl: input.publishedUrl,
        site: input.site,
        publishedAt: input.publishedAt,
        whatsappShortcode: input.whatsappShortcode ?? null,
        cadHookEnabled: input.cadHookEnabled,
        targetGeoTopicId: input.targetGeoTopicId ?? null,
        linkedSeries: input.linkedSeries,
        citations: [],
        qualifiedInquiriesCount: input.qualifiedInquiriesCount ?? null,
        latestApprovedDraftVersion: latestApproved,
        needsRepublishSync: latestApproved > input.draftVersion,
        draftTitleEn: board.draftOptions.find(d => d.draftId === input.draftId)?.titleEn ?? null,
        draftTitleZh: board.draftOptions.find(d => d.draftId === input.draftId)?.titleZh ?? null,
        platformStatus: latestPlatformCitationStatus([]),
      };
      outcomes.unshift(entry);
      return entry;
    }
    if (url.pathname.startsWith(base + '/outcomes/') && url.pathname.endsWith('/citation') && req.method === 'POST') {
      const outcomeId = decodeURIComponent(url.pathname.split('/')[6]!);
      const input = recordAiCitationCheckCommand.parse(writes.at(-1)?.input);
      const target = outcomes.find(o => o.id === outcomeId);
      assert.ok(target);
      target.citations.unshift({
        id: 'cit-' + (target.citations.length + 1),
        sampleCount:input.sampleCount, platform: input.platform,
        query: input.query,
        status: input.status,
        citedUrl: input.citedUrl ?? null,
        competitorCited: input.competitorCited ?? null,
        checkedAt: input.checkedAt,
        notes: input.notes,
      });
      target.platformStatus = latestPlatformCitationStatus(target.citations);
      return target;
    }
    if (url.pathname.endsWith('/inquiry-confirmation')) {
      const item = outcomes.find(o => o.id === url.pathname.split('/').at(-2));
      assert.ok(item);
      const checked = qualifiedInquiryCommand.parse(writes.at(-1)?.input);
      item.qualifiedInquiriesCount = checked.count;
      return item;
    }
    if (url.pathname === base+'/persona-preflight') {
      const {buyerReactionText, ...input} = recordPersonaPreflightCommand.parse(writes.at(-1)?.input);
      board.personaJudgments = [{...input, buyerReactionPreview:buyerReactionText, recordedAt:'2026-11-22T10:00:00Z'}];
      return input;
    }
    if (url.pathname === base+'/personas') {
      const input = saveGeoPersonasCommand.parse(writes.at(-1)?.input);
      board.geoPersonasCustomized = 'personas' in input;
      board.geoPersonas = 'personas' in input ? input.personas : [...CHIPSHOW_DEFAULT_GEO_PERSONAS];
      return {personas:board.geoPersonas, customized:board.geoPersonasCustomized};
    }
    if (url.pathname === base+'/seed-baseline') {
      board.baselineSeedPresent = true;
      Object.assign(board.semrushPanel,{rows:[{id:'sem-1',query:'novastar vx1000 manual',page:'https://example.org/novastar-vx1000-manual/',
        position:1,period:'2026-10-17 US [Semrush 调研快照 2026-10-17]',ownership:'competitor',lane:'direct_tutorial',
        matchedQuestionId:'question-tutorial',matchedRecommendationId:'recommendation-tutorial',volume:null,competitorGap:true}],totalRows:1,competitorGapCount:1});
      return {inquiry:0,gsc:0,semrush:1,questions:1,recommendations:1,reused:0};
    }
    if (url.pathname === base+'/withdraw-baseline') {
      board.baselineSeedPresent = false;
      board.semrushPanel = fixture().semrushPanel;
      return {batches:1,questions:1,recommendations:1,settings:0};
    }
    if (url.pathname === base+'/promote-signal') {
      if ((writes.at(-1)?.input as {signal_id:string}).signal_id === tutorial.id) {
        tutorial.matchedQuestionId = 'question-tutorial';
        return {question_id:'question-tutorial',version:1,created:true};
      }
      gsc.matchedQuestionId = 'question-1'; return {question_id:'question-1',version:1,created:true};
    }
    if (url.pathname === base+'/create-upgrade-card') {
      gsc.matchedRecommendationId = 'recommendation-1'; return {question_id:'question-1',recommendation_id:'recommendation-1',action:'update_page',created:true};
    }
    if (url.pathname === '/api/admin/studio/search-signals/import') {
      Object.assign(board.gscPanel,{rows:[gsc,tutorial],totalRows:2,strikingDistanceCount:2,lowCtrHighImpressionCount:1});
      board.gscPanel.batches.push({id:'new-batch',kind:'gsc',row_count:2,created_at:'2026-10-01T12:00:00Z'});
      return {id:'new-batch',kind:'gsc',row_count:2};
    }
    if (url.pathname.endsWith('/batches/new-batch')) { board.gscPanel = fixture().gscPanel; return {withdrawn:true}; }
    if (url.pathname.startsWith(base+'/')) { res.statusCode=400; return {detail:'Unexpected action'}; }
  });
  const web = await startWebServer(api);
  let browser;
  try {
    browser = await launchBrowser();
    const page = await browser.newPage({viewport});
    const errors:string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = await (await fetch(web.origin+path)).text();
    assert.match(html,/SEO 与 GEO 增长作战台/);
    await visit(page,web.origin+path);
    await expect(page).toHaveTitle('SEO 与 GEO 增长作战台 · Chipshow Studio');
    await expect(page.getByRole('heading',{name:'SEO 与 GEO 增长作战台',exact:true})).toBeVisible();
    for (const name of ['脱敏需求线索','GEO 买家问题地图','周度选题推荐卡','英文采编稿','海外社媒派生'])
      await expect(page.getByRole('heading',{name:new RegExp(name)})).toBeVisible();
    const views = page.getByRole('navigation',{name:'SEO 与 GEO 视图'});
    const discover = views.getByRole('link',{name:'今天写什么'}), ops = views.getByRole('link',{name:'导入数据与费用复盘'});
    const preflight = views.getByRole('link',{name:'上线前把关'}), outcomesTab = views.getByRole('link',{name:'发布后回流'});
    await expect(discover).toHaveAttribute('aria-current','page');
    await expect(page.getByText('GSC 使用 CSV 快照 · GA4、Bing 未接入')).toBeVisible();
    if (viewport.width <= 640) {
      const funnelLinks = page.locator('.seo-funnel a');
      const b0 = await funnelLinks.nth(0).boundingBox();
      const b1 = await funnelLinks.nth(1).boundingBox();
      const b2 = await funnelLinks.nth(2).boundingBox();
      assert.ok(b0 && b1 && b2 && Math.abs(b0.y - b1.y) < 4 && b2.y > b0.y + 20, 'mobile funnel uses clean 2-column grid');
    }
    const gscImport = page.locator('details').filter({has:page.getByText(/导入 GSC 查询快照 CSV/)});
    await expect(page.getByRole('heading',{name:'全站费用与孤儿回执台账'})).toHaveCount(0);
    assert.doesNotMatch(html,/studio-task:blocked/);
    const observed = page.locator('section').filter({has:page.getByText('GSC 实测查询 · 独立口径',{exact:true})});
    const estimates = page.locator('section').filter({has:page.getByText('Semrush 地区快照 · 估算',{exact:true})});
    await expect(observed.getByText(/最新数据期 UNKNOWN/)).toBeVisible();
    await expect(estimates.getByText(/最新数据期 UNKNOWN/)).toBeVisible();
    assert.deepEqual(writes,[]);
    const seed = page.getByRole('button',{name:'载入 Chipshow 调研基线样本（空库演练）'});
    await expect(seed).toHaveCount(0);
    await page.getByRole('link',{name:'去导入最新 GSC/Semrush CSV →'}).click();
    await expect(ops).toHaveAttribute('aria-current','page');
    await expect(page.getByText('待鉴权（当前使用 CSV 快照导入）',{exact:true})).toHaveCount(1);
    await expect(page.getByText('未接入（待配置鉴权与结果回流）',{exact:true})).toHaveCount(2);
    await seed.click();
    await expect(page.getByText(/基线载入完成/)).toBeVisible();
    await expect(seed).toHaveCount(0);
    await discover.click();
    await expect(observed.getByText('尚未导入真实 GSC CSV：系统绝不伪造点击量，可先用下方 Semrush 竞争缺口卡选词，或点此导入导出表')).toBeVisible();
    await estimates.getByRole('button',{name:/抢占蓝海/}).click();
    await expect(estimates.getByText('novastar vx1000 manual')).toHaveCount(0);
    await estimates.getByRole('button',{name:'全部赛道'}).click();
    await expect(estimates.getByText('novastar vx1000 manual')).toBeVisible();
    await ops.click();
    await gscImport.locator('summary').click();
    const csv = 'query,page,impressions,clicks,position,period\nservice clearance,https://www.chipshow.com/service/,1400,12,4.2,'
      + '\nHDPlayer setup,https://www.chipshow.com/hdplayer/,100,15,8,';
    await gscImport.getByRole('textbox').fill(csv);
    await gscImport.getByRole('button',{name:'检查并导入 GSC CSV'}).click();
    await expect(gscImport.getByRole('button',{name:'撤回本批'})).toBeVisible();
    await discover.click();
    await expect(observed.getByText(gsc.query)).toBeVisible();
    await expect(estimates.getByText(gsc.query)).toHaveCount(0);
    await expect(observed.getByText('novastar vx1000 manual')).toHaveCount(0);
    await ops.click();
    await page.getByRole('button',{name:'撤回调研基线样本'}).click();
    await expect(seed).toBeDisabled();
    await expect(seed).toHaveAttribute('title','已有业务数据时禁用空库演练样本，请直接导入真实 CSV');
    await discover.click();
    await expect(estimates.getByText('novastar vx1000 manual')).toHaveCount(0);
    const tutorialRow = observed.getByRole('row').filter({hasText:tutorial.query});
    await tutorialRow.getByText('其他采编动作').click();
    await tutorialRow.getByRole('button',{name:'去命题备料'}).click();
    await page.waitForURL('**/admin/studio/pitch?question_id=question-tutorial');
    await visit(page,web.origin+path);
    await observed.getByRole('button',{name:'高展示低点击',exact:true}).click();
    await observed.getByText('其他采编动作').click();
    await observed.getByRole('button',{name:'转入买家问题地图'}).click();
    await expect(observed.getByRole('link',{name:'已入问题地图 ✓'})).toBeVisible();
    await expect(observed.getByRole('link',{name:'去命题备料'})).toHaveAttribute('href','/admin/studio/pitch?question_id=question-1');
    const upgradeBtn = observed.getByRole('button',{name:'发起旧页升级'});
    const upgradeBox = await upgradeBtn.boundingBox();
    assert.ok(upgradeBox && upgradeBox.x >= 0 && upgradeBox.x + upgradeBox.width <= viewport.width, '发起旧页升级 never clips horizontally at ' + viewport.width);
    await upgradeBtn.click();
    await expect(observed.getByRole('link',{name:'查看选题卡 →'})).toHaveAttribute('href',/planning#recommendation-recommendation-1/);
    await ops.click();
    await gscImport.locator('summary').click();
    await gscImport.getByRole('button',{name:'撤回本批'}).click();
    await expect(gscImport.getByRole('button',{name:'撤回本批'})).toHaveCount(0);
    assert.deepEqual(writes,[
      {method:'POST',path:base+'/seed-baseline',input:null},
      {method:'POST',path:'/api/admin/studio/search-signals/import',input:{kind:'gsc',csv}},
      {method:'POST',path:base+'/withdraw-baseline',input:null},
      {method:'POST',path:base+'/promote-signal',input:{signal_id:'gsc-2'}},
      {method:'POST',path:base+'/promote-signal',input:{signal_id:'gsc-1'}},
      {method:'POST',path:base+'/create-upgrade-card',input:{signal_id:'gsc-1'}},
      {method:'DELETE',path:'/api/admin/studio/search-signals/batches/new-batch',input:null},
    ]);
    await preflight.click();
    await expect(preflight).toHaveAttribute('aria-current','page');
    await expect(page.getByText('技术SEO 0/20',{exact:true})).toBeVisible();
    await page.context().grantPermissions(['clipboard-read','clipboard-write'],{origin:web.origin});
    await expect(page.getByRole('heading',{name:'买家画像预审'})).toBeVisible();
    await page.getByRole('button',{name:'租赁与市政交通工程商'}).click();
    await expect(page.getByText('NTCIP 1203 / NEMA TS 4 或主控协议兼容', {exact:false})).toBeVisible();
    await expect(page.getByText('Inspect the receiving card.', {exact:true})).toBeVisible();
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await page.getByLabel('外部 AI 或买家反馈（已脱敏）').fill('We need the test report before requesting a quotation.');
    await page.getByLabel('人工判断档位').selectOption('3');
    await page.getByLabel('一句话理由').fill('买家仍需测试报告。');
    await page.getByRole('button',{name:'保存人工预审结论'}).click();
    await expect(page.getByRole('heading',{name:'最近人工结论 · 3 待补条件'})).toBeVisible();
    await expect(page.getByText('买家仍需测试报告。',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'复制离线预审提示词'}).click();
    await expect(page.getByText('已复制离线预审提示词',{exact:true})).toBeVisible();
    assert.match(await page.evaluate(() => navigator.clipboard.readText()), /staging engineer[\s\S]+Check the specified clearance/);
    await page.getByLabel('预审英文稿').selectOption('outdoor');
    await page.waitForURL('**/*draftId=outdoor');
    await expect(page.getByRole('heading',{name:/最近人工结论/})).toHaveCount(0);
    await page.getByLabel('预审英文稿').selectOption('cabinet');
    await expect(page.getByRole('heading',{name:'最近人工结论 · 3 待补条件'})).toBeVisible();
    await page.getByText('编辑/自定义买家画像参数').click();
    await page.getByLabel('画像名称').fill('现场工程买家');
    await page.getByRole('button',{name:'保存画像配置'}).click();
    await expect(page.getByRole('button',{name:'现场工程买家'})).toBeVisible();
    const reset = page.getByRole('button',{name:'恢复默认四类画像'});
    if (!await reset.isVisible()) await page.getByText('编辑/自定义买家画像参数').click();
    await reset.click();
    await expect(page.getByRole('button',{name:'租赁与市政交通工程商'})).toBeVisible();
    await page.getByRole('button',{name:'复制 JSON-LD'}).click();
    await expect(page.getByText('已复制 JSON-LD ✓',{exact:true})).toBeVisible();
    assert.equal(JSON.parse(await page.evaluate(() => navigator.clipboard.readText()))['@type'],'TechArticle');
    await expect(page.getByRole('heading',{name:'基于 CRM 历史结构的转化内容建议与项目投标材料核对'})).toBeVisible();
    await page.getByRole('button',{name:'复制 llms.txt 词条'}).click();
    await expect(page.getByText('已复制 llms.txt 词条 ✓',{exact:true})).toBeVisible();
    const llmsCopied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(llmsCopied, /Cabinet service guide/);
    assert.doesNotMatch(llmsCopied, /[\u3400-\u9fff]|AIHOT|Unishine|Hemao/i);
    await page.getByRole('button',{name:'复制英文 CAD 转化钩子块'}).click();
    await expect(page.getByText('已复制英文 CAD 转化钩子块 ✓',{exact:true})).toBeVisible();
    const cadCopied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(cadCopied, /CAD layout/i);
    assert.doesNotMatch(cadCopied, /[\u3400-\u9fff]|AIHOT|Unishine|Hemao/i);
    await page.getByText('展开 JSON-LD 与逐项诊断',{exact:true}).click();
    await expect(page.locator('.seo-audits pre')).toContainText('TechArticle');
    await outcomesTab.click();
    await expect(outcomesTab).toHaveAttribute('aria-current','page');
    await expect(page.getByText('Google 页面点击（GSC 页级去重）')).toBeVisible();
    await page.getByText('登记页面与稿件版本',{exact:true}).click();
    await page.getByLabel('发布正文版本').fill('1');
    const publishedUrl = page.getByLabel('官网实际发布 URL');
    await publishedUrl.fill('https://chipshow.eu/guides/chipshowledusa.com');
    await expect(page.getByLabel('所属站点')).toHaveValue('eu');
    await publishedUrl.fill('https://');
    await expect(page.getByLabel('所属站点')).toHaveValue('eu');
    await publishedUrl.fill('https://www.chipshow.com/guides/cabinet-service-guide/');
    await page.getByLabel('WhatsApp / CAD 追踪短码').fill('CS-WA-CAB01');
    await page.getByRole('button',{name:'登记官网发布回流'}).click();
    await expect(page.getByText('稿件已升版待同步')).toBeVisible();
    await expect(page.getByText('销售核准有效询盘：未测')).toBeVisible();
    await page.getByText('记录 AI 引用核查').click();
    await page.getByLabel('AI 平台').selectOption('perplexity');
    await page.getByLabel('实测买家提问').fill('6x3m outdoor LED cabinet clearance guide');
    await page.getByLabel('引用证据 URL').fill('https://www.chipshow.com/guides/cabinet-service-guide/');
    await page.getByRole('button',{name:'保存本次引用核查'}).click();
    await page.getByText('记录销售核准询盘').click();
    await page.getByLabel('窗口开始').fill('2026-11-01');
    await page.getByLabel('窗口结束').fill('2026-11-30');
    await page.getByLabel('脱敏确认编号').fill('crm-window-a');
    await page.getByLabel('本批销售核准条数').fill('3');
    await page.getByRole('button',{name:'保存销售核查'}).click();
    await expect(page.getByText('销售核准有效询盘：3 条')).toBeVisible();
    await expect(page.getByLabel('四平台 AI 引用状态').getByText('已引用', {exact:true})).toBeVisible();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'outcomes tab no horizontal overflow at ' + viewport.width);
    await ops.click();
    await page.getByRole('link',{name:'7天',exact:true}).click();
    await expect(page.getByRole('link',{name:'7天',exact:true})).toHaveAttribute('aria-current','page');
    const orphan = page.locator('details').filter({has:page.getByText(/展开孤儿回执明细/)});
    const pipeline = page.locator('details').filter({has:page.getByText(/展开非 Studio 流水线按用途/)});
    for (const panel of [orphan, pipeline]) await expect(panel).toHaveJSProperty('open', false);
    const mode = page.getByRole('group',{name:'工作区显示模式'});
    await mode.getByRole('button',{name:/^专家\s*模式$/}).click();
    for (const panel of [orphan, pipeline]) await expect(panel).toHaveJSProperty('open', true);
    await expect(orphan.getByText(/studio-task:blocked/)).toBeVisible();
    await mode.getByRole('button',{name:/^专注\s*模式$/}).click();
    for (const panel of [orphan, pipeline]) await expect(panel).toHaveJSProperty('open', false);
    await orphan.getByText(/展开孤儿回执明细/).click();
    await expect(orphan.getByText(/studio-task:blocked/)).toBeVisible();
    assert.doesNotMatch(await page.locator('body').innerText(),/已核对|单篇成本|本稿费用/);
    await discover.click();
    await observed.getByRole('button',{name:'高展示低点击',exact:true}).click();
    const palette = new Set<string>();
    for (const theme of ['light','dark']) {
      await page.evaluate(t => document.documentElement.dataset.theme=t, theme);
      palette.add(await observed.evaluate(el => getComputedStyle(el).backgroundColor));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),theme+' page overflow');
      const contrast = await observed.getByRole('button',{name:'高展示低点击',exact:true}).evaluate(el => {
        const luminance = (color:string) => color.match(/[\d.]+/g)!.slice(0,3).map(Number).map(v => {
          const c = v/255; return c <= 0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4;
        }).reduce((sum,c,i) => sum+c*[0.2126,0.7152,0.0722][i],0);
        const style=getComputedStyle(el),fg=luminance(style.color),bg=luminance(style.backgroundColor);
        return (Math.max(fg,bg)+0.05)/(Math.min(fg,bg)+0.05);
      });
      assert.ok(contrast>=12,theme+' filter contrast '+contrast);
    }
    assert.equal(palette.size,2,'the board inherits a distinct dark palette');
    assert.deepEqual(errors,[]);
  } finally { await browser?.close(); await web.stop(); }
});

test('preflight compares tender revisions offline and applies only the selected project', async t=>{
  const board=fixture();
  const api=fakeApi((url)=>{
    if(url.pathname==='/api/admin/me') return {name:'Operator',csrf:'fixture',dev:false};
    if(url.pathname===base) return {...board,view:'preflight'};
    return {};
  });
  const web=await startWebServer(api);
  t.after(web.stop);
  const browser=await launchBrowser();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const posts:string[]=[];
  page.on('request',r=>{if(r.method()==='POST') posts.push(r.url())});
  await visit(page,web.origin+path+'?view=preflight');
  await page.getByText('公告与补遗核对',{exact:true}).click();
  const dates=page.getByLabel('发布日期或带时区的时刻');
  const clauses=page.getByLabel('公告条款',{exact:true});
  await dates.nth(0).fill('2026-11-20');await dates.nth(1).fill('2026-11-22');
  await clauses.nth(0).fill('电气要求：120 V\n原始时区：PST');
  await clauses.nth(1).fill('电气要求：240 V');
  await page.getByRole('button',{name:'离线比较'}).click();
  await expect(page.getByText('电气要求：120 V → 240 V')).toBeVisible();
  assert.deepEqual(posts,[]);
  await page.getByText('从单一门户试读最新一版').click();
  await page.getByLabel('公告官网网址').fill('https://ted.europa.eu/en/notice/1');
  await expect(page.getByRole('button',{name:'试读此公告'})).toBeDisabled();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  const saved=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/tasks/task/materials'));
  await page.getByRole('button',{name:'应用到当前项目'}).click();
  assert.deepEqual((await saved).postDataJSON().project_context.tenderNoticeVersions,[
    {issuedAt:'2026-11-20',clauses:{electrical:'120 V',timezone:'PST'}},{issuedAt:'2026-11-22',clauses:{electrical:'240 V'}}]);
  assert.equal(posts.length,1);

  // Wave-20 hardening: relation selector (superseding) + noticeDeadlineLabel parenthesized de-ghosting
  const relations=page.getByLabel('版本关系');
  await relations.nth(0).selectOption('original');
  await relations.nth(1).selectOption('superseding');
  await clauses.nth(1).fill('截标时间：2026-12-15 15:00 (PST)\n原始时区：PST');
  await page.getByRole('button',{name:'离线比较'}).click();
  await expect(page.getByText('当前有效截标：2026-12-15 15:00 (PST)')).toBeVisible();
  await expect(page.getByText('2026-11-22（全面替代重发）')).toBeVisible();
  await expect(page.getByText('电气要求：120 V → 已撤回')).toBeVisible();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth));
  const savedSuperseding=page.waitForRequest(r=>r.method()==='POST' && r.url().endsWith('/tasks/task/materials'));
  await page.getByRole('button',{name:'应用到当前项目'}).click();
  assert.deepEqual((await savedSuperseding).postDataJSON().project_context.tenderNoticeVersions,[
    {issuedAt:'2026-11-20',relation:'original',clauses:{electrical:'120 V',timezone:'PST'}},
    {issuedAt:'2026-11-22',relation:'superseding',clauses:{deadline:'2026-12-15 15:00 (PST)',timezone:'PST'}},
  ]);
});
