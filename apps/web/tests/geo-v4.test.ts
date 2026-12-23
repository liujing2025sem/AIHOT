import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { geoPlan } from '@aihot/contracts/geo-v4';
import { fakeApi, startWebServer, visit, type WebServer } from './web-server.ts';

let web: WebServer;
const calls: string[] = [];
const target = 'https://www.chipshow.com/guide?model=B';
const prompt = 'Which service plan fits model B?';
const gap = { conceptId: 'service', topic: 'Service', prompt, observed: 1, mentions: 0, missing: 0, quoted: 0, first: 0 };
const snapshot = { id: 'guide-b', targetUrl: target, pageKind: 'ARTICLE', observedAt: '2026-01-02T00:00:00Z',
  groups: [], rules: [{ id: 'U1', state: 'FAIL', title: '核对服务范围' }] };
before(async () => {
  web = await startWebServer(
    fakeApi((url, res) => {
      if (url.pathname === '/api/admin/me') return { name: '运营', role: 'admin', csrf: 'dev' };
      if (url.pathname === '/api/admin/studio/pitches') return { rows: [] };
      if (url.pathname === '/api/admin/studio/pitch/redact') return { text: prompt, redactions: [] };
      if (url.pathname.includes('/seo-geo/v4/')) {
        calls.push(url.pathname);
        const prior = url.searchParams.get('runId') === 'prior';
        if (url.pathname.endsWith('/global/overview')) return {
          site: 'global', schedule: { revision: 1, status: 'active', version: 1, dueAt: null }, lamps: [], pages: [], breakdown: [], diff: null, facts: { available: 0, approved: 0 },
          asOf: prior ? '2026-01-07T00:00:00Z' : '2026-01-14T00:00:00Z', valves: { collectEnabled: false },
          audits: prior ? [{ ...snapshot, id: 'guide-a', targetUrl: 'https://www.chipshow.com/guide?model=A', rules: [] }, snapshot] : [],
          opportunities: prior ? [{ ...gap, target: target + '&utm_source=report' }, { ...gap, target: 'https://www.chipshow.com/new' },
            { ...gap, target: 'https://chipshow.eu/guide' }] : [],
          runs: [{ id: 'sample', start: '2026-01-08', end: '2026-01-14' }, { id: 'prior', start: '2026-01-01', end: '2026-01-07' }],
          money: { valid: null, highIntent: null, ai: null, display: '未测' },
          flow: { scores: Object.fromEntries(['FI', 'LO', 'OV', 'WS', 'SI'].map(d => [d, { score: null, reason: '缺少观测' }])),
            total: null, observed: prior ? 1 : 0, planned: 1, nc: 1, bc: 0, mature: 0, risks: [], pending: [] },
        };
        if (url.pathname.endsWith('/global/runs/prior')) return { run: {
          plan: { concepts: [{ conceptId: gap.conceptId, prompt }], engines: ['chatgpt'] },
          input: { answers: [{ conceptId: gap.conceptId, engineId: 'chatgpt', text: 'Compare service coverage.', citations: [],
            observedAt: '2026-01-03T00:00:00Z', rank: 'NONE', recommendation: null }] },
        } };
        if (url.pathname.endsWith('/global/runs/links-only')) return { run: {
          plan: { concepts: [{ conceptId: gap.conceptId, prompt }], engines: ['chatgpt'] },
          input: { answers: [{ conceptId: gap.conceptId, engineId: 'chatgpt', text: 'Compare service coverage.', citations: [], links: [target],
            observedAt: '2026-01-03T00:00:00Z', rank: 'NONE', recommendation: null }] },
        } };
        if (url.pathname.endsWith('/global/config')) return {
          schemaVersion:1, revision:1, updatedAt:null, lastRequest:null,
          plan:{ version:1, concepts:[{conceptId:'case', topic:'service', track:'NC', rankEligible:true, prompt:'Which service plan?', factIds:[]}],
            engines:['chatgpt'], targets:[], cadenceDays:7 },
          brand:{ aliases:['Chipshow'], competitors:[], narratives:[{ entityId:'C-Slim', expression:'Reviewed words', locked:true }] },
        };
        if (url.pathname.endsWith('/global/runs/sample/citation-radar')) return {
          site: 'global', runId: 'sample', asOf: '2026-01-07T00:00:00Z', awaitingAnswers: true, ncAnswers: 0, totalCitations: 0,
          historicalClassification: true, sourceBreakdown: { firstPartyChipshow: null, competitor: null, brandSeededOffsite: null, unverifiedOffsite: null },
          firstPartyBySite: { global: 0, us: 0, eu: 0 }, competitorCitations: [], engineBreakdown: [], domains: [],
          gapPrompts: [], seedingTargets: [], markdownBrief: 'Brief',
        };
        if (url.pathname.endsWith('/global/runs/links-only/citation-radar')) return {
          site: 'global', runId: 'links-only', asOf: '2026-01-07T00:00:00Z', awaitingAnswers: false, ncAnswers: 1, totalCitations: 0,
          historicalClassification: true, sourceBreakdown: { firstPartyChipshow: null, competitor: null, brandSeededOffsite: null, unverifiedOffsite: null },
          firstPartyBySite: { global: 0, us: 0, eu: 0 }, competitorCitations: [],
          engineBreakdown: [{ engineId: 'chatgpt', plannedSlots: 1, observedSlots: 1, missingSlots: 0, ncObserved: 1, ncPlanned: 1, totalCitations: 0, domains: [] }],
          domains: [],
          brandCoverage: { mentions: 0, linkOnly: [] },
          unverifiedSiteLinks: [{ conceptId: gap.conceptId, engineId: 'chatgpt', prompt, urls: [target] }],
          gapPrompts: [], seedingTargets: [], markdownBrief: 'Brief',
        };
        res.statusCode = 503;
        return { detail: '证据读取失败' };
      }
    }),
  );
});
after(async () => {
  await web.stop();
});
test('a stale site link cannot read a different site’s monitoring history', async () => {
  const before = calls.length;
  const response = await fetch(web.origin + '/admin/studio/seo-geo?pane=visibility&site=outside');
  await response.text();
  assert.equal(response.status, 404);
  assert.deepEqual(calls.slice(before), []);
});
test('all four second faces use the existing route and keep failed evidence distinct from a checked score', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
  for (const [view, pane, title] of [
    ['discover', 'visibility', '可见度洞察'],
    ['preflight', 'audit', '官网体检'],
    ['ops', 'workshop', '内容工坊'],
    ['outcomes', 'impact', '回报观察'],
  ]) {
    await visit(p, web.origin + '/admin/studio/seo-geo?view=' + view + '&pane=' + pane + '&site=eu');
    await expect(p.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await expect(p.getByRole('link', { name: ACTIVE_PACK.brandName + ' 工作台', exact: true })).toContainText(ACTIVE_PACK.brandName);
    await expect(p.getByRole('navigation', { name: '查看站点' }).getByRole('link')).toHaveCount(ACTIVE_PACK.slot1Identity.ownedSites.length);
    await expect(p.getByRole('button', { name: '重新读取' })).toBeVisible();
    assert.equal(await p.locator('.geo-page form').count(), 0);
    assert.equal(await p.locator('.geo-page .geo-lamps').count(), 0);
    assert.equal(await p.locator('.geo-switch a[aria-current="page"]').innerText(), title);
  }
});

