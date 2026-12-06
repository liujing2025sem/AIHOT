import './setup.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import Fastify from 'fastify';
import { load } from 'cheerio';
import sharp from 'sharp';
import { unzipSync } from 'fflate';
import { resolveCabinetPixelMatrix, marketSupply } from '@aihot/contracts/studio-4k-configurator';
import { outdoorCatalog, evaluateOutdoorBrightnessOption, diffOutdoorDependencies, evaluateTcoDependencyGraph,
  outdoorDependencies } from '@aihot/contracts/studio-outdoor-eval';
import { config } from '@aihot/backend/config';
import { closeDb, sql } from '@aihot/backend/db';
import { outdoorCatalogClaim, renderOutdoorCslimPack } from '@aihot/backend/studio/outdoor-cslim-draft-pack';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { exampleDraft } from './ticket-02-fixture.ts';
import { registerInterlockFixture } from './ticket-interlock-db-fixture.ts';

const [high,normal,other,traffic] = outdoorCatalog.cabinets;
const input = {market:'EU',siteV:230,phases:1,lamp:'high-bright',variantId:high.id} as const;
const power = {known:true,value:400,sourceRef:'bench record A'} as const;
const tarif = {market:'EU',currency:'EUR',ratePerKwh:0.28,billingBasis:'Annual cabinet energy',
  operatingHoursPerDay:12,daysPerYear:365,sourceRef:'Example site bill',verifiedDate:'2026-12-01',ttlDays:5} as const;
const prev = {market:'EU',variantId:high.id,tariffSample:tarif,avgPowerW:power,asOf:'2026-12-06'} as const;
const next = {...prev,tariffSample:{...tarif,ratePerKwh:0.34}};
const amount = /(?:[$€]\s*\d|\b(?:USD|EUR)\s+\d+[.,]\d{2})/;

test('four distinct catalog identities and scoped engineering decisions', () => {
  assert.deepEqual(outdoorCatalog.cabinets.map(c=>c.id),['d1-fixed-00c37a74cbda192db27e','d1-fixed-9fdc632db85782bbc752',
    'd1-fixed-88e7592d0843ca7dc45a','d1-traffic-5234a4ee9f5307db3cab']);
  assert.deepEqual(evaluateOutdoorBrightnessOption({...input,variantId:traffic.id}).gates,['INVALID_OPTION_FOR_DOMAIN']);
  assert.deepEqual(resolveCabinetPixelMatrix(high,6670),{ok:false,gate:'MISSING_DATA'});
  const sign = {...input,catalogVersion:outdoorCatalog.catalogVersion,signedRecordId:'Engineer approval A'};
  for (const variant of [normal,other]) {
    const std = evaluateOutdoorBrightnessOption({...input,variantId:variant.id,lamp:'std'});
    assert.ok(std.ok);
    assert.deepEqual([std.psuReviewRequired,std.formalPowerOrQuoteAllowed,std.gaps.pixelMatrix],[false,false,'MISSING_DATA']);
    assert.equal(evaluateOutdoorBrightnessOption({...input,variantId:variant.id,lamp:'std',avgPowerW:power}).formalPowerOrQuoteAllowed,true);
    const component = evaluateOutdoorBrightnessOption({...input,variantId:variant.id,avgPowerW:power},{...sign,variantId:variant.id});
    assert.ok(component.ok);
    assert.deepEqual([component.option.evidenceIdentity,component.psuReviewRequired,component.formalPowerOrQuoteAllowed],['UPSTREAM_SUPPLIER_REF',true,false]);
  }
  const unsigned = evaluateOutdoorBrightnessOption({...input,avgPowerW:power});
  assert.ok(unsigned.ok);
  assert.deepEqual(unsigned.option.nitsRange,[10000,11000]);
  assert.ok(unsigned.psuReviewRequired && unsigned.psuReviewReason && unsigned.gates.includes('PSU_ENGINEERING_REVIEW'));
  assert.ok(unsigned.inquiryCaptureAllowed && !unsigned.formalPowerOrQuoteAllowed);
  assert.ok(evaluateOutdoorBrightnessOption({...input,avgPowerW:power},sign).formalPowerOrQuoteAllowed);
  assert.equal(evaluateOutdoorBrightnessOption({...input,avgPowerW:power},{...sign,siteV:400}).formalPowerOrQuoteAllowed,false);
  for (const market of ['US','EU'] as const) {
    for (const siteV of marketSupply[market].volts) {
      const selected = evaluateOutdoorBrightnessOption({...input,market,siteV,phases:siteV===400?3:1});
      assert.ok(selected.ok);
      assert.equal(selected.frequencyHz,marketSupply[market].hz);
    }
    for (const siteV of [110,...marketSupply[market==='US'?'EU':'US'].volts])
      assert.deepEqual(evaluateOutdoorBrightnessOption({...input,market,siteV}).gates,['MARKET_VOLTAGE_MISMATCH']);
  }
});

