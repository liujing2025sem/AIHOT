import './setup.ts';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import Fastify from 'fastify';
import { load } from 'cheerio';
import { strFromU8, unzipSync } from 'fflate';
import { site, localDraftPackResult, type LocalizedPage, type ThreeSiteRequests } from '@aihot/contracts/studio-interlock';
import { closeDb, sql } from '@aihot/backend/db';
import { hygieneFailures } from '@aihot/backend/geo-gate/hygiene';
import { config } from '@aihot/backend/config';
import { zipDraftFiles } from '@aihot/backend/studio/draft-pack-assembler';
import { syncTopicBridge322 } from '@aihot/backend/kb-ingest/topic-bridge';
import { dryRunThreeSitePreflight } from '@aihot/backend/interlock/release';
import { checkSiteRouting, validateReciprocalHreflang } from '@aihot/backend/interlock/three-site-routing';
import { sha256 } from '@aihot/backend/lib/ids';
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { exampleDraft, examples, guideUrl } from './ticket-02-fixture.ts';
import { registerInterlockFixture as register } from './ticket-interlock-db-fixture.ts';

after(closeDb);

test('three independent PG17 drafts, reviewed ZIPs, RFQs and routing failures', async t => {
  const fetchSpy = t.mock.method(globalThis, 'fetch', () => { throw Error('Unexpected external fetch'); });
  assert.match((await sql`SHOW server_version`)[0].server_version,/^17\./);
  const oldMode = process.env.STUDIO_DELIVERY_MODE;
  process.env.STUDIO_DELIVERY_MODE = 'manual';
  t.after(() => { if (oldMode === undefined) delete process.env.STUDIO_DELIVERY_MODE; else process.env.STUDIO_DELIVERY_MODE = oldMode; });
  const oldAdmin = config.devAdmin;
  config.devAdmin = {displayName:'Local routing fixture'};
  t.after(() => { config.devAdmin = oldAdmin; });
  const app = Fastify();
  registerAdminStudioSeoGeo(app);
  t.after(() => app.close());
  const base = '/api/admin/studio/seo-geo/';
  const post = (route:string,payload:object) => app.inject({method:'POST',url:base+route,payload,headers:{'x-csrf-token':'dev'}});
  const fixtures = await Promise.all(site.options.map(target => exampleDraft(target)));
  const requests = fixtures.map(f => ({site:f.site,...f.input}));
  const titles = new Set(), descriptions = new Set();
  for (const f of fixtures) {
    await register(f);
    const check = await post('interlock-preflight',f.input);
    assert.equal(check.statusCode,200,check.body);
    const res = await post('local-draft-pack',f.input);
    assert.equal(res.statusCode,200,res.body);
    const result = localDraftPackResult.parse(res.json());
    assert.ok(result.ok);
    assert.deepEqual(result.pack,f.pack);
    const zip = await app.inject(base+'local-draft-pack/draft.zip?'+new URLSearchParams({draftId:f.input.draftId,draftVersion:'2'}));
    assert.equal(zip.statusCode,200);
    const files = unzipSync(zip.rawPayload);
    const read = (name:string) => strFromU8(files[name]);
    const $ = load(read('index.html'));
    assert.deepEqual(['title','meta[name=description]','h1','link[rel=canonical]','script'].map(s => $(s).length),[1,1,1,1,1]);
    assert.equal($('title').text(),$('h1').text());
    titles.add($('h1').text());
    descriptions.add($('meta[name=description]').attr('content'));
    assert.equal($('link[rel=canonical]').attr('href'),guideUrl(f.site));
    assert.equal($('meta[name=robots]').attr('content'),'noindex, nofollow');
    assert.equal($('[hreflang], script:not([type="application/ld+json"]), iframe').length,0);
    assert.deepEqual(JSON.parse(read('hreflang-candidates.json')),[]);
    assert.deepEqual(JSON.parse(read('site-manifest.json')),result.pack.siteManifest);
    assert.deepEqual(JSON.parse(read('four-channel-manifest.json')),result.pack.fourChannelManifest);
    assert.deepEqual(JSON.parse(read('receipt.json')),result.pack.receipt);
    const [lineage] = JSON.parse(read('media-lineage.json'));
    assert.equal(lineage.ocrCjkHits,0);
    assert.equal(lineage.sourceSha256,f.media.source_sha256);
    assert.equal(sha256(Buffer.from(files[$('figure img').attr('src')!])),lineage.derivedJpgSha256);
    const words = $('#direct-answer').text().split(/\s+/).length;
    assert.ok(words >= 45 && words <= 60);
    const [article, faq] = JSON.parse($('script').text())['@graph'];
    assert.equal(article['@type'],'TechArticle');
    assert.deepEqual(article.publisher,{'@type':'Organization',name:'Chipshow',url:new URL(f.review.canonicalUrl).origin});
    assert.equal(article.author.name,'Chipshow Engineering');
    assert.equal(article.dateModified,'2026-12-05T00:00:00.000Z');
    assert.equal(JSON.parse($('script').text())['@graph'][2]['@type'],'BreadcrumbList');
    assert.equal($('meta[property="og:url"]').attr('content'),guideUrl(f.site));
    assert.equal($('meta[name="twitter:title"]').attr('content'),$('h1').text());
    assert.equal(faq['@type'],'FAQPage');
    assert.deepEqual(faq.mainEntity,$('#faq h3').toArray().map(h => ({'@type':'Question',name:$(h).text(),
      acceptedAnswer:{'@type':'Answer',text:$(h).next().text()}})));
    assert.deepEqual($('nav a').map((_,a) => $(a).attr('href')).get(),site.options.filter(s => s !== f.site).map(guideUrl));
    assert.equal($('footer.eng-spec-note').text(),'Engineering basis · '+examples[f.site].basis);
    const href = new URL($('#project-rfq a').attr('href')!,'http://localhost'+base+'local-draft-pack/');
    assert.deepEqual(Object.fromEntries(href.searchParams),{site:f.site,siteKey:f.site,questionId:f.review.questionId,
      draftId:f.input.draftId,draftVersion:'2',artifactId:f.review.artifactId,projectJurisdiction:f.site});
    assert.equal((await app.inject(href.pathname+href.search)).body,read('project-rfq.html'));
  }
  assert.deepEqual([titles.size,descriptions.size],[3,3]);
  const batch = async (drafts:ThreeSiteRequests) => {
    const res = await post('three-site-preflight',{drafts});
    assert.equal(res.statusCode,200,res.body);
    const result = res.json<Awaited<ReturnType<typeof dryRunThreeSitePreflight>>>();
    assert.equal(result.releaseWritten,false);
    assert.equal(result.externalWrites,0);
    return result.sites;
  };
  const statuses = (rows:Awaited<ReturnType<typeof batch>>) => rows.map(row => row.status);
  assert.deepEqual(statuses(await batch(requests)),['PASS','PASS','PASS']);
  assert.deepEqual(statuses(await batch(requests.slice(0,2))),['PASS','PASS','MISSING_TOPIC']);
  const missing = await batch([...requests.slice(0,2),{site:'EU',missingReason:'Awaiting buyer question'}]);
  assert.equal(missing[2].reason,'Awaiting buyer question');
  assert.equal((await post('three-site-preflight',{drafts:[requests[0],requests[0]]})).statusCode,400);
  const [global,,eu] = fixtures;
  for (const [addition,code] of [['UL 48 and 120V 60Hz','REGION_TEXT'],['EN 12966','VMS_STANDARD_MISUSE'],
    ['110V','OBSOLETE_VOLTAGE'],['EU conformity requires UKCA','REGION_TEXT']]) {
    await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{body_en}',to_jsonb(${eu.draft.body_en+'\n\n## Project inputs\n\n'+addition}::text))
      WHERE id=${eu.input.draftId}`;
    const rows = await batch(requests);
    assert.deepEqual(statuses(rows),['PASS','PASS','FAIL']);
    assert.ok(rows[2].status === 'FAIL' && rows[2].verdict.failures.includes(code));
  }
  await sql`UPDATE studio_drafts SET document=${JSON.stringify(eu.draft)}::text::jsonb WHERE id=${eu.input.draftId}`;
  const collision = await batch([requests[0],{...requests[0],site:'US'},requests[2]]);
  assert.deepEqual(statuses(collision),['PASS','FAIL','PASS']);
  assert.ok(collision[1].status === 'FAIL' && collision[1].verdict.failures.includes('TOPIC_BRIDGE_SITE'));
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{interlock,site}','"US"') WHERE id=${global.input.draftId}`;
  const refused = localDraftPackResult.parse((await post('local-draft-pack',global.input)).json());
  assert.equal(refused.ok,false);
  assert.ok(refused.verdict.failures.includes('TOPIC_BRIDGE_SITE'));
  assert.deepEqual((await sql`SELECT owner_site,work_item_id FROM topic_bridge_322 WHERE question_id='CS-GEO-041'`)[0],
    {owner_site:'GLOBAL',work_item_id:global.review.workItemId});
  await assert.rejects(syncTopicBridge322(sql,{source_sqlite_sha256:global.topic.source_sqlite_sha256,
    topics:[{...global.topic,owner_site:'US',work_item_id:fixtures[1].review.workItemId}]}), /immutability/);
  const forgedUs = {...fixtures[1].draft,interlock:{...fixtures[1].review,questionId:global.review.questionId}};
  await sql`UPDATE studio_drafts SET document=${JSON.stringify(forgedUs)}::text::jsonb WHERE id=${fixtures[1].input.draftId}`;
  const wrongWork = localDraftPackResult.parse((await post('local-draft-pack',fixtures[1].input)).json());
  assert.ok(!wrongWork.ok && wrongWork.errorCode === 'TOPIC_BRIDGE_SITE');
  const blockedUrl = 'https://www.chipshow.com/de/guide/';
  for (const override of [{canonicalUrl:blockedUrl},{relatedLinks:[{url:'https://www.chipshow.com/fr/guide/',label:'Guide'}]},
    ...['//de/', '\\\\fr\\', '//chipshow.com/es/', '/csm-sitemap.xml', 'https://example.org/x'].map(path => ({changedPaths:[path]})),
    {changedPaths:['de/guide/']},{changedPaths:['www.chipshow.com/fr/guide/']},{touchesSharedTemplate:true},{changedPaths:['wp-content/themes/theme/header.php']},
    {csmManagedPaths:[guideUrl('GLOBAL')]}]) {
    const draft = {...global.draft, interlock:{...global.review,...override}};
    await sql`UPDATE studio_drafts SET document=${JSON.stringify(draft)}::text::jsonb WHERE id=${global.input.draftId}`;
    const denied = localDraftPackResult.parse((await post('local-draft-pack',global.input)).json());
    assert.equal(denied.ok,false);
    assert.ok(denied.verdict.failures.includes('CSM_SOVEREIGNTY_BLOCKED'));
  }
  assert.equal((await sql`SELECT count(*)::int AS n FROM interlock_releases`)[0].n,0);
  assert.equal(fetchSpy.mock.callCount(),0);
});

test('changed paths are site-relative on regional sites', async () => {
  const {review} = await exampleDraft('EU');
  const check = (path: string) => checkSiteRouting({...review, csmManagedPaths:['managed/guide'], changedPaths:[path]}, []).failures;
  for (const path of ['', '  ', '//de/', '\\fr\\', '//chipshow.com/es/', '/csm-sitemap.xml', '/fr/guide', 'managed//guide']) {
    assert.deepEqual(check(path), ['CSM_SOVEREIGNTY_BLOCKED'], path);
  }
  assert.deepEqual(check('guides//article'), []);
});

test('reciprocal approved equivalents are manifest-only and reject broken or protected targets', async () => {
  const canonical = guideUrl('GLOBAL'), translated = 'https://www.chipshowledusa.com/guides/localized-front-service/';
  const alternates = [{locale:'en',url:canonical},{locale:'en-US',url:translated},{locale:'x-default',url:canonical}];
  const common = {questionId:'CS-GEO-041',intentKey:examples.GLOBAL.slug,ownershipApproved:true,alternates};
  const pages:LocalizedPage[] = [{...common,locale:'en',site:'GLOBAL',canonicalUrl:canonical},
    {...common,locale:'en-US',site:'US',canonicalUrl:translated}];
  assert.deepEqual(validateReciprocalHreflang(pages),[]);
  const {files:entries} = await exampleDraft('GLOBAL',pages);
  const files = unzipSync(zipDraftFiles(entries));
  assert.deepEqual(JSON.parse(strFromU8(files['hreflang-candidates.json'])),alternates);
  assert.doesNotMatch(strFromU8(files['index.html']),/hreflang|localized-front-service/i);
  const failures = (second:Partial<LocalizedPage>) => validateReciprocalHreflang([pages[0],{...pages[1],...second}]);
  assert.ok(failures({alternates:[alternates[1]]}).includes('HREFLANG_MISSING_RETURN'));
  assert.ok(failures({alternates:[alternates[0]]}).includes('HREFLANG_MISSING_SELF'));
  assert.ok(failures({locale:'en_US'}).includes('HREFLANG_INVALID_LOCALE'));
  assert.ok(failures({intentKey:'cables'}).includes('HREFLANG_INTENT_MISMATCH'));
  assert.ok(failures({questionId:'CS-GEO-064'}).includes('HREFLANG_INTENT_MISMATCH'));
  assert.ok(failures({ownershipApproved:false}).includes('SITE_OWNERSHIP_CONFLICT'));
  assert.ok(failures({alternates:[...alternates.slice(0,2),{locale:'x-default',url:guideUrl('EU')}]}).includes('HREFLANG_INVALID_X_DEFAULT'));
  for (const path of ['de','fr','es','ja','ar','zh-cn','pt-br']) {
    assert.ok(failures({alternates:[{locale:'en',url:'https://www.chipshow.com/'+path+'/guide/'}]}).includes('CSM_SOVEREIGNTY_BLOCKED'));
  }
});

test('electrical and conformity markers stay within the reviewed market', () => {
  const us = '120V / 208V / 240V / 277V 60Hz; UL 48, UL 1433, FCC Part 15, NFPA 70 / NEC';
  const eu = '230V / 400V 50Hz; CE conformity, LVD, EMC, EN 55032, IEC 60364';
  assert.deepEqual(hygieneFailures(us,'US'),[]);
  assert.deepEqual(hygieneFailures(eu,'EU'),[]);
  for (const [text,target] of [[us,'EU'],[eu,'US'],[us,'GLOBAL'],[eu,'GLOBAL']] as const)
    assert.ok(hygieneFailures(text,target).includes('REGION_TEXT'));
  assert.deepEqual(hygieneFailures('UK projects require a separate UKCA assessment.','EU',{ukProjectBasis:true}),[]);
  assert.ok(hygieneFailures('UKCA covers EU conformity.','EU',{ukProjectBasis:true}).includes('REGION_TEXT'));
  assert.deepEqual(hygieneFailures('EN 12966','EU',{isVmsTopic:true}),[]);
  for (const target of site.options) assert.ok(hygieneFailures('110V',target).includes('OBSOLETE_VOLTAGE'));
});
