/// <reference lib="dom" />
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';
import { load } from 'cheerio';
import { unzipSync } from 'fflate';
import { chromium } from 'playwright-core';
import { extname } from 'node:path';
import { checkMedia,imageMime } from './supervision/preview-checks.ts';
import { sha256 } from '@aihot/backend/lib/ids';

const {values, positionals} = parseArgs({allowPositionals:true, options:{
  'skip-browser-in-sandbox':{type:'boolean'}, cdp:{type:'string'},
}});
if (positionals.length !== 1) throw Error('Pass the local site draft ZIP, plus --cdp=<host browser URL> or --skip-browser-in-sandbox');
const files = unzipSync(await readFile(positionals[0]));
const $ = load(Buffer.from(files['index.html']));
assert.equal($('meta[name=robots]').attr('content'), 'noindex, nofollow');
assert.equal($('script:not([type="application/ld+json"])').length, 0);
assert.equal($('#project-rfq form').length > 0, true);
const receipt=JSON.parse(Buffer.from(files['receipt.json']).toString());
for (const [name, entry] of Object.entries(receipt.inventory) as [string,{sha256:string;bytes:number}][]) {
  const bytes=Buffer.from(files[name]);
  assert.equal(bytes.length,entry.bytes,name);
  assert.equal(sha256(bytes),entry.sha256,name);
}
for (const img of $('figure img').toArray()) {
  const file = $(img).attr('src');
  assert.ok(file);
  const figure=$(img).closest('figure');
  const mime=checkMedia(file,Buffer.from(files[file]),receipt.inventory[file].sha256);
  if (mime==='image/jpeg') assert.equal(figure.attr('data-jpg-sha256'),receipt.inventory[file].sha256);
  if (mime==='image/svg+xml') assert.ok(figure.text().includes(receipt.inventory[file].sha256));
}
if (values['skip-browser-in-sandbox']) {
  console.log('Static archive passed. Browser pass requires the host CDP connection.');
} else {
  if (!values.cdp) throw Error('Supply --cdp for an existing host browser');
  const server = createServer((req,res) => {
    const file = new URL(req.url!, 'http://localhost').pathname.slice(1);
    if (!Object.hasOwn(files, file)) { res.writeHead(404).end(); return; }
    res.setHeader('Content-Type', file.endsWith('.html') ? 'text/html; charset=utf-8' : imageMime[extname(file)] ?? 'application/octet-stream');
    res.end(files[file]);
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr !== 'string');
    const browser = await chromium.connectOverCDP(values.cdp);
    try {
      for (const javaScriptEnabled of [false,true]) {
        const context = await browser.newContext({viewport:{width:390,height:844}, javaScriptEnabled});
        try {
          const page = await context.newPage();
          const requests: string[] = [];
          page.on('request', r => requests.push(r.url()));
          await page.goto('http://127.0.0.1:'+addr.port+'/index.html');
          assert.equal(await page.locator('h1').textContent(), $('h1').text());
          assert.equal(await page.locator('#direct-answer').isVisible(), true);
          assert.ok(await page.locator('figure img').evaluateAll(images => images.every(img => img instanceof HTMLImageElement && img.naturalWidth > 0)));
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
          await page.getByRole('link', {name:'Request a project clearance review'}).click();
          await page.getByText('Frame drawing available', {exact:true}).click();
          await page.getByRole('button', {name:'Receiving card',exact:true}).click();
          assert.equal(await page.locator('.receipt-option:visible').textContent(), 'Receiving card · Frame drawing available');
          const receipt = new URL(page.url());
          assert.equal(receipt.searchParams.get('questionId'), 'CS-GEO-041');
          assert.equal(receipt.searchParams.get('drawing'), 'available');
          assert.ok(requests.every(url => new URL(url).port === String(addr.port) && !/\.(?:js|glb|gltf)(?:[?#]|$)/i.test(url)));
          console.log(JSON.stringify({viewport:390, javaScriptEnabled, receipt:receipt.pathname+receipt.hash}));
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  } finally { server.close(); }
}
