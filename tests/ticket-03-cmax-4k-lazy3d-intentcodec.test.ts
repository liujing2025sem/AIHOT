import { sha256 } from '@aihot/backend/lib/ids';
import './setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { parseHTML } from 'linkedom';
import { load } from 'cheerio';
import Fastify from 'fastify';
import { cmaxCatalog, planUhd4kWall, resolveCabinetPixelMatrix, evaluateCmaxWall, encodeStudioIntentV1,
  decodeStudioIntentV1, replayCmaxInquiry, type StudioIntentV1 } from '@aihot/contracts/studio-seo-geo';
import { cmaxCatalogClaim, compileCmax4kPack, renderCmax4kPack } from '@aihot/backend/studio/cmax-4k-draft-pack';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { exampleDraft } from './ticket-02-fixture.ts';
import { registerInterlockFixture } from './ticket-interlock-db-fixture.ts';

const cabinet = cmaxCatalog.cabinets[0];
const intent:StudioIntentV1 = {v:1, productId:cabinet.productId,catalogVersion:cmaxCatalog.catalogVersion,draftVersion:2,
  wMm:5120,hMm:2880,market:'US',siteV:120,phases:1,pitchUm:1250,controller:'novastar',fps:60,bitDepth:8,mappingMode:'one_to_one_center_crop'};
const token = (payload:unknown) => Buffer.from(JSON.stringify(payload)).toString('base64url');

test('UHD snap preserves integer pixels and centered excess',() => {
  assert.deepEqual(resolveCabinetPixelMatrix(cabinet,1250),{ok:true,widthPx:512,heightPx:384});
  assert.deepEqual(planUhd4kWall(cabinet,1250),{ok:true,cabinetWidthPx:512,cabinetHeightPx:384,exactColumns:7.5,exactRows:5.625,
    columns:8,rows:6,totalCabinets:48,wallWMm:5120,wallHMm:2880,nativeWidthPx:4096,nativeHeightPx:2304,targetWidthPx:3840,targetHeightPx:2160,
    exactIntegerFit:false,excessWidthPx:256,excessHeightPx:144,cropLeftPx:128,cropRightPx:128,cropTopPx:72,cropBottomPx:72,
    mappingChoices:['one_to_one_center_crop','processor_scale_to_fill']});
  for (const pitch of [1562.5,1875,1900,2600]) {
    const row = {...cabinet,pitchUm:[pitch]};
    assert.deepEqual(planUhd4kWall(row,pitch),{ok:false,gate:'MISSING_DATA'});
    assert.deepEqual(resolveCabinetPixelMatrix({...row,pixelMatrices:[{pitchUm:pitch,wPx:400,hPx:300}]},pitch),{ok:true,widthPx:400,heightPx:300});
  }
});

test('codec accepts only engineering fields and preserves evaluated market supply and gates',() => {
  for (const [market,siteV,phases,hz] of [['US',120,1,60],['US',208,3,60],['US',240,1,60],['US',277,1,60],['EU',230,1,50],['EU',400,3,50]] as const) {
    const config = {...intent,market,siteV,phases};
    const encoded = encodeStudioIntentV1(config), decoded = decodeStudioIntentV1(encoded);
    assert.ok(decoded.ok);
    assert.deepEqual(decoded.intent,config);
    const snapshot = evaluateCmaxWall(config,cmaxCatalog);
    assert.deepEqual(evaluateCmaxWall(decoded.intent,cmaxCatalog),snapshot);
    assert.deepEqual([snapshot.frequencyHz,snapshot.gates,snapshot.submittalAllowed],[hz,['MISSING_DATA'],false]);
    assert.ok(replayCmaxInquiry(encoded).ok);
    assert.deepEqual(replayCmaxInquiry(encoded,'submittal'),{ok:false,errorCode:'SUBMITTAL_BLOCKED_MISSING_DATA'});
  }
  for (const field of ['email','phone','company','name']) {
    const extra = {...intent,[field]:'private'};
    assert.throws(()=>encodeStudioIntentV1(extra));
    assert.equal(decodeStudioIntentV1(token(extra)).ok,false);
  }
  assert.deepEqual(decodeStudioIntentV1(token({...intent,v:2})),{ok:false,reason:'unsupported_v'});
  for (const patch of [{market:'GLOBAL'},{productId:'other'},{controller:'name@example.com'}])
    assert.equal(decodeStudioIntentV1(token({...intent,...patch})).ok,false);
  for (const invalid of ['!','abc','x'.repeat(1801)]) assert.equal(decodeStudioIntentV1(invalid).ok,false);
  for (const [patch,gate] of [[{market:'GLOBAL'},'PROJECT_MARKET_REQUIRED'],[{market:'EU'},'MARKET_VOLTAGE_MISMATCH'],
    [{catalogVersion:'2026q2-123456789abc'},'CATALOG_MISMATCH'],[{pitchUm:1875},'INVALID_OPTION_FOR_DOMAIN'],
    [{hMm:2160},'WALL_DIMENSION_MISMATCH'],[{phases:3},'INVALID_OPTION_FOR_DOMAIN']] as const)
    assert.deepEqual(evaluateCmaxWall({...intent,...patch},cmaxCatalog).gates,[gate]);
});