test('tariff revisions and expiry invalidate only the four energy-dependent artifacts', () => {
  assert.equal(evaluateTcoDependencyGraph(prev).tcoAmount,490.56);
  assert.equal(evaluateTcoDependencyGraph(next).tcoAmount,595.68);
  for (const patch of [{asOf:'2026-12-07'},{asOf:'2026-11-30'},{avgPowerW:{known:false} as const},{tariffSample:null}]) {
    const graph = evaluateTcoDependencyGraph({...prev,...patch});
    assert.deepEqual([graph.tcoAmount,graph.currencyAmountHidden],[null,true]);
  }
  for (const revision of [next,{...prev,asOf:'2026-12-07'},{...prev,avgPowerW:{...power,sourceRef:'retested'}}]) {
    const {artifacts,before,after} = diffOutdoorDependencies(prev,revision);
    assert.match(before.geometryHash,/^[a-f0-9]{64}$/);
    assert.equal(before.geometryHash,after.geometryHash);
    assert.notEqual(before.tcoTariffHash,after.tcoTariffHash);
    assert.deepEqual(artifacts.filter(a=>a.status==='INVALIDATED').map(a=>a.artifactId),
      ['tco_chart_r2','sales_card_pdf','video_tco_captions','body_tco_numbers']);
    const valid = artifacts.filter(a=>a.status==='UNCHANGED_VALID');
    assert.deepEqual(valid.map(a=>a.artifactId),['geometry_r5','rear_sealing_r4']);
    assert.ok(valid.every(a=>a.version===a.previousVersion));
  }
  assert.ok(diffOutdoorDependencies(prev,{...prev,asOf:'2026-12-02'}).artifacts.every(a=>a.status==='UNCHANGED_VALID'));
  assert.equal(outdoorDependencies.safeParse({...prev,market:'US'}).success,false);
  assert.equal(outdoorDependencies.safeParse({...prev,tariffSample:{...tarif,currency:'USD'}}).success,false);
  assert.equal(outdoorDependencies.safeParse({...prev,tariffSample:{...tarif,verifiedDate:'2026-02-30'}}).success,false);
});