test('the offline workbench changes industry without leaking a prior brand or losing its reference links', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors:string[] = [];
  page.on('pageerror',error => errors.push(error.message));
  await page.goto(new URL('../../../docs/studio/aihot-v6-boss-demo.html',import.meta.url).href);
  const tabs = page.getByRole('group',{name:'行业选择'}).getByRole('button');
  await expect(tabs).toHaveCount(4);
  for (const width of [1440,390,320]) {
    await page.setViewportSize({width,height:width === 1440 ? 900 : 844});
    for (const [i,brand,count] of [[1,'Chipshow',4],[2,'HEMAO',1],[3,'ZHUFU Logistics',2],[0,'B2B Universal',0]] as const) {
      await tabs.nth(i).click();
      await expect(page.getByRole('heading',{level:1})).toContainText(brand);
      const body = await page.locator('body').innerText();
      for (const other of ['Chipshow','HEMAO','ZHUFU Logistics','B2B Universal']) {
        if (brand !== other) assert.ok(!body.includes(other), brand + ' exposed ' + other);
      }
      if (brand !== 'Chipshow') assert.doesNotMatch(body, /\bLED\b|C-Slim|齐普/i);
      assert.doesNotMatch(body, /(?:不存在|无)\s*V?2\.6\b/i);
      await expect(page.getByText(/原文发布日期/)).toHaveCount(count);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth),0);
    }
  }
  assert.deepEqual(errors,[]);
});
test('390-width audit drawer is URL-addressable and browser Back closes it before leaving the view', async (t) => {
  const b = await chromium.launch();
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await visit(p, web.origin + '/admin/studio/seo-geo?view=preflight&pane=audit&site=us');
  await p.getByRole('link', { name: '体检一页', exact: true }).click();
  await expect(p.getByRole('dialog', { name: '体检一页' })).toBeVisible();
  assert.ok(p.url().includes('drawer=audit'));
  assert.equal(await p.evaluate(() => document.documentElement.clientWidth), 390);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await expect(p.getByRole('button', { name: '访问本站页面体检' })).toBeDisabled();
  assert.equal(await p.locator('option[value="live"]').evaluate((el) => (el as HTMLOptionElement).disabled), true);
  await p.goBack();
  await expect(p.getByRole('dialog')).toHaveCount(0);
  assert.ok(p.url().includes('pane=audit'));
  assert.ok(!calls.some((u) => u.endsWith('/audits/live')));
});

