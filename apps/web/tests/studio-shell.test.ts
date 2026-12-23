// Production build with synthetic HTTP data. Selection checks do not prove production content quality.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { productionSite } from '@aihot/contracts/chipshow-sites';
import { fakeApi, startWebServer, visit, type WebServer } from './web-server.ts';

let web: WebServer;
const writes: string[] = [];
let homeDrafts = [{ id: 'draft-fixture', title_zh: '尺寸指南测试稿', title_en: 'Synthetic dimensions guide', status: 'in_review', version: 2, updated_at: '2026-11-08T08:00:00Z' }];
let homeTasks: { id: string; state: string }[] = [];
let homeStats: Record<string, number> | null = null;
let homeGeneration = { ready: false, reason: 'Synthetic model unavailable' };
let homeDelivery: { mode: 'manual' | 'wordpress'; wordpressWritesAllowed: boolean; draftPushAllowed: boolean; readOnlyRecoveryAllowed: boolean; message: string | null } | undefined;
const fixtureMaterials = [
  { id: 'source-fixture', title: 'LED cabinet reference', analysis: { category: 'displays-projects', item_type: 'tutorial_explainer', reason_zh: '列出安装前需要核对的箱体尺寸和接口条件。' } },
  { id: 'source-unassessed', title: '尚待评估的显示材料', analysis: null },
  { id: 'source-unknown', title: '未识别分类的原始材料', analysis: { category: 'unrecognized-category', item_type: 'unrecognized-type', reason_zh: null } },
  { id: 'source-reviewed', title: '户外显示项目的补充资料', analysis: { category: 'displays-projects', item_type: 'industry_event', reason_zh: '旧的分析理由不应覆盖当前编辑判断。' }, editorial: { decision: 'HOLD', reason_zh: '需要核对项目竣工日期。' } },
  { id: 'source-long', title: '长标题隔离样本：采购户外 LED 显示屏时怎样比较不同箱体尺寸、安装条件与 P3.91 型号的适用范围', analysis: { category: 'components-ics', item_type: 'research_paper', reason_zh: '对照现有原文列出参数条件，保留型号和单位；这份内容用于检查长标题与理由换行。' } },
  { id: 'source-missing', title: '需要补齐正文的材料', analysis: null },
].map(item => ({ editorial_verified_at: item.id === 'source-fixture' ? '2026-12-20T08:00:00Z' : null, url: 'https://maker.example.test/' + item.id, source_name: 'Synthetic manufacturer', published_at: '2026-11-08T08:00:00Z', publication_time: '2026-11-08', discovered_at: '2026-11-08T08:00:00Z', body_status: item.id === 'source-missing' ? 'missing' : 'ok', body_length: item.id === 'source-missing' ? 0 : 500, last_extraction: null, ...item }));
const api = fakeApi((url, _res, req) => {
  if (req.method !== 'GET' && url.pathname !== '/api/site/track') writes.push(url.pathname);
  if (url.pathname === '/api/site/timeline') return { filters: { channel: 'all', category: null, tag: null }, cards: [], nextCursor: null, hot: null, dayCounts: {} };
  if (url.pathname === '/api/admin/me') return { name: 'Synthetic editor', csrf: 'fixture', dev: false };
  if (url.pathname === '/api/admin/nav-counts') return {};
  if (url.pathname === '/api/admin/studio/briefs/inspection') {
    const ids = url.searchParams.getAll('article_ids'), valid = ids.filter(id => fixtureMaterials.find(a => a.id === id)?.body_status === 'ok').length;
    return { article_ids: ids, counts: { selected: ids.length, independent_events: ids.length, eligible_independent_events: valid, additional_events_needed: Math.max(0, 5 - valid) }, can_compose: valid === ids.length && ids.length >= 5, duplicates: [],
      materials: ids.map(id => { const material = fixtureMaterials.find(a => a.id === id)!; return { article_id: id, title: material.title, source_name: material.source_name, code: material.body_status === 'ok' ? 'eligible' : 'missing_body', duplicate_of: null, window_days: 14, date_basis: 'published',
        issues: material.body_status === 'ok' ? [] : [{ code: 'missing_body', message_zh: '尚无完整正文。', action_zh: '请先补齐正文或移除。' }] }; }) };
  }
  if (url.pathname === '/api/admin/studio/review-metrics') return {};
  if (url.pathname === '/api/admin/studio/pitches') return { rows: [{ id: 'pitch-fixture', title: '买家如何核对箱体尺寸？', version: 2, status: 'ready', task_id: null }] };
  if (url.pathname === '/api/admin/studio') return {
    rows: fixtureMaterials,
    total: fixtureMaterials.length, page: 1, stats: homeStats ?? { materials: fixtureMaterials.length, body_ready: fixtureMaterials.length - 1 }, sources: [], tasks: homeTasks,
    generation: homeGeneration,
    ...(homeDelivery ? { delivery: homeDelivery } : {}),
    drafts: homeDrafts,
  };
});

