import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { fakeApi, startWebServer, visit, type WebServer } from './web-server.ts';

let web: WebServer;
const calls: string[] = [];
before(async () => {
  web = await startWebServer(
    fakeApi((url, res) => {
      if (url.pathname === '/api/admin/me') return { name: '运营', role: 'admin', csrf: 'dev' };
      if (url.pathname.includes('/seo-geo/v4/')) {
        calls.push(url.pathname);
        if (url.pathname.endsWith('/global/overview')) return {
          site: 'global', schedule: { revision: 1, status: 'active', version: 1, dueAt: null }, lamps: [], audits: [], pages: [], breakdown: [], opportunities: [], diff: null, facts: { available: 0, approved: 0 },
          runs: [{ id: 'sample', start: '2026-01-01', end: '2026-01-07' }],
          money: { valid: null, highIntent: null, ai: null, display: '未测' },
          flow: { scores: Object.fromEntries(['FI', 'LO', 'OV', 'WS', 'SI'].map(d => [d, { score: null, reason: '缺少观测' }])),
            total: null, observed: 0, planned: 1, nc: 1, bc: 0, mature: 0, risks: [], pending: [] },
        };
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
        res.statusCode = 503;
        return { detail: '证据读取失败' };
      }
    }),
  );
});
after(async () => {
  await web.stop();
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
    await expect(p.getByRole('button', { name: '重新读取' })).toBeVisible();
    assert.equal(await p.locator('.geo-page form').count(), 0);
    assert.equal(await p.locator('.geo-page .geo-lamps').count(), 0);
    assert.equal(await p.locator('.geo-switch a[aria-current="page"]').innerText(), title);
  }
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
  }
});