test('a gap opens its own page, keeps the selected evidence across centers and clears it on a site change', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await visit(page, web.origin + '/admin/studio/seo-geo?pane=visibility&site=global&runId=prior&conceptId=service');
  const link = (name: string) => page.getByRole('link', { name, exact: true });
  await link('复检目标页').click();
  await expect(page.getByLabel('页面网址')).toHaveValue(target);
  await expect(page.getByLabel('页面类型')).toHaveValue('ARTICLE');
  await page.getByRole('button', { name: '关闭抽屉' }).click();
  await link('体检目标页').click();
  await expect(page.getByLabel('页面网址')).toHaveValue('https://www.chipshow.com/new');
  await page.getByRole('button', { name: '关闭抽屉' }).click();
  await link('官网体检').click();
  await page.getByLabel('选择体检快照').selectOption('guide-b');
  await page.waitForURL('**/*audit=guide-b');
  await link('打开证据自检').click();
  await expect(page.getByRole('link', { name: /核对服务范围/ })).toBeVisible();
  for (const name of ['回报观察', '可见度洞察', '官网体检']) {
    await link(name).click();
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    const params = new URL(page.url()).searchParams;
    assert.equal(params.get('runId'), 'prior');
    assert.equal(params.get('audit'), 'guide-b');
    assert.equal(params.has('conceptId'), false);
  }
  await expect(page.getByLabel('选择体检快照')).toHaveValue('guide-b');
  await link('体检一页').click();
  await expect(page.getByLabel('页面网址')).toHaveValue('');
  await page.getByRole('button', { name: '关闭抽屉' }).click();
  await page.getByRole('navigation', { name: '查看站点' }).getByText('欧洲站').click();
  await expect(page.getByRole('button', { name: '重新读取' })).toBeVisible();
  assert.deepEqual(Object.fromEntries(new URL(page.url()).searchParams), { view: 'preflight', pane: 'audit', site: 'eu' });
  await visit(page, web.origin + '/admin/studio/seo-geo?pane=workshop&site=global&runId=prior&audit=expired');
  await expect(page.getByText(/找不到所选快照/)).toBeVisible();
  await link('返回体检列表').click();
  await expect(page.getByLabel('选择体检快照')).toHaveValue('guide-a');
});

