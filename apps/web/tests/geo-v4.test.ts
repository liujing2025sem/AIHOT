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
