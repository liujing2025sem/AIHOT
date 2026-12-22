import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { createServer } from 'vite';
import {
  CHIPSHOW_CRM_WIN_BASELINE, GscPageClickObservationSchema, PublishedGeoOutcomeSchema,
  latestPlatformCitationStatus, summarizeGeoOutcomes, type GeoOutcomesPanel, type ReconciledGeoOutcome,
} from '@aihot/contracts/studio-seo-geo';

export const registration = {
  id:'history-v1', draftId:'history-front-service', draftVersion:1, site:'global', origin:'isolated_fixture',
  publishedUrl:'https://www.chipshow.com/guides/front-service-clearance-history/', publishedAt:'2026-10-28',
} as const;
export const window = {windowStart:'2026-11-01',windowEnd:'2026-11-30'};
export const observation = GscPageClickObservationSchema.parse({
  ...window, id:'gsc-nov-page', origin:registration.origin, site:registration.site, canonicalUrl:registration.publishedUrl,
  clicks:12, timezone:'UTC', granularity:'page_total', sourceSystem:'gsc', sourceBatch:'gsc-nov-pages.csv',
  property:'sc-domain:chipshow.com', observedAt:'2026-12-01',
});
export const citation = {
  id:'citation-clearance', origin:registration.origin, platform:'chatgpt', status:'cited', checkedAt:'2026-11-25',
  query:'How much front service clearance does this cabinet need?', citedUrl:registration.publishedUrl, sampleCount:1,
} as const;
export const confirmation = {
  ...window, confirmationId:'crm-clearance-a', inquiryCoverage:'covered', count:1, channelEventType:'sales_confirmed_crm_qualified',
} as const;

function snapshot(confirmed:boolean): GeoOutcomesPanel {
  const item: ReconciledGeoOutcome = {
    ...PublishedGeoOutcomeSchema.parse(registration), citations:[citation], platformStatus:latestPlatformCitationStatus([citation]),
    publicationState:'draft_unreleased', latestApprovedDraftVersion:null, needsRepublishSync:false,
    draftTitleEn:'Front service clearance', draftTitleZh:'前维护空间核查',
    googleOrganicClicks:observation.clicks, clickObservation:observation, versionAttribution:'single_version',
    qualifiedInquiriesCount:confirmed ? confirmation.count : null, inquiryCoverage:confirmed ? 'covered' : 'unmeasured',
    confirmationIds:confirmed ? [confirmation.confirmationId] : [],
  };
  return {origin:registration.origin, window, availableWindows:[window], outcomes:[item],
    summary:summarizeGeoOutcomes([item]), crmBaseline:CHIPSHOW_CRM_WIN_BASELINE};
}

async function exportPreview() {
  const out = resolve('.data/Ticket-09-Outcomes');
  const assets = resolve('apps/web/build/client/assets');
  const styles = (await readdir(assets)).filter(name => /^root-.*\.css$/.test(name));
  if (styles.length !== 1) throw new Error('Build @aihot/web first to load the current panel stylesheet');
  const css = await readFile(resolve(assets,styles[0]),'utf8');
  const vite = await createServer({configFile:false, root:resolve('apps/web'), server:{middlewareMode:true, hmr:false},
    appType:'custom', optimizeDeps:{noDiscovery:true}, resolve:{preserveSymlinks:true, tsconfigPaths:true}});
  try {
    const {GeoOutcomesPanel:Panel} = await vite.ssrLoadModule('/app/features/admin/geo-outcomes-panel.tsx');
    const before = snapshot(false), after = snapshot(true);
    function render(panel:GeoOutcomesPanel) {
      return renderToStaticMarkup(createElement(MemoryRouter,{}, createElement(Panel,{
        panel, draftOptions:[], command:{busy:false, run:() => { throw new Error('Read-only offline preview'); }},
      })));
    }
    const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<title>页面成效核查 · Chipshow Studio</title><style>${css}</style></head><body>
<main class="admin-page mx-auto max-w-6xl space-y-8 px-4 py-6"><h1 class="text-2xl font-semibold">页面成效核查</h1>
<section><h2 class="mb-3 text-xl">销售确认前</h2>${render(before)}</section>
<section><h2 class="mb-3 text-xl">销售确认后</h2>${render(after)}</section></main></body></html>`;
    await mkdir(out,{recursive:true});
    await writeFile(resolve(out,'outcomes-before-after.html'),html);
    await writeFile(resolve(out,'outcomes-snapshot.json'),JSON.stringify({before,after},null,2)+'\n');
  } finally {
    await vite.close();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const {values} = parseArgs({options:{cdp:{type:'string'}, 'skip-browser-in-sandbox':{type:'boolean'}}});
  await exportPreview();
  if (values.cdp && !values['skip-browser-in-sandbox']) {
    const endpoint = z.url({protocol:/^http$/,hostname:/^(localhost|127\.0\.0\.1)$/}).parse(values.cdp);
    const {chromium} = await import('playwright-core');
    const browser = await chromium.connectOverCDP(endpoint);
    try {
      const [context] = browser.contexts();
      assert.ok(context,'Host Chrome has no debugging context');
      const page = await context.newPage();
      await page.route(/^https?:/,route => route.abort());
      const root = resolve('.data/Ticket-09-Outcomes');
      for (const [width,height] of [[390,844],[1440,900]]) {
        await page.setViewportSize({width,height});
        await page.goto(pathToFileURL(resolve(root,'outcomes-before-after.html')).href);
        assert.equal(await page.getByText('销售核准有效询盘：未测',{exact:true}).count(),1);
        assert.equal(await page.getByText('销售核准有效询盘：1 条',{exact:true}).count(),1);
        assert.equal(await page.locator('article').count(),2);
        assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.screenshot({path:resolve(root,`preview-${width}x${height}.png`)});
        await page.locator('details').evaluateAll(elements => elements.forEach(el => el.setAttribute('open','')));
        assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth), 'expanded panel overflows at '+width);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
}