test('static guide, worksheet, executable browser codec and four concrete channel outputs',async () => {
  const {files,manifest,receipt} = await renderCmax4kPack(2);
  assert.deepEqual(receipt, JSON.parse(files['receipt.json'].toString()));
  assert.deepEqual(receipt.inventory['index.html'],{bytes:files['index.html'].length, sha256:sha256(files['index.html'])});
  const read = (name:string) => files[name].toString();
  const $ = load(read('index.html'));
  assert.ok(files['index.html'].length < 45_000);
  assert.ok(files['assets/stage-loader.js'].length < 6000);
  assert.deepEqual($('script[src]').map((_,el)=>$(el).attr('src')).get(),['assets/stage-loader.js']);
  assert.equal($('script[src][defer],figure svg[width][height]').length,2);
  assert.doesNotMatch(read('index.html')+read('assets/stage-loader.js'),/data:.*?base64|three\.js|\.glb/i);
  assert.match(read('assets/stage-loader.js'),/trigger\.onclick[\s\S]*?import\('\.\/stage-3d\.js'\)/);
  const words = $('#direct-answer').text().trim().split(/\s+/).length;
  assert.ok(words >= 45 && words <= 60,'direct answer: '+words);
  for (const value of ['3840×2160','4096×2304 px','512×384 px','8×6 = 48','5120×2880 mm','+256 px / +144 px','1:1','scale'])
    assert.ok($('table').text().includes(value));
  assert.doesNotMatch($('body').text(),/exact UHD|110V|EN 12966|hemao|mingpu|unishine|aihot/i);
  assert.equal($('a[href="project-rfq.html"]').length,1);
  assert.match(read('project-rfq.html'),/href="project-worksheet.txt" download/);
  const [article,faq] = JSON.parse($('script[type="application/ld+json"]').text())['@graph'];
  assert.equal(article.headline,$('h1').text());
  assert.deepEqual(faq.mainEntity,$('#faq h3').toArray().map(el=>({'@type':'Question',name:$(el).text(),
    acceptedAnswer:{'@type':'Answer',text:$(el).next().text()}})));
  assert.deepEqual(Object.keys(manifest),['web','studio_configurator','linkedin_sales_pdf','video_16x9_9x16']);
  for (const channel of Object.values(manifest)) {
    assert.deepEqual(channel.facts,manifest.web.facts);
    for (const name of channel.files) assert.ok(files[name].length);
  }
  for (const name of ['index.html','project-rfq.html','sales-one-pager.html','linkedin-engineering-post.md','video-storyboard-16x9-9x16.json','intent-config.json'])
    for (const value of ['8×6','48','4096×2304','5120×2880',intent.catalogVersion]) assert.ok(read(name).includes(value),name+' '+value);
  const example = JSON.parse(read('intent-config.json'));
  const encoded = new URL(example.link,'http://localhost').searchParams.get('intent');
  const browser:typeof import('@aihot/contracts/studio-4k-configurator') = await import('data:text/javascript;base64,'+files['assets/intent-engine.js'].toString('base64'));
  assert.deepEqual(browser.replayCmaxInquiry(encoded),replayCmaxInquiry(encoded));
  assert.deepEqual(example.snapshot,evaluateCmaxWall(intent,cmaxCatalog));
  const glb = files['assets/cabinet_640x480_wall.glb'];
  assert.equal(glb.readUInt32LE(8),glb.length);
  assert.equal(glb.toString('ascii',0,4),'glTF');
});