test('original workbench home resumes API drafts and exposes original tools without starting work', async () => {
  const response = await fetch(web.origin + '/admin/workbench');
  assert.equal(response.status, 200);
  const html = await response.text();
  for (const text of ['尺寸指南测试稿', '买家如何核对箱体尺寸？', '新闻材料', '选题与旧页升级', '处理进度', '改写社媒稿', '内容诊断', '模型连接']) assert.ok(html.includes(text), text);
  assert.match(html, /href="\/admin\/studio\/drafts\/draft-fixture"/);
  assert.match(html, /href="\/admin\/studio\/pitch\?id=pitch-fixture"/);
  assert.match(html, /href="\/admin\/studio\/seo-geo"[^>]*>SEO 与 GEO 增长作战台<\/a>/);
  const links = html.match(/<a\b[^>]*>[\s\S]*?<\/a>/g) ?? [];
  const boardTool = links.find(link => link.includes('<strong>SEO 与 GEO 增长作战台</strong>'));
  assert.match(boardTool ?? '', /href="\/admin\/studio\/seo-geo"/);
  assert.deepEqual(writes, []);
});

test('workbench readiness line summarizes pack, actual site, industry sources, delivery mode and model state without writes', async t => {
  t.after(() => {
    homeStats = null;
    homeGeneration = { ready: false, reason: 'Synthetic model unavailable' };
    homeDelivery = undefined;
  });
  const ownedSites = ACTIVE_PACK.slot1Identity.ownedSites;
  const firstSite = ownedSites[0];
  let html = await (await fetch(web.origin + '/admin/workbench')).text();
  assert.match(html, /aria-label="当前工作台就绪状态"/);
  assert.ok(html.includes(`当前包：${ACTIVE_PACK.brandName}（${ACTIVE_PACK.packId}）`));
  if (!firstSite) {
    assert.ok(html.includes('实际站点：未配置'));
    assert.ok(html.includes('未配置正式站点与发布授权'));
    for (const nextHref of ['/admin/studio/pitch', '/admin/sources/new', '/admin/studio?tab=materials']) {
      assert.ok(html.includes(`href="${nextHref}"`), nextHref);
    }
  } else if (productionSite('https://' + firstSite.canonicalHost)) {
    assert.ok(html.includes(`实际站点：${firstSite.ownedDomain}`));
    if (ownedSites[1]) {
      const switched = await (await fetch(web.origin + '/admin/workbench?site=' + ownedSites[1].geoKey)).text();
      assert.ok(switched.includes(`实际站点：${ownedSites[1].ownedDomain}`));
    }
  } else {
    assert.ok(html.includes(`实际站点：${firstSite.ownedDomain}（预部署预览，未授权正式域名）`));
  }
  assert.ok(html.includes('已收正文：5 篇（交付前逐篇核验）'));
  assert.ok(html.includes('交付模式：手工交付'));
  assert.ok(html.includes('模型状态：已暂停'));

  homeStats = { materials: 0, body_ready: 0 };
  homeGeneration = { ready: true, reason: 'Synthetic model ready' };
  homeDelivery = { mode: 'wordpress', wordpressWritesAllowed: true, draftPushAllowed: true, readOnlyRecoveryAllowed: true, message: null };
  html = await (await fetch(web.origin + '/admin/workbench')).text();
  assert.ok(html.includes('已收正文：0 篇'));
  assert.ok(html.includes('交付模式：WordPress 草稿推送'));
  assert.ok(html.includes('模型状态：已就绪'));
  assert.deepEqual(writes, []);
});

test('site sidebar and both Studio rails link to the SEO and GEO board in SSR', async () => {
  const response = await fetch(web.origin + '/');
  assert.equal(response.status, 200);
  const navs = (await response.text()).match(/<nav\b[^>]*>[\s\S]*?<\/nav>/g) ?? [];
  for (const label of ['主导航', '采编与管理', '采编设置']) {
    const nav = navs.find(markup => markup.includes(`aria-label="${label}"`));
    assert.ok(nav, label);
    assert.match(nav, /href="\/admin\/studio\/seo-geo"/, label);
  }
});

