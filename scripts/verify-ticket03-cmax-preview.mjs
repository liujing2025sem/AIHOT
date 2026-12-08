import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile,writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { load } from 'cheerio';
import { coldRequests,checkMedia,imageMime } from './supervision/preview-checks.ts';
import { chromium } from 'playwright-core';

const {values} = parseArgs({options:{root:{type:'string'},cdp:{type:'string'},serve:{type:'boolean'},'skip-browser-in-sandbox':{type:'boolean'}}});
const root = path.resolve(values.root ?? path.join(import.meta.dirname,'../.data/Ticket-03-CMAX-4K'));
const receipt = JSON.parse(await readFile(path.join(root,'receipt.json'),'utf8'));
const index = await readFile(path.join(root,'index.html'),'utf8');
assert.ok(Buffer.byteLength(index)<45000);
const $=load(index);
const images=$('img[src]').map((_,img)=>$(img).attr('src')).get();
for (const name of images) {
  checkMedia(name,await readFile(path.join(root,name)),receipt.inventory[name].sha256);
}
if (values['skip-browser-in-sandbox']) {
  console.log('Static entry size verified.');
  process.exit(0);
}
const mime = {...imageMime,'.html':'text/html; charset=utf-8','.js':'text/javascript','.glb':'model/gltf-binary','.json':'application/json','.txt':'text/plain'};
const server = createServer(async (req,res) => {
  const name = new URL(req.url,'http://localhost').pathname.slice(1);
  if (req.method !== 'GET') {res.writeHead(405).end(); return;}
  if (name === 'baseline.html') {res.writeHead(200,{'Content-Type':mime['.html'],'Cache-Control':'no-store'}).end(index.replace('<script defer src="assets/stage-loader.js"></script>','')); return;}
  if (!Object.hasOwn(receipt.inventory,name)) {res.writeHead(404).end(); return;}
  res.writeHead(200,{'Content-Type':mime[path.extname(name)],'Cache-Control':'no-store'}).end(await readFile(path.join(root,name)));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:'+server.address().port+'/';
const viewport = {width:390,height:844};
const results = {viewport,cache:'fresh contexts, no-store',network:'loopback, unthrottled',lcpMs:{baseline:[],guide:[]}};
if (values.serve) {
  console.log(base+'index.html');
  await new Promise(resolve=>server.on('close',resolve));
  process.exit(0);
}
try {
  const endpoint = new URL(values.cdp);
  assert.ok(endpoint.protocol === 'http:' && ['localhost','127.0.0.1'].includes(endpoint.hostname),'Pass the existing host Chrome loopback CDP endpoint');
  const browser = await chromium.connectOverCDP(endpoint.href);
  try {
    const noJs = await browser.newContext({viewport,javaScriptEnabled:false});
    const staticPage = await noJs.newPage();
    await staticPage.goto(base+'index.html');
    for (const selector of ['#direct-answer','figure svg','table','#faq','a[href="project-rfq.html"]'])
      assert.ok(await staticPage.locator(selector).isVisible());
    assert.ok(await staticPage.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await Promise.all([staticPage.waitForURL(/project-rfq\.html$/), staticPage.locator('a[href="project-rfq.html"]').click()]);
    assert.ok(await staticPage.locator('a[href="project-worksheet.txt"]').isVisible());
    assert.ok((await staticPage.locator('body').innerText()).includes('Save project inquiry worksheet'));
    await noJs.close();

    for (let run=0;run<3;run++) for (const [kind,name] of [['baseline','baseline.html'],['guide','index.html']]) {
      const ctx = await browser.newContext({viewport,isMobile:true,deviceScaleFactor:2});
      const page = await ctx.newPage(), requests=[];
      page.on('request',r=>requests.push(r.url()));
      await page.addInitScript(()=>new PerformanceObserver(list=>{
        document.documentElement.dataset.lcp = String(list.getEntries().at(-1).startTime);
      }).observe({type:'largest-contentful-paint',buffered:true}));
      await page.goto(base+name);
      await page.waitForFunction(()=>Number(document.documentElement.dataset.lcp)>0,{},{polling:50});
      await page.waitForTimeout(300);
      results.lcpMs[kind].push(Number(await page.locator('html').getAttribute('data-lcp')));
      coldRequests(requests.map(u=>u.startsWith(base)?u.slice(base.length):u),name,images);
      assert.ok(await page.locator('img').evaluateAll(imgs=>imgs.every(img=>img.naturalWidth>0)));
      assert.ok(await page.locator('html').evaluate(el=>el.scrollWidth<=el.clientWidth));
      await ctx.close();
    }
    for (const fallback of [false,true]) {
      const ctx = await browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
      const page = await ctx.newPage(), requests=[];
      page.on('request',r=>requests.push(r.url()));
      await page.addInitScript(fallback=>{
        const stats = window.stageProbe={raf:0,draws:0,peak:0,instances:[]};
        const raf = window.requestAnimationFrame.bind(window);
        window.requestAnimationFrame = fn=>{ stats.raf++; return raf(fn); };
        if (fallback) {
          const original = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext=function(type,...args){return type==='webgl2'?null:original.call(this,type,...args);};
          return;
        }
        const proto = WebGL2RenderingContext.prototype;
        const clear=proto.clear, draw=proto.drawElementsInstanced;
        proto.clear=function(...args){stats.draws=0;return clear.apply(this,args);};
        proto.drawElementsInstanced=function(...args){stats.peak=Math.max(stats.peak,++stats.draws);stats.instances.push(args[4]);return draw.apply(this,args);};
      },fallback);
      await page.goto(base+'index.html');
      const trigger = page.locator('[data-stage-trigger]');
      coldRequests(requests.map(u=>u.startsWith(base)?u.slice(base.length):u),'index.html',images);
      await trigger.click();
      await page.waitForSelector('[data-stage-status="'+(fallback?'static-fallback':'ready')+'"]',{timeout:10000});
      await trigger.click(); await trigger.click();
      const canvases=await page.locator('canvas').count();
      assert.equal(canvases,fallback?0:1);
      assert.equal(requests.filter(u=>u.endsWith('stage-3d.js')).length,1);
      assert.equal(requests.filter(u=>u.endsWith('.glb')).length,fallback?0:1);
      if (!fallback) {
        await page.locator('canvas').press('ArrowRight');
        await page.waitForTimeout(150);
        const before=await page.evaluate(()=>window.stageProbe.raf);
        await page.waitForTimeout(600);
        const stats=await page.evaluate(()=>window.stageProbe);
        assert.ok(stats.instances.length && stats.instances.every(n=>n===48));
        assert.ok(stats.peak<=12);
        assert.equal(stats.raf-before,0);
        Object.assign(results,{canvases,instances:48,drawCallsPerFrame:stats.peak,idleRaf:stats.raf-before});
      }
      await page.selectOption('#market','EU');
      await page.selectOption('#siteV','400');
      await page.selectOption('#mapping','processor_scale_to_fill');
      await page.click('#copy');
      const copied = await page.evaluate(()=>navigator.clipboard.readText());
      assert.equal(copied,await page.locator('#send').getAttribute('href'));
      await page.click('#send');
      await page.waitForFunction(()=>document.querySelector('#notice').textContent.includes('EU · 400 V'));
      const text=await page.locator('#notice').textContent();
      for (const match of ['8×6 = 48','4096×2304','50 Hz','2026q2-f85bf032dee4','draft '+receipt.draftVersion,'Blocked (MISSING_DATA']) assert.ok(text.includes(match),text);
      assert.equal(await page.locator('#mapping').inputValue(),'processor_scale_to_fill');
      await page.fill('#requirement','Confirm mounting space on drawing A.');
      const download = page.waitForEvent('download');
      await page.click('#save');
      const saved=JSON.parse(await readFile(await (await download).path(),'utf8'));
      assert.equal(saved.requirement,'Confirm mounting space on drawing A.');
      assert.ok(!page.url().includes('mounting'));
      assert.equal(saved.snapshot.layout.totalCabinets,48);
      await ctx.close();
    }
    const median = samples=>[...samples].sort((a,b)=>a-b)[1];
    results.guideMedianMs=median(results.lcpMs.guide);
    results.baselineMedianMs=median(results.lcpMs.baseline);
    Object.assign(results,{cold3dRequests:0,overflowPx:0,staticFallback:true,inquiryReplay:true});
    await writeFile(path.join(root,'browser-verification.json'),JSON.stringify(results,null,2));
    console.log(JSON.stringify(results));
    assert.ok(results.guideMedianMs<=2500 && results.guideMedianMs-results.baselineMedianMs<=200,'Mobile cold LCP budget');
  } finally {await browser.close();}
} finally {server.close();}