test('each market owns its copy, figures, CTA and local inquiry with JS disabled',async t => {
  const fetchSpy = t.mock.method(globalThis,'fetch',()=>assert.fail('external fetch'));
  for (const market of ['EU','US'] as const) {
    const {files,manifest,receipt,archive} = await renderOutdoorCslimPack(market,3);
    const zip = unzipSync(archive);
    for (const [name,data] of Object.entries(files)) {
      assert.deepEqual(Buffer.from(zip[name]),data);
      if (/\.png$/.test(name)) continue;
      assert.doesNotMatch(data.toString(),market==='EU' ? /UL\s*48|NFPA\s*70|120\s*V|60\s*Hz/i : /\bCE\b|EN\s*55032|IEC\s*60364|230\s*V|50\s*Hz/i);
      assert.doesNotMatch(data.toString(),/EN\s*12966|110\s*V|144\s*[×x]\s*144|in stock|csm-sitemap/i);
    }
    assert.doesNotMatch(files['index.html'].toString(),amount);
    const $ = load(files['index.html'].toString()), rfq = load(files['project-rfq.html'].toString());
    const words = $('#direct-answer').text().trim().split(/\s+/).length;
    assert.ok(words>=45 && words<=60,String(words));
    assert.equal($('link[rel=canonical]').attr('href'),receipt.canonicalUrl);
    assert.match($('table').text(),/6,000–7,000 nit.*10,000–11,000 nit.*PSU engineering review required/);
    assert.match($('.eng-spec-note').text(),market==='EU' ? /IEC 60364.*EUR/ : /NFPA 70.*USD/);
    for (const o of manifest.studio_configurator.options) {
      const link = $('.choice a').toArray().map(a=>$(a).attr('href')).find(h=>h?.endsWith('#'+o.lamp));
      assert.equal(link,'project-rfq.html#'+o.lamp);
      const panel = rfq('#'+o.lamp), file = panel.find('a[download]').attr('href')!;
      for (const [key,value] of Object.entries(o)) assert.ok(files[file].toString().includes(key+' = '+value));
      assert.ok(receipt.preflight.every(p=>p.gaps.pixelMatrix==='MISSING_DATA'));
    }
    const {data,info} = await sharp(files['rear-sealing-r4.svg']).removeAlpha().raw().toBuffer({resolveWithObject:true});
    for (const {x,y,hex,lStar} of manifest.web.tonalSamples) {
      const at = (y*info.width+x)*info.channels, rgb = data.subarray(at,at+3);
      assert.equal('#'+rgb.toString('hex'),hex);
      const luminance = [...rgb].reduce((sum,n,i)=>sum+Math.pow((n/255+0.055)/1.055,2.4)*[0.2126,0.7152,0.0722][i],0);
      assert.equal(Number((116*Math.cbrt(luminance)-16).toFixed(2)),lStar);
    }
    assert.match(files['rear-sealing-r4.svg'].toString(),/data-evidence-kind="schematic"/);
    assert.equal(manifest.web.liveSprayTest,'NEED_SPRAY_FOOTAGE');
    assert.deepEqual(Object.keys(manifest),['web','studio_configurator','linkedin_sales_pdf','video_16x9_9x16']);
    for (const channel of Object.values(manifest)) for (const name of channel.files) assert.ok(files[name].length);
  }
  for (const [asOf,valid] of [['2026-12-06',true],['2026-12-07',false]] as const) {
    const pack = await renderOutdoorCslimPack('EU',1,undefined,undefined,{avgPowerW:power,tariffSample:tarif,asOf});
    assert.equal(pack.files['index.html'].toString().includes('EUR 490.56'),valid);
  }
  assert.equal(fetchSpy.mock.callCount(),0);
});

test('PG17 compiles two independently reviewed work items without release or network writes',
  {skip:process.env.DATABASE_URL?.endsWith(':1/standalone_test')},async t => {
  t.after(closeDb);
  const admin = config.devAdmin;
  config.devAdmin = {displayName:'Local outdoor review'};
  t.after(()=>{config.devAdmin=admin;});
  const fetchSpy = t.mock.method(globalThis,'fetch',()=>assert.fail('External fetch'));
  assert.match((await sql`SHOW server_version`)[0].server_version,/^17\./);
  const app = Fastify();
  registerAdminStudioSeoGeo(app);
  t.after(()=>app.close());
  const post = (route:string,payload:object) => app.inject({method:'POST',url:'/api/admin/studio/seo-geo/outdoor-cslim-'+route,payload,headers:{'x-csrf-token':'dev'}});
  for (const market of ['US','EU'] as const) {
    const f = await exampleDraft(market,undefined,{questionId:'CS-GEO-051-'+market,slug:'c-slim-outdoor-brightness',
      description:'Compare standard and high-bright cabinets for outdoor signs. Request a dated C-Slim local warehouse inventory record for the exact cabinet revision.',
      title:'How to Select Outdoor Display Brightness',answer:outdoorCatalogClaim,question:'Which cabinet options are available for evaluation?'});
    await registerInterlockFixture(f);
    const result = await post('pack',{market,...f.input});
    assert.equal(result.statusCode,200,result.body);
    const {pack,externalWrites,releaseWritten}=result.json();
    assert.deepEqual([pack.receipt.questionId,pack.receipt.contentHash,pack.receipt.ownerSite,externalWrites,releaseWritten],
      [f.review.questionId,f.pack.contentHash,market,0,false]);
    assert.equal((await post('pack',{...f.input,market:market==='EU'?'US':'EU'})).statusCode,422);
    assert.equal((await post('pack',{...f.input,draftVersion:1})).statusCode,422);
  }
  assert.equal((await post('pack',{market:'GLOBAL'})).json().status,'HOLD_REGIONAL_SPLIT');
  assert.equal((await post('pack',{market:'EU'})).statusCode,400);
  assert.deepEqual((await post('tco-diff',{prev,next})).json(),{...diffOutdoorDependencies(prev,next),externalWrites:0,releaseWritten:false});
  assert.equal((await sql`SELECT count(*)::integer AS n FROM interlock_releases`)[0].n,0);
  assert.equal(fetchSpy.mock.callCount(),0);
});

