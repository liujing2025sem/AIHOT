import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, expect } from '@playwright/test';
import { OPERATOR_STATUS_COPY } from '../app/features/admin/operator-status-copy.ts';
import { resolveStep4Href } from '../app/features/admin/navigation.ts';
import { fakeApi, startWebServer, visit } from './web-server.ts';

async function launchBrowser() {
  try { return await chromium.launch(); }
  catch { return await chromium.launch({ channel: 'msedge' }); }
}

test('resolveStep4Href routes draft detail pages directly to delivery and workbench pages to social hub', () => {
  assert.equal(resolveStep4Href('/admin/workbench'), '/admin/studio/social');
  assert.equal(resolveStep4Href('/admin/studio/seo-geo'), '/admin/studio/social');
  assert.equal(resolveStep4Href('/admin/studio/drafts/draft-42'), '/admin/studio/drafts/draft-42?stage=delivery');
  assert.equal(resolveStep4Href('/admin/studio/drafts/draft-42?stage=cover'), '/admin/studio/drafts/draft-42?stage=delivery');
  assert.equal(resolveStep4Href('/admin/workbench', 'explicit-id'), '/admin/studio/drafts/explicit-id?stage=delivery');
});

for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }, { width: 320, height: 844 }]) {
  test(`Step-4 dual-path entry and plain-Chinese operator status copy at ${viewport.width}px`, async () => {
    const draftConfirmed = {
      id: 'draft-ready-1', title_zh: '6098 户外广告牌尺寸指南', title_en: 'Outdoor LED Billboard Size Guide (6x3m & 8x3m)',
      status: 'approved', version: 3, updated_at: '2026-11-24T08:00:00Z',
    };
    const draftUnconfirmed = {
      id: 'draft-pending-2', title_zh: '北美荷仓现货选型指南', title_en: 'US & EU Local Stock Outdoor LED Guide',
      status: 'approved', version: 2, updated_at: '2026-11-24T07:00:00Z',
    };
    const fullDraft = (d: typeof draftConfirmed) => ({
      id: d.id, version: d.version, status: d.status, updated_at: d.updated_at, body_html: '<p>Check 6m x 3m cabinet net weight.</p>',
      document: {
        title_zh: d.title_zh, title_en: d.title_en, review_zh: '核对箱体净重与钢结构荷载。', body_en: 'Check 6m x 3m cabinet net weight.',
        keyword_hypothesis: 'led billboard size', meta_description_en: 'Outdoor LED billboard sizing guide.', questions_zh: [],
        evidence: [], source: { url: 'https://www.chipshow.com/guides/', revision: 1, published_at: '2026-11-20' },
      },
      source_snapshot: { body_text: 'Cabinet weight reference.', title: 'Source' },
      material: { title: 'Source', body_text: 'Cabinet weight reference.', revision: 1 },
      gate: { blocked: false, findings: [], mandatoryReview: [] },
      issues: { items: [], summary: { findingCount: 0, issueCount: 0, requiredCount: 0, recommendedCount: 0 } },
      confirmed_issues: [], history: [],
      wordpress: { ready: false, message: null, receipt: null, approvedVersion: d.version },
    });

    const api = fakeApi(url => {
      if (url.pathname === '/api/admin/me') return { name: 'Operator', csrf: 'fixture', dev: false };
      if (url.pathname === '/api/admin/nav-counts') return {};
      if (url.pathname === '/api/admin/studio/pitches') return { rows: [] };
      if (url.pathname === '/api/admin/studio/social') return { rows: [] };
      if (url.pathname === '/api/admin/studio') return {
        rows: [], total: 0, page: 1, stats: { materials: 0, body_ready: 0 }, sources: [], tasks: [],
        generation: { ready: false, reason: '模型总开关未开启' },
        drafts: [draftConfirmed, draftUnconfirmed],
      };
      if (url.pathname === `/api/admin/studio/drafts/${draftConfirmed.id}`) return fullDraft(draftConfirmed);
      if (url.pathname === `/api/admin/studio/drafts/${draftUnconfirmed.id}`) return fullDraft(draftUnconfirmed);
      if (url.pathname === `/api/admin/studio/drafts/${draftConfirmed.id}/covers`) {
        return { revision: 2, selectedHash: null, candidates: [], confirmed: true, confirmedVersion: draftConfirmed.version };
      }
      if (url.pathname === `/api/admin/studio/drafts/${draftUnconfirmed.id}/covers`) {
        return { revision: 1, selectedHash: null, candidates: [], confirmed: false, confirmedVersion: 1 };
      }
      if (url.pathname.endsWith('/figures')) return { issues: [], figures: [] };
      if (url.pathname === '/api/admin/channels') return {
        channels: [{ id: 'deepseek', name: 'DeepSeek', baseUrl: 'https://api.example.test/v1', model: 'deepseek-chat', enabled: true, active: true, hasKey: false, maskedKey: null, keySource: 'missing' }],
        activeId: 'deepseek', source: 'settings', modelCallsEnabled: false,
      };
    });

    const web = await startWebServer(api);
    let browser;
    try {
      browser = await launchBrowser();
      const page = await browser.newPage({ viewport });
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));

      // 1. Workbench: plain-Chinese safety switch notice + Step 4 -> /admin/studio/social
      await visit(page, web.origin + '/admin/workbench');
      await expect(page.getByText(OPERATOR_STATUS_COPY.safetySwitchPaused)).toBeVisible();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

      await page.getByRole('navigation', { name: '每日采编四步流程' }).getByRole('link', { name: /交付与扩社媒/ }).click();
      await expect(page).toHaveURL(web.origin + '/admin/studio/social');

      // 2. Step-4 hub: compact selector strip with confirmed vs pending badge + back nav
      const strip = page.getByRole('region', { name: '选择已批准稿件直接下载成品包' });
      await expect(strip).toBeVisible();
      await expect(strip.getByText('正文 v3 · 成品已确认')).toBeVisible();
      await expect(strip.getByText('正文 v2 · 待确认成品')).toBeVisible();
      await expect(page.getByRole('link', { name: '← 返回工作台' })).toHaveAttribute('href', '/admin/workbench');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

      // 3. Direct click into unconfirmed draft delivery -> plain-Chinese lock hint visible
      await strip.locator('article').filter({ hasText: draftUnconfirmed.title_zh }).getByRole('link', { name: '直达下载交付包 →' }).click();
      await expect(page).toHaveURL(web.origin + `/admin/studio/drafts/${draftUnconfirmed.id}?stage=delivery`);
      await expect(page.getByText(OPERATOR_STATUS_COPY.draftPendingConfirmation).first()).toBeVisible();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

      // 4. Draft detail review stage: OperatorGuide Step 4 points directly to this draft's ?stage=delivery
      await visit(page, web.origin + `/admin/studio/drafts/${draftConfirmed.id}`);
      await page.getByRole('button', { name: '新手 4 步指南' }).click();
      const step4GuideLink = page.locator('#operator-guide-popover').getByRole('link', { name: '交付与扩社媒' });
      await expect(step4GuideLink).toHaveAttribute('href', `/admin/studio/drafts/${draftConfirmed.id}?stage=delivery`);
      await step4GuideLink.click();
      await expect(page).toHaveURL(web.origin + `/admin/studio/drafts/${draftConfirmed.id}?stage=delivery`);
      await expect(page.getByRole('link', { name: '下载交付包' })).toBeVisible();

      // 5. Channels page: plain-Chinese safety switch notice when modelCallsEnabled=false
      await visit(page, web.origin + '/admin/channels');
      await expect(page.getByText(OPERATOR_STATUS_COPY.safetySwitchPaused, { exact: false })).toBeVisible();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await web.stop();
    }
  });
}
