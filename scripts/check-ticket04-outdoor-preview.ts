import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

const {values} = parseArgs({options:{'skip-browser-in-sandbox':{type:'boolean'},'cdp-port':{type:'string'}}});
const root = path.resolve(import.meta.dirname,'../.data/Ticket-04-Outdoor-CSlim');
for (const region of ['us','eu']) {
  const doc = await readFile(path.join(root,region,'index.html'),'utf8');
  assert.match(doc,/id="direct-answer"/);
  assert.match(doc,/href="project-rfq.html#high-bright"/);
}
if (!values['skip-browser-in-sandbox']) {
  const port = values['cdp-port'] ?? '9235';
  assert.match(port,/^\d{1,5}$/);
  const browser = await chromium.connectOverCDP('http://127.0.0.1:'+port);
  for (const region of ['us','eu']) {
    const dir = path.join(root,region);
    for (const [width,js] of [[1280,true],[390,true],[390,false]] as const) {
      const context = browser.contexts()[0];
      const page = await context.newPage();
      try {
        const session = await context.newCDPSession(page);
        await session.send('Emulation.setDeviceMetricsOverride',{width,height:844,deviceScaleFactor:2,mobile:false});
        await session.send('Emulation.setScriptExecutionDisabled',{value:!js});
        const httpRequests:string[] = [];
        page.on('request',r=>{if (/^https?:/.test(r.url())) httpRequests.push(r.url());});
        await page.goto(pathToFileURL(path.join(dir,'index.html')).href);
        assert.equal(await page.locator('h1').count(),1);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
        if (js) await page.screenshot({path:path.join(dir,'preview-'+width+'@2x.png')});
        await page.getByLabel('High-bright',{exact:true}).check();
        const choice = page.locator('.choice:visible');
        assert.match(await choice.innerText(),/Engineering must check/);
        await choice.getByRole('link').click();
        const panel = page.locator('section:target');
        assert.ok(await panel.isVisible());
        assert.match(await panel.innerText(),new RegExp('siteKey = '+region.toUpperCase()));
        assert.match(await panel.innerText(),/psuReviewRequired = true/);
        const text = 'Site drawing and operating schedule attached';
        await panel.locator('textarea').fill(text);
        const download = page.waitForEvent('download');
        if (js) await panel.getByRole('button').click();
        else await panel.getByRole('link').click();
        const saved = await download;
        assert.match(saved.suggestedFilename(),/^high-bright-/);
        const contents = await readFile((await saved.path())!,'utf8');
        assert.match(contents,/variantId = d1-fixed-00c37a74cbda192db27e/);
        if (js) assert.ok(contents.includes(text));
        assert.deepEqual(httpRequests,[]);
        console.log(region,width,'JS',js,'PASS');
      } finally { await page.close(); }
    }
  }
  await browser.close();
}