before(async () => { web = await startWebServer(api); });
after(() => web.stop());

test('server-rendered navigation shows the current page on desktop and stays folded on mobile', async t => {
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ javaScriptEnabled: false, viewport: { width: 1280, height: 800 } });
  await page.goto(web.origin + '/admin/studio');
  const sidebar = page.getByRole('complementary', { name: '工作台导航', includeHidden: true });
  const current = sidebar.getByRole('link', { name: '新闻材料', exact: true });
  await expect(current).toBeVisible();
  await expect(current).toHaveAttribute('aria-current', 'page');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(sidebar).toBeHidden();
  await expect(page.getByRole('button', { name: '打开工作台导航' })).toBeVisible();
});

test('home resumes an English-only draft, a saved pitch and waiting database tasks', async t => {
  const original = homeDrafts;
  t.after(() => { homeDrafts = original; homeTasks = []; });
  homeDrafts = [{ ...original[0], title_zh: '' }];
  let html = await (await fetch(web.origin + '/admin/workbench')).text();
  assert.match(html, /<h2[^>]*id="resume-title"[^>]*lang="en"[^>]*>Synthetic dimensions guide<\/h2>/);
  homeDrafts = [];
  homeTasks = [{ id: 'task-existing', state: 'waiting' }];
  html = await (await fetch(web.origin + '/admin/workbench')).text();
  assert.match(html, /<h2[^>]*id="resume-title"[^>]*>买家如何核对箱体尺寸？<\/h2>/);
  assert.match(html, /href="\/admin\/studio\/pitch\?id=pitch-fixture"[^>]*>继续买家问题</);
  assert.match(html, /项未完成任务/);
  assert.deepEqual(writes, []);
});

test('editor desk SSR contains real material selection and existing-draft entry without starting work', async () => {
  const response = await fetch(web.origin + '/admin/studio');
  assert.equal(response.status, 200);
  assert.match(response.headers.get('Cache-Control') ?? '', /\bno-store\b/);
  const html = await response.text();
  for (const text of ['新闻材料', '写下买家问题', '稿件', '继续审稿', 'LED cabinet reference']) assert.ok(html.includes(text), text);
  assert.match(html, /href="\/admin\/studio\/drafts\/draft-fixture"/);
  assert.match(html, /role="checkbox"[^>]*aria-label="选择 LED cabinet reference"|aria-label="选择 LED cabinet reference"[^>]*role="checkbox"/);
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
  assert.deepEqual(writes, []);
});

test('draft query changes the one highlighted destination while retaining review links', async () => {
  const response = await fetch(web.origin + '/admin/studio?tab=drafts&status=in_review');
  assert.equal(response.status, 200);
  const html = await response.text();
  const currentLinks = html.match(/<a\b[^>]*aria-current="page"[^>]*>/g) ?? [];
  assert.equal(currentLinks.length, 1);
  assert.match(currentLinks[0], /href="\/admin\/studio\?tab=drafts"/);
  assert.equal((html.match(/aria-current="page"/g) ?? []).length, 1);
  assert.match(html, /href="\/admin\/studio\/drafts\/draft-fixture"/);
  assert.deepEqual(writes, []);
});