test('deferred loader reuses one stage, submits two instanced draws and retains the diagram without WebGL2',async t => {
  const {files} = await renderCmax4kPack(2);
  const requests:string[] = [], instances:number[] = [];
  const hooks = registerHooks({resolve(specifier,context,next) {
    if (specifier === './stage-3d.js') requests.push(specifier);
    return next(specifier,context);
  }});
  t.after(()=>hooks.deregister());
  t.mock.method(globalThis,'fetch',async (url:URL) => {
    requests.push(url.pathname.split('/').at(-1)!);
    return new Response(new Uint8Array(files['assets/cabinet_640x480_wall.glb']));
  });
  const noop = () => undefined;
  const gl = {createShader:noop,shaderSource:noop,compileShader:noop,getShaderParameter:()=>true,createProgram:noop,
    attachShader:noop,linkProgram:noop,getProgramParameter:()=>true,useProgram:noop,getUniformLocation:noop,
    createBuffer:noop,bindBuffer:noop,bufferData:noop,createVertexArray:noop,bindVertexArray:noop,enableVertexAttribArray:noop,
    vertexAttribPointer:noop,uniform2f:noop,uniform1f:noop,uniform3fv:noop,enable:noop,clearColor:noop,viewport:noop,clear:noop,
    drawElementsInstanced:(_mode:number,_count:number,_type:number,_offset:number,n:number)=>instances.push(n)};
  for (const fallback of [false,true]) {
    requests.length=0; instances.length=0;
    const {document,window} = parseHTML(files['index.html'].toString());
    const globals = {document,location:new URL('http://localhost/index.html'),devicePixelRatio:1,
      ResizeObserver:class { observe() {} },requestAnimationFrame:()=>assert.fail('Unexpected animation frame')};
    const previousGlobals = Object.getOwnPropertyDescriptors(globalThis);
    const canvasPrototype = window.HTMLCanvasElement.prototype;
    const previousCanvas = Object.getOwnPropertyDescriptors(canvasPrototype);
    for (const [name,value] of Object.entries(globals)) Object.defineProperty(globalThis,name,{configurable:true,value});
    try {
      Object.defineProperties(window.HTMLCanvasElement.prototype,{getContext:{configurable:true,value:()=>fallback ? null : gl},
        clientWidth:{configurable:true,value:390},clientHeight:{configurable:true,value:220}});
      await import(new URL('../packages/backend/src/studio/cmax-assets/stage-loader.js?fallback='+fallback,import.meta.url).href);
      assert.deepEqual(requests,[]);
      const trigger = document.querySelector('button')!;
      const click = () => Reflect.apply(trigger.onclick!,trigger,[]);
      await click(); await click(); await click();
      assert.deepEqual(requests,fallback ? ['./stage-3d.js'] : ['./stage-3d.js','cabinet_640x480_wall.glb']);
      assert.deepEqual(instances,fallback ? [] : [48,48]);
      assert.equal(document.querySelectorAll('canvas').length,fallback ? 0 : 1);
      assert.equal(document.getElementById('stage')!.dataset.stageStatus,fallback ? 'static-fallback' : 'ready');
      assert.equal(document.getElementById('config')!.hidden,false);
      assert.ok(document.querySelector('figure svg') && document.querySelector('a[href="project-rfq.html"]'));
    } finally {
      for (const name of Object.keys(globals)) {
        Reflect.deleteProperty(globalThis,name);
        if (Object.hasOwn(previousGlobals,name)) Object.defineProperty(globalThis,name,Reflect.get(previousGlobals,name));
      }
      for (const key of ['getContext','clientWidth','clientHeight']) {
        Reflect.deleteProperty(canvasPrototype,key);
        if (Object.hasOwn(previousCanvas,key)) Object.defineProperty(canvasPrototype,key,Reflect.get(previousCanvas,key));
      }
    }
  }
});