test('pitch intake gets the buyer question and only a same-site upgrade URL', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  for (const [domain, action] of [['model=B', '准备升级原页'], ['chipshow.eu', '用这个问题备料']]) {
    await visit(page, web.origin + '/admin/studio/seo-geo?pane=visibility&site=global&runId=prior');
    const row = page.getByRole('article').filter({ hasText: domain });
    await row.getByRole('link', { name: action }).click();
    await expect(page.getByLabel('买家问题', { exact: true })).toHaveValue(prompt);
    await page.getByRole('button', { name: '检查客户信息' }).click();
    await page.getByRole('checkbox', { name: '已核对，可以保存这个问题' }).check();
    await expect(page.getByLabel('产出类型', { exact: true })).toHaveValue(domain === 'model=B' ? 'update' : 'auto');
    await expect(page.getByLabel('已有页面 URL', { exact: true })).toHaveValue(domain === 'model=B' ? target + '&utm_source=report' : '');
  }
});

test('a locked product prefix stays editable on a new row and summary imports are read only', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport:{width:390,height:844} });
  const writes:string[] = [];
  page.on('request', req => { if (req.method() === 'POST' || req.method() === 'PUT') writes.push(req.url()); });
  await visit(page, web.origin + '/admin/studio/seo-geo?pane=visibility&site=global');
  await page.getByRole('link',{name:'品牌与计划'}).click();
  await page.getByRole('button',{name:'添加品线表达'}).click();
  const inputs = page.getByLabel('产品编号');
  await expect(inputs.first()).toBeDisabled();
  await inputs.last().fill('C-Slim');
  await expect(inputs.last()).toBeEditable();
  await inputs.last().fill('C-Slim-Pro');
  await page.getByRole('button',{name:'下一步 · 买家问题'}).click();
  await page.getByRole('button',{name:'移除当前问题'}).click();
  const href = await page.getByRole('link', { name: '下载问题模板' }).getAttribute('href');
  assert.ok(href);
  const template = geoPlan.shape.concepts.parse(JSON.parse(decodeURIComponent(href.slice(href.indexOf(',') + 1))));
  assert.equal(template[0].prompt, ACTIVE_PACK.slot2Strategy.l1BuyerPainMap.topBuyerQuestions[0]);
  await page.getByText('载入整套计划与目标页').click();
  const plan = { site:'global', source:'Test plan', plan:{ version:1, cadenceDays:7, engines:['gemini'], targets:[
    { conceptId:'q1', url:'https://www.chipshow.com/a' }, { conceptId:'q1', url:'https://chipshow.com/b' },
  ],
    concepts:[{ conceptId:'q1', track:'NC', topic:'Assembly', prompt:'Which cabinet size fits?', rankEligible:true, factIds:[] }] } };
  const file = (body:unknown) => ({ name:'fixture.json', mimeType:'application/json', buffer:Buffer.from(JSON.stringify(body)) });
  await page.getByLabel('计划文件（JSON）').setInputFiles(file({ ...plan, site:'eu' }));
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('站点');
  await page.getByLabel('计划文件（JSON）').setInputFiles(file(plan));
  await expect(page.getByLabel('实际问法')).toHaveValue('Which cabinet size fits?');
  const targets = page.getByLabel('本站目标页面');
  await expect(targets).toHaveCount(2);
  await targets.first().fill('https://chipshow.com/c');
  await expect(targets.last()).toHaveValue('https://chipshow.com/b');
  await page.getByRole('button',{name:'添加目标页面'}).click();
  await targets.last().fill('https://chipshow.com/d');
  await page.getByRole('button',{name:'移除目标页面 2'}).click();
  await expect(targets).toHaveCount(2);
  await expect(targets.first()).toHaveValue('https://chipshow.com/c');
  await expect(targets.last()).toHaveValue('https://chipshow.com/d');
  await page.getByRole('button',{name:'添加目标页面'}).click();
  await page.getByLabel('追加题库（JSON）').setInputFiles(file([{ ...plan.plan.concepts[0], conceptId:'q2', prompt:'What is the warranty?' }]));
  await expect(page.getByLabel('实际问法')).toHaveValue('What is the warranty?');
  await page.getByLabel('切换问题').selectOption('0');
  await expect(targets).toHaveCount(2);
  await expect(targets.last()).toHaveValue('https://chipshow.com/d');
  await page.getByRole('button',{name:'关闭抽屉'}).click();
  await page.getByRole('link',{name:'导入监测'}).click();
  await page.getByRole('dialog').getByRole('combobox').first().selectOption('summary');
  await page.getByLabel('历史汇总 JSON').setInputFiles(file({
    source:'Synthetic', workspace_id:255, brand:'Chipshow', domain:'https://www.chipshow.com',market:'United States (US)',
    flows_overall:0, dimensions:{FI_findability:0,LO_leading_orientation:0,OV_origin_verification:0,WS_website_structure:0,SI_spread_index:0},
    nc_mention_rate_pct:0,nc_mentions:'0/5',nc_brand_rank:'unranked',bc_recommendation_rate_pct:50,bc_recommendations:'1/2',
    platform_citation_share_pct:{},total_nc_citations:0,total_nc_citation_rank:0,ws_audit_blockers:[],
    topics_nc_pct:[{id:'T1',topic:'Customer service documents',chipshow_pct:0,leader:'Unknown'}],
  }));
  await page.getByRole('button',{name:'只读预检'}).click();
  await expect(page.getByText(/未点名提及 0\/5/)).toBeVisible();
  await expect(page.getByRole('heading', { name: /United States \(US\) 采样/ })).toBeVisible();
  await expect(page.getByRole('link',{name:'带到选题'})).toBeVisible();
  assert.deepEqual(writes,[]);
});