for (const width of [1440, 390, 320]) test(`candidate choices expose stored context and keep selection separate from generation at ${width}`, async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
    await visit(page, web.origin + '/admin/studio');
    const material = (id: string) => page.locator('article').filter({ has: page.getByRole('link', { name: fixtureMaterials.find(item => item.id === id)!.title, exact: true }) });
    const screenshot = async (name: string) => {
      const directory = process.env.AIHOT_UI_REVIEW_DIR;
      if (!directory) return;
      mkdirSync(directory, { recursive: true });
      await page.screenshot({ path: path.join(directory, `impeccable-selection-${name}-${width}.png`), fullPage: name === 'context' });
    };
    await expect(material('source-fixture').getByText('Displays & Projects', { exact: true })).toBeVisible();
    await expect(material('source-fixture').getByText('教程说明', { exact: true })).toBeVisible();
    await expect(material('source-fixture').getByText('参考理由：列出安装前需要核对的箱体尺寸和接口条件。', { exact: true })).toBeVisible();
    await expect(material('source-unassessed').getByText('暂无选题建议', { exact: true })).toBeVisible();
    await expect(material('source-unknown').getByText('暂无选题建议', { exact: true })).toBeVisible();
    await expect(page.getByText('unrecognized-category', { exact: true })).toHaveCount(0);
    await expect(material('source-reviewed').getByText('需要核对项目竣工日期。', { exact: true })).toBeVisible();
    await expect(page.getByText('旧的分析理由不应覆盖当前编辑判断。', { exact: true })).toHaveCount(0);
    await expect(material('source-fixture').getByRole('link', { name: '查看原文', exact: true })).toHaveAttribute('href', fixtureMaterials[0].url);
    await expect(material('source-fixture')).toContainText('信源发布：2026-11-08');
    await expect(material('source-fixture')).toContainText('采编核验：');
    await expect(material('source-fixture')).not.toContainText('采编核验：待核');
    await expect(material('source-unassessed')).toContainText('采编核验：待核');
    await screenshot('context');

    const first = page.getByRole('checkbox', { name: '选择 ' + fixtureMaterials[0].title, exact: true });
    await first.focus(); await page.keyboard.press('Space');
    await expect(first).toBeChecked();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toContainText('已选 1 条');
    await page.keyboard.press('Space');
    await expect(first).not.toBeChecked();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toHaveCount(0);
    // The visible label is a selection target; it does not navigate to the material.
    await material('source-fixture').locator('label').filter({ hasText: '选择' }).click();
    await expect(first).toBeChecked();
    for (const item of fixtureMaterials.slice(1, 4)) await page.getByRole('checkbox', { name: '选择 ' + item.title, exact: true }).check();
    await expect(page.getByRole('button', { name: '一键评估并成稿', exact: true })).toBeDisabled();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toContainText('再选 1 条');
    await page.getByRole('button', { name: '选稿设置', exact: true }).click();
    await page.getByLabel('目标页面（选填）', { exact: true }).fill('https://www.chipshow.com/led-guide/');
    await page.getByLabel('内容类型', { exact: true }).fill('采购指南');
    await page.keyboard.press('Escape');
    await page.getByRole('checkbox', { name: '选择 ' + fixtureMaterials[4].title, exact: true }).check();
    await expect(page.getByRole('button', { name: '合成一期短讯', exact: true })).toBeDisabled();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toContainText('初步识别 5 个事件，其中 5 个可用于短讯');
    await screenshot('selected');

    const options = page.getByRole('button', { name: '选稿设置', exact: true });
    await options.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', { name: '所选材料与写作设置', exact: true })).toBeVisible();
    await expect(dialog).toContainText('本次合成一期短讯');
    await expect(dialog.getByLabel('目标页面（选填）', { exact: true })).toHaveCount(0);
    await expect(dialog.getByLabel('内容类型', { exact: true })).toHaveCount(0);
    await expect(dialog.getByRole('button', { name: '另存为 Agent 文件任务', exact: true })).toBeEnabled();
    await expect(dialog.getByText(/直接上线|一键成文并上线/)).toHaveCount(0);
    await screenshot('manual-options');
    await dialog.getByRole('button', { name: '移除 ' + fixtureMaterials[4].title, exact: true }).click();
    await expect(dialog.getByLabel('目标页面（选填）', { exact: true })).toHaveValue('https://www.chipshow.com/led-guide/');
    await expect(dialog.getByLabel('内容类型', { exact: true })).toHaveValue('采购指南');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(options).toBeFocused();
    await expect(first).toBeChecked();
    await page.getByRole('checkbox', { name: '选择 ' + fixtureMaterials[4].title, exact: true }).check();
    await page.getByRole('checkbox', { name: '选择 ' + fixtureMaterials[5].title, exact: true }).check();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toContainText('还缺 1 条完整正文');
    await expect(page.getByRole('button', { name: '补齐所选正文 / 日期', exact: true })).toBeEnabled();
    await screenshot('needs-body');
    if (width === 320) {
      // The final source action must clear the selection bar at the end of the page.
      const lastSource = material('source-missing').getByRole('link', { name: '查看原文', exact: true });
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
      await expect.poll(async () => {
        const link = await lastSource.boundingBox();
        const toolbar = await page.getByRole('region', { name: '已选素材操作' }).boundingBox();
        return !!link && !!toolbar && link.y + link.height <= toolbar.y;
      }).toBe(true);
      await lastSource.click({ trial: true });
      await screenshot('last-material-clear');
    }
    await page.getByRole('button', { name: '清空选择', exact: true }).click();
    await expect(page.getByRole('region', { name: '已选素材操作' })).toHaveCount(0);
    assert.deepEqual(errors, []);
    assert.deepEqual(writes, []);
  } finally { await browser.close(); }
});
