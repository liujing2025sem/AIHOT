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
          site: 'global', lamps: [], audits: [], pages: [], breakdown: [], diff: null, facts: { available: 0, approved: 0 },
          runs: [{ id: 'sample', start: '2026-01-01', end: '2026-01-07' }],
          money: { valid: null, highIntent: null, ai: null, display: '未测' },
          flow: { scores: Object.fromEntries(['FI', 'LO', 'OV', 'WS', 'SI'].map(d => [d, { score: null, reason: '缺少观测' }])),
            total: null, observed: 0, planned: 1, nc: 1, bc: 0, mature: 0, risks: [], pending: [] },
        };
        if (url.pathname.endsWith('/global/runs/sample/citation-radar')) return {
          site: 'global', runId: 'sample', asOf: '2026-01-07T00:00:00Z', awaitingAnswers: true, ncAnswers: 0, totalCitations: 0,
          sourceBreakdown: { firstPartyChipshow: null, competitor: null, brandSeededOffsite: null, independentAuthority: null },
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