test('V5 panels preserve unmeasured values and contain long content at both viewport sizes', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage();
  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await p.setViewportSize({ width, height });
    for (const [view, pane, heading] of [
      ['discover', 'visibility', '引用来源雷达与站外铺设'],
      ['preflight', 'audit', 'GSC 结构化数据与抓取预检门禁'],
      ['ops', 'workshop', '双模式改写与逐段证据对照'],
      ['outcomes', 'impact', '一稿多投渠道回执与版本状态'],
    ]) {
      await visit(p, web.origin + '/admin/studio/seo-geo?view=' + view + '&pane=' + pane + '&site=global');
      await expect(p.getByRole('heading', { name: heading })).toBeVisible();
      if (pane === 'visibility') {
        await expect(p.getByText('等待原答', { exact: true })).toBeVisible();
        const unknown = p.getByText('UNKNOWN', { exact: true });
        await expect(unknown.first()).toHaveCSS('background-color', 'rgb(229, 231, 235)');
        assert.ok(await unknown.count() >= 4);
        await expect(p.getByText('0.0%', { exact: true })).toHaveCount(0);
      }
      if (pane === 'audit') {
        await expect(p.getByRole('heading', { name: '四段修复方案' })).toBeVisible();
        await expect(p.getByText('UNKNOWN', { exact: true })).toBeVisible();
        await p.getByLabel('页面 HTML').fill('<p>' + 'x'.repeat(800) + '</p>');
      }
      if (pane === 'workshop') await p.getByLabel('候选稿').fill('Long'.repeat(300));
      if (pane === 'impact') {
        await expect(p.getByText('证据读取失败', { exact: false })).toBeVisible();
        await expect(p.getByText('UNKNOWN', { exact: true })).toBeVisible();
        await expect(p.getByRole('heading', { name: '本周询盘' })).toBeVisible();
      }
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
    }
    await visit(p, web.origin + '/admin/studio/seo-geo?view=discover&pane=visibility&site=global&runId=links-only');
    await expect(p.getByText(/仅有本站待核网址、未提品牌的回答/)).toBeVisible();
    await expect(p.getByRole('link', { name: '核对原答与待核网址' })).toBeVisible();
    await expect(p.getByRole('link', { name: '打开监测导入补录引文' })).toBeVisible();
    const radarText = await p.locator('.geo-v5').innerText();
    assert.doesNotMatch(radarText, /引了本站|已引/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
  }
});
