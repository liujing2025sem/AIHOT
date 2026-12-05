import assert from 'node:assert/strict';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { site } from '@aihot/contracts/studio-interlock';
import { zipLocalSiteDraftPack } from '@aihot/backend/studio/studio-manual-package';
import { exampleDraft } from '../tests/ticket-02-fixture.ts';

const {values} = parseArgs({options:{cdp:{type:'string'}, 'skip-browser-in-sandbox':{type:'boolean'}}});
const root = path.resolve(import.meta.dirname, '../.data/Ticket-02-ThreeSite');
for (const target of site.options) {
  const {pack} = await exampleDraft(target);
  const archive = zipLocalSiteDraftPack(pack);
  const folder = path.join(root, target.toLowerCase());
  await mkdir(path.join(folder, 'figures'), {recursive:true});
  for (const [file, bytes] of Object.entries(unzipSync(archive))) await writeFile(path.join(folder, file), bytes);
  await writeFile(path.join(folder, 'draft.zip'), archive);
  console.log(target, pack.questionId, path.join(folder, 'index.html'));
}

// A host can attach with --cdp=http://127.0.0.1:9222. The default export never starts a browser.
if (values.cdp && !values['skip-browser-in-sandbox']) {
  const endpoint = z.httpUrl({hostname:/^(?:127\.0\.0\.1|localhost)$/}).parse(values.cdp);
  const {chromium} = await import('playwright-core');
  const browser = await chromium.connectOverCDP(endpoint);
  try {
    const context = await browser.newContext({javaScriptEnabled:false, offline:true});
    const page = await context.newPage();
    for (const target of site.options) {
      const folder = path.join(root,target.toLowerCase());
      for (const [width,height] of [[1440,900],[390,844]]) {
        await page.setViewportSize({width,height});
        await page.goto(pathToFileURL(path.join(folder,'index.html')).href);
        assert.ok(await page.locator('#direct-answer').isVisible());
        assert.ok(await page.locator('html').evaluate(el => el.scrollWidth <= el.clientWidth));
        await page.screenshot({path:path.join(folder,'preview-'+width+'x'+height+'.png')});
        await page.locator('#project-rfq a').click();
        assert.equal(new URL(page.url()).searchParams.get('siteKey'),target);
        assert.ok(await page.locator('main h1').isVisible());
      }
    }
    await context.close();
  } finally {
    await browser.close();
  }
}