test('PG17 binds Ticket 03 to a reviewed GLOBAL draft and validates local inquiry actions',
  {skip:new URL(process.env.DATABASE_URL!).port === '1' && new URL(process.env.DATABASE_URL!).pathname === '/standalone_test'},async t => {
  t.after(closeDb);
  const original = config.devAdmin;
  const previousMode = process.env.STUDIO_DELIVERY_MODE;
  process.env.STUDIO_DELIVERY_MODE = 'manual';
  t.after(()=>{if(previousMode===undefined) delete process.env.STUDIO_DELIVERY_MODE; else process.env.STUDIO_DELIVERY_MODE=previousMode;});
  config.devAdmin = {displayName:'Local configurator review'};
  t.after(()=>{config.devAdmin=original;});
  t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected external request');});
  assert.match((await sql`SHOW server_version`)[0].server_version,/^17\./);
  const app = Fastify();
  registerAdminStudioSeoGeo(app);
  t.after(()=>app.close());
  const post = (route:string,payload:object) => app.inject({method:'POST',url:'/api/admin/studio/seo-geo/cmax-4k-'+route,payload,headers:{'x-csrf-token':'dev'}});
  const spec = {questionId:'CS-GEO-072',slug:'c-max-a-4k-cabinet-layout',
    title:'How to Plan an Indoor 4K Cabinet Wall',answer:cmaxCatalogClaim,question:'Which cabinet does the drawing use?',
    description:'Compare the UHD source picture with the cabinet matrix and use the installed wall dimensions to request a project layout.',
    lead:'Start with the 512×384 px raster of one indoor cabinet and divide the source dimensions by its pixel width and height. Round each cabinet count up to cover the full picture. Compare the assembled display with the available mounting space, then choose how the processor will map the source to the wall.'};
  const f = await exampleDraft('GLOBAL',undefined,spec);
  await registerInterlockFixture(f);
  const result = await post('pack',f.input);
  assert.equal(result.statusCode,200,result.body);
  assert.equal(result.json().pack.receipt.contentHash,f.pack.contentHash);
  const download = await compileCmax4kPack(sql,f.input);
  assert.ok(download.ok);
  assert.deepEqual(result.json().pack.receipt,JSON.parse(download.pack.files['receipt.json'].toString()));
  assert.deepEqual([result.json().externalWrites,result.json().releaseWritten],[0,false]);
  assert.equal((await post('pack',{...f.input,draftVersion:1})).statusCode,422);
  assert.equal((await post('pack',{...f.input,sku:'unverified'})).statusCode,400);
  const inquiry = await post('inquiry',{intent:encodeStudioIntentV1(intent)});
  assert.equal(inquiry.statusCode,200);
  assert.deepEqual(inquiry.json().snapshot,evaluateCmaxWall(intent,cmaxCatalog));
  assert.equal((await post('inquiry',{intent:encodeStudioIntentV1(intent),action:'submittal'})).json().errorCode,'SUBMITTAL_BLOCKED_MISSING_DATA');
  assert.equal((await post('inquiry',{intent:token({...intent,email:'private'})})).statusCode,422);
  const unverified = await exampleDraft('GLOBAL',undefined,{...spec,additionalClaims:['The SKU weighs 12 kg.']});
  await sql`UPDATE studio_drafts SET document=${JSON.stringify(unverified.draft)}::text::jsonb WHERE id=${f.input.draftId}`;
  await sql`UPDATE interlock_artifacts SET content_hash=${unverified.pack.contentHash} WHERE id=${f.review.artifactId}`;
  const rejected = await post('pack',f.input);
  assert.equal(rejected.statusCode,422);
  assert.equal(rejected.json().errorCode,'UNVERIFIED_SKU_CLAIM');
});

