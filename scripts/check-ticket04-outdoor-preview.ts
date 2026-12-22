import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';

const mime: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

async function serveLocal(dir: string) {
  const base = path.resolve(dir);
  const server = createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://127.0.0.1').pathname);
    const target = path.resolve(base, pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, ''));
    if (!target.startsWith(base + path.sep) && target !== base) {
      res.writeHead(403).end();
      return;
    }
    try {
      const body = await readFile(target);
      res.writeHead(200, { 'content-type': mime[path.extname(target).toLowerCase()] ?? 'application/octet-stream' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  return { origin: `http://127.0.0.1:${port}`, close: () => new Promise<void>(resolve => server.close(() => resolve())) };
}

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
  try {
    for (const region of ['us','eu']) {
      const dir = path.join(root,region);
      const local = await serveLocal(dir);
      try {
        for (const [width,js] of [[1280,true],[390,true],[390,false]] as const) {
          const context = await browser.newContext({ viewport: { width, height: 844 }, deviceScaleFactor: 2, javaScriptEnabled: js, acceptDownloads: true });
          const page = await context.newPage();
          try {
            const externalRequests:string[] = [];
            page.on('request',r=>{if (/^https?:/.test(r.url()) && !r.url().startsWith(local.origin + '/')) externalRequests.push(r.url());});
            await page.goto(`${local.origin}/index.html`, { waitUntil: 'networkidle' });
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
            const download = page.waitForEvent('download');
            if (js) {
              await panel.locator('textarea').fill(text);
              await panel.getByRole('button').click();
            } else {
              assert.equal(await panel.locator('label[data-js-notes]').isVisible(), false);
              await panel.getByRole('link').click();
            }
            const saved = await download;
            assert.match(saved.suggestedFilename(),/^high-bright-/);
            const contents = await readFile((await saved.path())!,'utf8');
            assert.match(contents,/variantId = d1-fixed-00c37a74cbda192db27e/);
            if (js) assert.ok(contents.includes(text));
            assert.deepEqual(externalRequests,[]);
            console.log(region,width,'JS',js,'PASS');
          } finally { await context.close(); }
        }
      } finally { await local.close(); }
    }
  } finally { await browser.close(); }
}

