import { tag } from './setup.ts';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { after, test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sql, closeDb } from '@aihot/backend/db';
import { audit } from '@aihot/backend/audit';
import { verifyPage } from './studio-material-fixture.ts';
import { createStudioTask, exportStudioTask, reviewStudioDraft, studioDraft, studioDraftFigures } from '@aihot/backend/studio/studio';
import { stopBoss } from '@aihot/backend/jobs/queue';
import { getStudioPublishingSettings, setStudioPublishingSettings, publishStudioDraft, publishStudioDraftPrivateTest, actOnStudioPublishingPrivateTest, listStudioPublishingReviews, actOnStudioPublishingReview, enqueueStudioMaterialPublication, runStudioMaterialPublication } from '@aihot/backend/studio/studio-publishing';
import { editorialMaterials } from '@aihot/backend/studio/studio-materials';
import { preparePublicationCopy } from '@aihot/backend/studio/studio-publishing-content';
import { fragmentSchema } from '../scripts/editorial-pitch-lib.ts';
import { checkedUpdatePatch, publicStudioTitle, studioUpgradeContext, updateBaselineHash } from '@aihot/backend/studio/studio-upgrade';
import { wpUpdateTarget, wpWrite, type WpPost } from '@aihot/backend/studio/studio-publishing-wordpress';
import { sanitizeReviewedHtml } from '@aihot/backend/studio/studio-reviewed-html';
import { pushStudioWordPressDraft, studioWordPressReceipt, WordPressError } from '@aihot/backend/studio/studio-wordpress';

const actor='test:publishing', suffix=tag();
after(async()=>{await stopBoss();await closeDb();});

// This fixture's published pages use WordPress query permalinks such as /?p=6098.
function registerWordPress(t: TestContext, host: string, market: 'global' | 'eu' = 'global') {
  t.mock.property(ACTIVE_PACK.slot1Identity.ownedSites.find(s => s.geoKey === market)!, 'canonicalHost', host);
  t.mock.property(ACTIVE_PACK.slot3Sources, 'registeredCmsQueryKeys', {
    ...ACTIVE_PACK.slot3Sources.registeredCmsQueryKeys,
    [host]: { allowedPaths: ['/'], requiredKeys: ['p'], uniqueKeys: ['p'] },
  });
}

test('one-click publication retains manual draft state, reads back, corrects and rolls back, with default off',async t=>{
  registerWordPress(t, 'wp.example.test');
  const previousDeliveryMode=process.env.STUDIO_DELIVERY_MODE;
  process.env.STUDIO_DELIVERY_MODE='wordpress';
  t.after(()=>{if(previousDeliveryMode===undefined)delete process.env.STUDIO_DELIVERY_MODE;else process.env.STUDIO_DELIVERY_MODE=previousDeliveryMode;});
  Object.assign(process.env,{WP_BASE_URL:'https://wp.example.test/',WP_USER:'fixture',WP_APP_PASSWORD:'test-only',WP_GUIDE_CATEGORY_SLUG:'choose-guides',WP_DRAFT_PUSH_ENABLED:'true'});
  t.after(()=>{for(const key of ['WP_BASE_URL','WP_USER','WP_APP_PASSWORD','WP_GUIDE_CATEGORY_SLUG'])delete process.env[key];process.env.WP_DRAFT_PUSH_ENABLED='false';});
  const source='publish-'+suffix, article='article-'+suffix;
  const sourceText='A supplier describes packaging choices for an indoor LED display. It separates component measurements from completed display performance. The source also explains inspection and installation conditions.';
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${source},'Kinglight','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text) VALUES (${article},${source},${article},${'https://source.example.test/'+article},'MiP packaging guidance',now(),now(),'ok',${sourceText})`;
  const spare = 'unverified-' + suffix, spareUrl = 'https://source.example.test/' + spare;
  const regional = 'regional-' + suffix, regionalUrl = 'https://www.chipshowledusa.com/guides/' + regional + '/';
  const regionalText = 'This installation guide describes mounting brackets for a regional project.';
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${spare},${source},${spare},${spareUrl},'Candidate',now(),now(),'ok','Unselected supplier material about a separate installation.'),
           (${regional},${source},${regional},${regionalUrl},'Regional guide',now(),now(),'ok',${regionalText})`;
  await verifyPage(article, sourceText);
  await verifyPage(regional, regionalText);
  const task=await createStudioTask({article_ids:[article,spare,regional]},actor),packet=(await exportStudioTask(task.id))!.request;
  const primary=packet.articles.find(a => a.binding.article_id === article)!.binding;
  const id=randomUUID(),document={source:primary,title_zh:'封装选型',title_en:'MiP packaging guide',review_zh:'内部核对',body_en:'<p>MiP encapsulation is a component choice. Buyers should confirm the complete display specifications with their supplier.</p>',evidence:[{claim:'Inspect conditions',quote:'The source also explains inspection and installation conditions.'}],questions_zh:['工程师尚未回复'],keyword_hypothesis:'MiP',meta_description_en:'Compare MiP packaging with the specifications of a completed LED display.'};
  const diagram = { template:'signal-flow', params:{ source:'HDMI', grid:[8,4], ports:4, backup:true },
    alt_en:'Legacy equipment description '.repeat(14), caption_en:'' };
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by) VALUES (${id},${task.id},${article},${sql.json({ ...document, figures: [diagram] })},${actor})`;
  const preview = await studioDraftFigures(id);
  assert.equal(preview?.figures.length, 1);
  type Post={id:number;slug:string;link:string;status:string;title:{raw:string};content:{raw:string};excerpt:{raw:string};meta:Record<string,string>;categories:number[];tags:number[];featured_media:number};
  const posts=new Map<number,Post>(),revisions=new Map<number,Post[]>();let next=200,mediaNext=500,loseCreate=true,badRead=false,badExcerpt=false,modelCalls=0;
  const mediaIds:number[]=[];
  const calls=t.mock.method(globalThis,'fetch',async(input:string|URL|Request,init?:RequestInit)=>{
    const url=new URL(input instanceof Request?input.url:input);const json=(data:unknown,status=200)=>Response.json(data,{status});
    if(url.hostname==='llm.example.test'){modelCalls++;const {source:_source,...draft}=document;return json({choices:[{message:{content:JSON.stringify({decision:'draft',draft:{...draft,evidence:[{claim:'Shared',quote:'A supplier describes packaging choices for an indoor LED display.'},...draft.evidence]}})}}],usage:{prompt_tokens:100,completion_tokens:70}});}
    assert.equal(url.hostname,'wp.example.test','no external services in this test');
    if(!url.pathname.startsWith('/wp-json/'))return new Response('<article>Published</article>');
    if(url.pathname.endsWith('/categories'))return json([{id: url.searchParams.get('slug')==='industry-news'?72:29,slug:url.searchParams.get('slug')}]);
    if(url.pathname.endsWith('/tags'))return json([{id:8,slug:'consumer-display'}]);
    if (url.pathname.endsWith('/media') && init?.body instanceof FormData) {
      const mid=mediaNext++, file=init.body.get('file');
      assert.ok(file instanceof File);
      assert.doesNotMatch(file.name,/aihot/i);
      mediaIds.push(mid);
      return json({ id:mid, slug:init.body.get('slug'), source_url:'https://wp.example.test/uploads/'+file.name,
        alt_text:init.body.get('alt_text'), caption:{raw:init.body.get('caption')} });
    }
    const rev=/\/posts\/(\d+)\/revisions$/.exec(url.pathname);if(rev)return json((revisions.get(Number(rev[1]))??[]).map((p,i)=>({...p,id:1000+i,parent:p.id,slug:p.id+'-revision-'+i})).reverse());
    const match=/\/posts\/(\d+)$/.exec(url.pathname);const postId=match?Number(match[1]):undefined;
    if (!init?.body) {
      assert.equal(init?.method,'POST');
      assert.equal(new Headers(init?.headers).get('X-HTTP-Method-Override'),'GET','authenticated reads avoid the observed stale CDN cache');
      if (postId === undefined) return json([...posts.values()].filter(p => p.slug === url.searchParams.get('slug')));
      const p = posts.get(postId)!;
      if (badRead && p.status === 'publish') return json({ ...p, content: { raw: 'Mismatched remote content' } });
      if (badExcerpt && p.status === 'publish') return json({ ...p, excerpt: { raw: 'Unknown remote excerpt' } });
      return json(p);
    }
    const data=JSON.parse(init.body as string);const previous=postId?posts.get(postId):undefined;
    if(previous){const list=revisions.get(postId!)??[];list.push(structuredClone(previous));revisions.set(postId!,list);}
    const actualId=postId??next++;const p:Post={id:actualId,slug:data.slug??previous?.slug??'',link:'https://wp.example.test/?p='+actualId,status:data.status??previous?.status??'draft',title:{raw:data.title??previous?.title.raw??''},content:{raw:data.content??previous?.content.raw??''},excerpt:{raw:data.excerpt??previous?.excerpt.raw??''},meta:data.meta??previous?.meta??{},categories:data.categories??previous?.categories??[],tags:data.tags??previous?.tags??[],featured_media:data.featured_media??previous?.featured_media??0};posts.set(actualId,p);
    if(postId===undefined&&loseCreate){loseCreate=false;throw Error('simulated lost acknowledgement');}
    return json(p);
  });
  assert.deepEqual(await getStudioPublishingSettings(),{mode:'review',enabled:false,daily_limits:{brief:1,article:2,guide:1,update:0}});
  await assert.rejects(publishStudioDraft(id,{version:1,kind:'guide',section:'components-ics'},actor),/未开启/);
  assert.equal(posts.size,0);
  await setStudioPublishingSettings({mode:'one_click',enabled:true},actor);
  process.env.WP_DRAFT_PUSH_ENABLED='false'; // The explicit one-click setting is its switch; this older valve is for the draft-only path.
  process.env.WP_BASE_URL = 'https://chipshow.eu/';
  await assert.rejects(publishStudioDraft(id,{version:1,kind:'guide',section:'components-ics'},actor), /目标站不一致/);
  process.env.WP_BASE_URL = 'https://wp.example.test/';
  const uncheckedId = randomUUID();
  const unchecked = { ...document, source: packet.articles.find(a => a.binding.article_id === spare)!.binding };
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by)
    VALUES (${uncheckedId},${task.id},${spare},${sql.json(unchecked)},${actor})`;
  await assert.rejects(publishStudioDraft(uncheckedId, {version:1,kind:'guide',section:'components-ics'},actor), /核验|快照/);
  await assert.rejects(publishStudioDraftPrivateTest(uncheckedId,{version:1,kind:'guide',section:'components-ics'},actor), /核验|快照/);
  assert.equal(calls.mock.callCount(), 0, 'an unverified primary cannot borrow a verified candidate or reserve a remote post');
  const writing = { site:'unishineled.com', target_url:'https://unishineled.com/guide', page_type:'guide' };
  await sql`UPDATE studio_tasks SET request=request||${sql.json({writing})} WHERE id=${task.id}`;
  await assert.rejects(publishStudioDraft(id,{version:1,kind:'guide',section:'components-ics'},actor), {code:'conflict'});
  assert.equal(posts.size, 0);
  await sql`UPDATE studio_tasks SET request=request-'writing' WHERE id=${task.id}`;
  const published=await publishStudioDraft(id,{version:1,kind:'guide',section:'components-ics'},actor);
  assert.equal(published!.status,'published',JSON.stringify(published!.issues));
  assert.equal(posts.size,1,'lost create acknowledgement is reconciled before creating again');
  assert.equal((await studioDraft(id))!.status,'draft','no human approval was manufactured');
  const p=posts.get(published!.postId!)!;
  const earlier = structuredClone(p);
  await sql`UPDATE studio_drafts SET version = version + 1 WHERE id = ${id}`;
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'correct', title: 'Another draft version' }, actor), /稿件版本/);
  await sql`UPDATE studio_drafts SET version = 1 WHERE id = ${id}`;
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'correct',
    content: '<p>Compare the <a href="' + spareUrl + '">other report</a> before selection.</p>' }, actor), /核验|快照/);
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'correct',
    content: '<p>See the <a href="' + regionalUrl + '">installation guide</a> before selection.</p>' }, actor), /交付站点/);
  for (const [url, blocked] of [[spareUrl,/核验|快照/], [regionalUrl,/交付站点/]] as const) {
    await assert.rejects(actOnStudioPublishingReview(id, {action:'correct',
      content:'<p>Source: <a href="' + url + '?ref=newsletter">Other report</a>.</p>'},actor),blocked);
  }
  await assert.rejects(actOnStudioPublishingReview(id, {action:'correct',
    content:'<p>Compare the <a href="'+spareUrl.replace('https:', 'http:')+'?ref=newsletter">other report</a> before selection.</p>'},actor),/核验|快照|HTTPS/);
  assert.deepEqual(posts.get(p.id), earlier, 'an unverified secondary source cannot be introduced by correction');
  const unsafeCorrection = '<p>Check the drawing. ' + 'This controller delivers an unverified output of 9755 nits. '.repeat(4) + '</p>';
  await assert.rejects(actOnStudioPublishingReview(id,{action:'correct',content:unsafeCorrection},actor),/可保留正文不足/);
  assert.deepEqual(posts.get(p.id),earlier,'a low-retention correction must not demote a published post');
  assert.equal(p.status,'publish');assert.deepEqual(p.categories,[29]);
  assert.equal(p.meta._yoast_wpseo_metadesc,document.meta_description_en);
  assert.ok(p.featured_media);assert.match(p.content.raw,/<figure class="cs-figure">/);
  assert.ok(published!.figures?.[0].score?.total);
  assert.equal(published!.figures?.[0].hash, preview!.figures[0].hash, 'publish the diagram the editor previewed');
  assert.equal(published!.figures?.[0].alt_en, preview!.figures[0].alt_en);
  await sql`UPDATE studio_drafts SET document=jsonb_set(document, '{meta_description_en}', '"内部待改摘要"') WHERE id=${id}`;
  const corrected=await actOnStudioPublishingReview(id,{action:'correct',title:'Corrected MiP guide',reason:'attribution'},actor);
  assert.equal(corrected!.title,'Corrected MiP guide');
  await sql`UPDATE studio_drafts SET document=jsonb_set(document, '{meta_description_en}', to_jsonb(${document.meta_description_en}::text)) WHERE id=${id}`;
  await actOnStudioPublishingReview(id,{action:'unpublish',reason:'other'},actor);
  assert.equal(posts.get(p.id)!.status,'draft');
  assert.equal((await listStudioPublishingReviews()).weekly.reasons.length,2);
  // A separate update record uses WordPress revisions and does not select an unrelated post.
  await sql`UPDATE studio_tasks SET request=jsonb_set(request,'{editorial_plan}',${sql.json({card_id:'synthetic-card',question_id:null,action:'update_page',question:'Refresh packaging wording',existing_url:p.link,requires_first_party:false})}) WHERE id=${task.id}`;
  // Private smoke supports rollback without changing the public post or editorial approval.
  await sql`UPDATE studio_tasks SET request=request-'editorial_plan' WHERE id=${task.id}`;
  const privatePost=await publishStudioDraftPrivateTest(id,{version:1,kind:'guide',section:'components-ics'},actor);
  assert.equal(posts.get(privatePost!.postId!)!.status,'private');
  assert.notEqual(privatePost!.figures![0].mediaId,published!.figures![0].mediaId,'each article has its own image attachment');
  await actOnStudioPublishingPrivateTest(privatePost!.id,{action:'correct',title:'Private correction'},actor);
  await actOnStudioPublishingPrivateTest(privatePost!.id,{action:'unpublish'},actor);
  await sql`UPDATE studio_tasks SET request=request||${sql.json({writing})} WHERE id=${task.id}`;
  const beforeRollback = calls.mock.callCount();
  await assert.rejects(actOnStudioPublishingPrivateTest(privatePost!.id,{action:'rollback'},actor), /目标站不一致/);
  assert.equal(calls.mock.callCount(), beforeRollback, 'even a rollback into a draft must check its task before contacting WordPress');
  await sql`UPDATE studio_tasks SET request=request-'writing' WHERE id=${task.id}`;
  const history = revisions.get(privatePost!.postId!)!;
  history.push({ ...posts.get(privatePost!.postId!)!, content: { raw: '<p><a href="' + regionalUrl + '">Installation guide</a></p>' } });
  await assert.rejects(actOnStudioPublishingPrivateTest(privatePost!.id,{action:'rollback'},actor), /交付站点/);
  history.pop();
  await actOnStudioPublishingPrivateTest(privatePost!.id,{action:'rollback'},actor);
  assert.equal(posts.get(privatePost!.postId!)!.title.raw,document.title_en);
  assert.equal(posts.get(privatePost!.postId!)!.status,'draft');
  // The same input response is saved as an unapproved draft by the background material path.
  Object.assign(process.env,{LLM_BASE_URL:'https://llm.example.test/v1',LLM_API_KEY:'fixture-key',LLM_MODEL:'test-flash'});
  const unused = 'alternate-' + suffix;
  const alternative = 'A supplier describes packaging choices for an indoor LED display. Another project.';
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES(${unused},${source},${unused},${'https://source.example.test/'+unused},'Alternative',now(),now(),'ok',${alternative})`;
  await verifyPage(unused, alternative);
  const selection = [article, unused];
  const target = process.env.WP_BASE_URL;
  const pending = await enqueueStudioMaterialPublication({article_ids:[article],kind:'guide',section:'components-ics'},actor);
  process.env.WP_BASE_URL='https://www.chipshowledusa.com/';
  try {
    await assert.rejects(enqueueStudioMaterialPublication({article_ids:selection,kind:'article',section:'components-ics'},actor), {code:'conflict'});
    process.env.WP_BASE_URL='https://www.unishineled.com/';
    await assert.rejects(enqueueStudioMaterialPublication({article_ids:selection,kind:'article',section:'components-ics'},actor), {code:'conflict'});
    process.env.WP_BASE_URL='https://chipshow.eu/';
    await runStudioMaterialPublication({id:pending.id,actor,article_ids:[article],kind:'guide',section:'components-ics'});
    assert.equal(modelCalls,0, 'a new target must be checked again before any generation');
    const stopped=(await listStudioPublishingReviews()).rows.find(r=>r.id===pending.id)!;
    assert.equal(stopped.status,'failed');
  } finally {
    process.env.WP_BASE_URL=target;
  }
  const queued=await enqueueStudioMaterialPublication({article_ids:selection,kind:'article',section:'components-ics'},actor);
  await runStudioMaterialPublication({id:queued.id,actor,article_ids:selection,kind:'article',section:'components-ics'});
  assert.equal(modelCalls,1);
  const materialResult=(await listStudioPublishingReviews()).rows.find(r=>r.id===queued.id)!;
  assert.equal(materialResult.status,'published',JSON.stringify(materialResult.issues));
  const [saved] = await sql`SELECT d.article_id,t.response FROM studio_drafts d JOIN studio_tasks t ON t.id=d.task_id
    WHERE d.id=${materialResult.draft_id}`;
  assert.equal(saved.article_id, article, 'a shared quote must not displace the actual primary');
  const decisions = saved.response.decisions.map((d:{article_id:string;decision:string}) => [d.article_id, d.decision]);
  assert.deepEqual(Object.fromEntries(decisions), { [article]: 'KEEP', [unused]: 'SKIP' });
  assert.deepEqual((await editorialMaterials({ids:selection})).map(row => row.already_published), [true,false]);
  await sql`UPDATE studio_drafts SET document=jsonb_set(document,'{body_en}',to_jsonb(${'https://source.example.test/' + unused}::text))
    WHERE id=${materialResult.draft_id}`;
  assert.equal((await editorialMaterials({ids:[unused]}))[0].already_published,false,'later edits cannot rewrite release history');
  await runStudioMaterialPublication({id:queued.id,actor,article_ids:selection,kind:'article',section:'components-ics'});
  assert.equal(modelCalls,1,'completed work is not regenerated');
  const revised = '<p>Compare installation conditions in <a href="https://source.example.test/'+unused+'">this report</a>.</p>';
  const correction = await actOnStudioPublishingReview(queued.id,{action:'correct',content:revised},actor);
  assert.equal(correction!.status,'published');
  assert.equal((await editorialMaterials({ids:[unused]}))[0].already_published,true,
    'a new source in a verified correction counts in publication history');
  // Wrong readback is demoted automatically.
  badRead=true;
  await sql`UPDATE studio_drafts SET version=version+1 WHERE id=${id}`;
  const failed=await publishStudioDraft(id,{version:2,kind:'guide',section:'components-ics'},actor);
  assert.equal(failed!.status,'draft');assert.equal(posts.get(failed!.postId!)!.status,'draft');
  badRead = false;
  badExcerpt = true;
  await sql`UPDATE studio_drafts SET version=version+1 WHERE id=${id}`;
  const wrongExcerpt = await publishStudioDraft(id, { version: 3, kind: 'guide', section: 'components-ics' }, actor);
  assert.equal(wrongExcerpt?.status, 'draft', 'an excerpt mismatch cannot create a verified publication receipt');
  assert.equal(posts.get(wrongExcerpt!.postId!)!.status, 'draft');
});

test('manual delivery blocks saved one-click settings and retained jobs without model or WordPress calls', async t => {
  registerWordPress(t, 'wp-manual.example.test');
  const values = { STUDIO_DELIVERY_MODE: 'wordpress', WP_BASE_URL: 'https://wp-manual.example.test/', WP_USER: 'fixture',
    WP_APP_PASSWORD: 'test-only', WP_GUIDE_CATEGORY_SLUG: 'choose-guides', WP_DRAFT_PUSH_ENABLED: 'true',
    LLM_BASE_URL: 'https://llm-manual.example.test/v1', LLM_API_KEY: 'fixture-key', LLM_MODEL: 'test-flash' };
  const previousEnv = Object.fromEntries(Object.keys(values).map(key => [key, process.env[key]]));
  Object.assign(process.env, values);
  t.after(() => { for (const [key, value] of Object.entries(previousEnv)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  } });
  let externalCalls = 0;
  t.mock.method(globalThis, 'fetch', async () => { externalCalls++; throw new Error('manual delivery must not contact an external service'); });
  const source = 'manual-source-' + suffix, article = 'manual-article-' + suffix;
  const sourceText = 'The supplier describes inspection conditions for an indoor LED display.';
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES(${source},'Supplier','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES(${article},${source},${article},${'https://source.example.test/' + article},'Inspection conditions',now(),now(),'ok',${sourceText})`;
  const task = await createStudioTask({ article_ids: [article] }, actor), packet = (await exportStudioTask(task.id))!.request;
  const id = randomUUID(), document = { source: packet.articles[0].binding, title_zh: '检查条件', title_en: 'LED display inspection conditions',
    review_zh: '供应商说明检查条件。', body_en: sourceText, evidence: [{ claim: 'Inspection conditions', quote: sourceText }],
    questions_zh: [], keyword_hypothesis: 'display inspection', meta_description_en: 'Supplier inspection conditions.' };
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by) VALUES(${id},${task.id},${article},${sql.json(document)},${actor})`;
  await setStudioPublishingSettings({ mode: 'one_click', enabled: true }, actor);
  const queued = await enqueueStudioMaterialPublication({ article_ids: [article], kind: 'guide', section: 'components-ics' }, actor);
  // A saved synthetic publication record exercises local review without rendering or publishing a new image.
  const [queueReceipt] = await sql`SELECT after FROM audit_log WHERE action='studio.publishing.receipt'
    AND subject=${'studio-publication:' + queued.id} ORDER BY id DESC LIMIT 1`;
  await audit(actor, 'studio.publishing.receipt', 'studio-publication:' + id, null, null,
    { ...queueReceipt.after, id, draft_id: id, version: 1, title: document.title_en, content: document.body_en,
      site: values.WP_BASE_URL, status: 'published', postId: 9001, canRollback: true });
  const [before] = await sql`SELECT (SELECT count(*)::int FROM studio_tasks) AS tasks,
    (SELECT count(*)::int FROM studio_drafts) AS drafts, (SELECT count(*)::int FROM receipts) AS receipts`;
  process.env.STUDIO_DELIVERY_MODE = 'manual';
  for (const operation of [
    () => publishStudioDraft(id, { version: 1, kind: 'guide', section: 'components-ics' }, actor),
    () => publishStudioDraftPrivateTest(id, { version: 1, kind: 'guide', section: 'components-ics' }, actor),
    () => enqueueStudioMaterialPublication({ article_ids: [article], kind: 'brief', section: 'components-ics' }, actor),
    () => actOnStudioPublishingReview(id, { action: 'correct', title: 'Must not be sent' }, actor),
    () => actOnStudioPublishingReview(id, { action: 'unpublish' }, actor),
    () => actOnStudioPublishingReview(id, { action: 'rollback' }, actor),
    () => actOnStudioPublishingPrivateTest('private-' + id, { action: 'correct', title: 'Must not be sent' }, actor),
    () => setStudioPublishingSettings({ mode: 'one_click', enabled: true }, actor),
    () => setStudioPublishingSettings({ mode: 'automatic', enabled: true }, actor),
  ]) await assert.rejects(operation(), /手工交付/);
  const preference = await getStudioPublishingSettings();
  assert.equal(preference.mode, 'one_click'); assert.equal(preference.enabled, true, 'saved preferences remain intact');
  const job = { id: queued.id, actor, article_ids: [article], kind: 'guide' as const, section: 'components-ics' as const };
  await runStudioMaterialPublication(job);
  const retained = (await listStudioPublishingReviews()).rows.find(row => row.id === queued.id)!;
  assert.equal(retained.status, 'skipped'); assert.equal(retained.draft_id, null);
  assert.ok(retained.issues.some(issue => issue.code === 'manual_delivery'));
  await runStudioMaterialPublication(job);
  const [afterCounts] = await sql`SELECT (SELECT count(*)::int FROM studio_tasks) AS tasks,
    (SELECT count(*)::int FROM studio_drafts) AS drafts, (SELECT count(*)::int FROM receipts) AS receipts`;
  assert.deepEqual(afterCounts, before, 'stopped jobs create no task, draft or paid request');
  assert.equal((await actOnStudioPublishingReview(id, { action: 'ok' }, actor))!.reviewed, true, 'local acknowledgement remains available');
  assert.equal(externalCalls, 0, 'blocked actions, retained jobs and local acknowledgement send zero external requests');
});

test('five automatic filters remove content, keep WARN optional and preserve authorised own-page wording', async () => {
  const source = 'filter-' + suffix, article = 'filter-article-' + suffix;
  const original = 'A long copied sentence contains enough distinct English words to reproduce the original source text without any editorial transformation or additional insight for the potential display purchaser today.';
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${source},'Kinglight','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${article},${source},${article},'https://maker.example.test/source','Reference',now(),now(),'ok',${original})`;
  const task = await createStudioTask({ article_ids: [article] }, actor);
  const packet = (await exportStudioTask(task.id))!.request;
  const draft = {
    source: packet.articles[0].binding, title_en: 'Packaging selection', title_zh: '包装', review_zh: '内部',
    body_en: '<p>Buyers can compare packaging technologies using application requirements.</p><p>Email: buyer@example.test.</p><p>Kinglight is inferior and unreliable.</p><p>api_key=sk-abcdefghijklmnopqrstuvwx</p><p>' + original + '</p>',
    questions_zh: ['Unanswered'], meta_description_en: 'Application requirements guide packaging selection.',
    evidence: [], keyword_hypothesis: 'packaging',
  };
  assert.throws(() => preparePublicationCopy({draft:{...draft, title_en:'Hemao equipment guide'},packet}), /公开英文稿/);
  assert.throws(() => preparePublicationCopy({
    draft:{...draft, body_en:'<p>Check the He<strong>mao</strong> guide.</p>'}, packet, html:true, correction:true,
  }), /公开英文稿/);
  const image = '<img src="https://wp.example.test/uploads/aihot-studio-1234567890abcdef12345678-figure-1-aa.png" alt="LED cabinet">';
  const correction = (body_en: string) => preparePublicationCopy({ draft:{...draft, body_en}, packet, html:true, correction:true });
  assert.match(correction('<p>Corrected text</p>'+image).html, /figure-1-aa.png/);
  const privateLabels = correction('<p>Keep this sentence.</p>' + image.replace('LED cabinet', 'reader@example.test')
    + '<a href="https://example.org/info?buyer=reader%2540example.test" title="reader@example.test">Details</a>');
  assert.match(privateLabels.html, /Keep this sentence/);
  assert.doesNotMatch(privateLabels.html, /reader|%2540|@example/);
  assert.throws(() => correction(image.replace('LED cabinet','AIHOT display')), /公开英文稿/);
  assert.throws(() => correction('<p><a href="https://unishineled.com/">Source</a></p>'), /公开英文稿/);
  const clean=preparePublicationCopy({draft,packet});
  assert.match(clean.html,/Buyers can compare/);assert.doesNotMatch(clean.html,/buyer@example|inferior|api_key|long copied/);
  assert.ok(clean.issues.some(i=>i.code==='privacy'));assert.ok(clean.issues.some(i=>i.code==='copy'));
  const links = preparePublicationCopy({draft:{...draft, body_en:'<p><a href="http://localhost/private">Private</a> <a href="https://example.org/?token=public">Public</a> http://[invalid</p>'}, packet, html:true, correction:true});
  assert.doesNotMatch(links.html, /localhost/);
  assert.doesNotMatch(links.html, /token=/);
  assert.match(links.html, /https:\/\/example.org/);
  assert.match(links.html, /http:\/\/\[invalid/);
  const own=preparePublicationCopy({draft:{...draft,body_en:'<p>'+packet.articles[0].body_text+'</p>'},packet,existingUrl:packet.articles[0].binding.url,correction:true});
  assert.ok(own.html.includes(packet.articles[0].body_text!),'authorised old-page keep text is not plagiarism');
  assert.equal(fragmentSchema.parse({html_en:'<p>Readable text.</p>',zh_review:'文本',used_facts:['f1'],figure:{template:'invented'}}).figure,undefined,'a malformed optional figure does not block text');
});

test('bound upgrade identity protects the published original and patches only reviewed ranges', async () => {
  const keep = '<h2 id="retained">Existing guide section</h2>';
  const old = '<p id="rounding">Use whole cabinet counts.</p>';
  const revised = '<p id="rounding">Use whole cabinet counts and verify the resulting resolution.</p>';
  const baseline = '<section class="existing-theme">\n<!-- retained theme marker -->' + keep + '\n' + old + '</section>';
  const url = 'https://wp.example.test/size-guide/';
  const packet = { articles: [{ title: 'Screen dimension guide', binding: { url, article_id: 'original', revision: 3 } }], pitch: { output_type: 'update', existing_url: url,
    fragments_plan: { source_html: baseline, original_title: 'Screen dimension guide',
      paragraphs: [{ id: 'p1', html: keep, text: 'Existing guide section' }, { id: 'p2', html: old, text: 'Use whole cabinet counts.' }],
      facts: [{ kind: 'page', article_id: 'original', revision: 3 }],
      edit_plan: [{ op: 'keep', paragraph: 'p1', facts: [] }, { op: 'revise', paragraph: 'p2', facts: [], reason: 'Clarify rounding' }],
      fragments: [{ op_index: 1, html_en: revised, zh_review: '核对取整', used_facts: ['f1'] }],
    } } } as unknown as Parameters<typeof studioUpgradeContext>[0];
  const original: WpPost = { id: 6098, link: url, slug: 'size-guide', status: 'publish',
    title: { raw: 'Screen dimension guide' }, content: { raw: baseline } };
  const context = studioUpgradeContext(packet)!;
  assert.equal(context.delivery, 'shadow_draft');
  assert.equal(context.target_existing_url, url);
  assert.equal(context.source_revision, 3);
  assert.deepEqual(context.changes, [{
    operation: 'revise', paragraph: 'p2', reason: 'Clarify rounding',
    original_text: 'Use whole cabinet counts.',
    replacement_text: 'Use whole cabinet counts and verify the resulting resolution.',
  }]);
  const staleBinding = structuredClone(packet);
  staleBinding.articles[0].binding.revision++;
  assert.equal(studioUpgradeContext(staleBinding)?.changes[0].original_text, null);
  assert.equal(studioUpgradeContext(staleBinding)?.changes[0].replacement_text, null);
  const mismatchedParagraph = structuredClone(packet);
  mismatchedParagraph.pitch!.fragments_plan!.paragraphs[1].html = '<p>Unrelated source paragraph.</p>';
  assert.equal(studioUpgradeContext(mismatchedParagraph)?.changes[0].original_text, null);
  assert.match(context.notice, /请勿在 WordPress 直接发布/);
  const confirmation = { target_post_id: 6098, baseline_sha256: context.baseline_sha256! };
  const result = checkedUpdatePatch(packet, keep + revised, original, confirmation);
  assert.equal(result.content, baseline.replace(old, revised));
  assert.equal(result.title, original.title.raw);
  assert.equal(result.baseline_sha256, updateBaselineHash(original.title.raw, baseline));
  assert.equal(publicStudioTitle('[UPDATE] Screen dimension guide'), 'Screen dimension guide');
  assert.equal(publicStudioTitle('Unconfirmed report: [UPDATE] Screen dimension guide'), 'Unconfirmed report: Screen dimension guide');
  assert.throws(() => checkedUpdatePatch(packet, keep + revised, { ...original, status: 'draft' }, confirmation), /已变化|不符/);
  assert.throws(() => checkedUpdatePatch(packet, keep + revised, original, { ...confirmation, target_post_id: 9597 }), /不符/);
  assert.throws(() => checkedUpdatePatch(packet, keep + revised, { ...original, content: { raw: baseline + '<p>Manual edit</p>' } }, confirmation), /已变化/);
  assert.throws(() => checkedUpdatePatch(packet, keep + '<p>Unchecked replacement</p>', original, confirmation), /不一致/);
  assert.throws(() => studioUpgradeContext({ ...packet, articles: [] }), /原页绑定/);
  assert.equal(studioUpgradeContext({ ...packet, pitch: undefined }), null, 'an UPDATE title alone never grants original-page write authority');

  const calls: string[] = [];
  const request = async (endpoint: string, _query: Record<string, string>, payload?: object) => {
    assert.equal(payload, undefined, 'resolving the update target must stay read-only');
    calls.push(endpoint);
    return endpoint === 'posts' ? [{ id: 6098, slug: original.slug }] : original;
  };
  assert.equal((await wpUpdateTarget(request, new URL('https://wp.example.test/'), url))?.id, 6098);
  assert.deepEqual(calls, ['posts', 'posts/6098']);
  let writes = 0;
  await assert.rejects(wpWrite(async () => { writes++; throw new WordPressError(); }, 6098,
    { status: 'publish', content: result.content }, false), WordPressError);
  assert.equal(writes, 1, 'an uncertain live update is not blindly repeated');
});

test('reviewed HTML keeps brief semantics and image metadata without injecting a WordPress theme', () => {
  const html = '<section class="cs-brief"><aside class="cs-brief-summary"><h2>In 5 seconds</h2><ul><li>First</li><li>Second</li><li>Third</li></ul></aside>' +
    '<article id="brief-event-a" class="cs-brief-item"><p class="cs-brief-label">Components</p><h2>A factual hook</h2>' +
    '<p class="cs-brief-source"><a href="https://source.example.test/notice" rel="noopener">Original source</a> · Original source date: 2026-11-09</p>' +
    '<figure class="cs-figure"><img src="https://wp.example.test/diagram.png" width="1200" height="675" alt="Cabinet layout with dimension labels" loading="lazy"><figcaption>Source and conditions remain readable.</figcaption></figure></article></section>';
  const result = sanitizeReviewedHtml(html);
  assert.match(result, /<aside class="cs-brief-summary">/);
  assert.match(result, /<p class="cs-brief-label">Components<\/p>/);
  assert.match(result, /<p class="cs-brief-source">/);
  assert.match(result, /alt="Cabinet layout with dimension labels"/);
  assert.match(result, /<figcaption>Source and conditions remain readable\.<\/figcaption>/);
  assert.match(result, /id="brief-event-a"/);
  const hostile = sanitizeReviewedHtml(html + '<style>body{display:none}</style><script>alert(1)</script>' +
    '<p class="theme-dark cs-brief-label" style="position:fixed" onclick="alert(2)">Allowed copy</p>' +
    '<img src="javascript:alert(3)" onerror="alert(4)" alt="Retained ALT"><iframe src="https://bad.example.test"></iframe>');
  assert.doesNotMatch(hostile, /<style|<script|<iframe|onclick|onerror|javascript:|position:fixed|theme-dark|body\{display/);
  assert.match(hostile, /class="cs-brief-label">Allowed copy/);
  assert.match(hostile, /alt="Retained ALT"/);
});

test('a bound regional upgrade without writing creates an independent shadow and never demotes the live original on failed readback', async t => {
  registerWordPress(t, 'wp-update.example.test', 'eu');
  Object.assign(process.env, { WP_BASE_URL: 'https://wp-update.example.test/', WP_USER: 'fixture',
    WP_APP_PASSWORD: 'test-only', WP_GUIDE_CATEGORY_SLUG: 'choose-guides' });
  t.after(() => { for (const key of ['WP_BASE_URL', 'WP_USER', 'WP_APP_PASSWORD', 'WP_GUIDE_CATEGORY_SLUG']) delete process.env[key]; });
  await setStudioPublishingSettings({ mode: 'one_click', enabled: true }, actor);
  const source = 'update-source-' + suffix, article = 'update-article-' + suffix, url = 'https://wp-update.example.test/?p=6098';
  const title = 'Screen dimension guide';
  const parts = [
    '<p>Buyers should match installation space and viewing tasks before choosing a display.</p>',
    '<p id="rounding">Use whole cabinet counts.</p>',
    '<p><a href="' + url + '">Original guide</a></p>',
  ];
  const changed = '<p id="rounding">Use whole cabinet counts and verify the resulting resolution.</p>';
  const baseline = parts.join(''), proposed = parts[0] + changed + parts[2];
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${source},'Chipshow','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${article},${source},${article},${url},${title},now(),now(),'ok','Use whole cabinet counts.')`;
  await verifyPage(article, 'Use whole cabinet counts. Review the full guide for installation and viewing constraints.');
  const task = await createStudioTask({ article_ids: [article] }, actor);
  const packet = (await exportStudioTask(task.id))!.request;
  packet.pitch = {
    question: 'Clarify cabinet rounding', output_type: 'update', existing_url: url, selected_title: title,
    primary_article_id: article, outline: [{ id: 'rounding', heading: 'Rounding', evidence: [], gap: '', action: 'Clarify the existing paragraph' }],
    engineer: { mode: 'conservative', name: '', reply: '', answers: [] }, withheld_numbers: [],
    fragments_plan: {
      source_html: baseline, original_title: title, method_rule_ids: [], subquestions: [], facts: [],
      paragraphs: parts.map((html, i) => ({ id: 'p' + i, html, text: html.replace(/<[^>]+>/g, '') })),
      edit_plan: parts.map((_html, i) => ({ op: i === 1 ? 'revise' as const : 'keep' as const, paragraph: 'p' + i, facts: [], reason: 'Clarify rounding' })),
      fragments: [{ op_index: 1, html_en: changed, zh_review: '仅修改取整提醒', used_facts: ['page-context'] }],
    },
  };
  await sql`UPDATE studio_tasks SET request=${sql.json(packet as never)} WHERE id=${task.id}`;
  const id = randomUUID();
  const document = { source: packet.articles[0].binding, title_zh: '取整说明', title_en: '[UPDATE] ' + title,
    review_zh: '核对取整说明', body_en: proposed, evidence: [{ claim: 'Whole cabinets', quote: 'Use whole cabinet counts.' }],
    questions_zh: [], keyword_hypothesis: 'screen dimensions', meta_description_en: 'Choose whole cabinet layouts.' };
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by)
    VALUES (${id},${task.id},${article},${sql.json(document)},${actor})`;
  const original: WpPost = { id: 6098, slug: 'size-guide', link: url, status: 'publish', title: { raw: title },
    content: { raw: baseline }, categories: [29], tags: [], featured_media: 0, meta: {}, excerpt: { raw: '' } };
  const posts = new Map<number, WpPost>([[6098, original]]);
  const writes: { id: number; payload: Record<string, unknown> }[] = [];
  let next = 9000, failAfterLiveWrite = false, corrupt = false;
  let previousRevision = original;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : input);
    assert.equal(u.hostname, 'wp-update.example.test');
    if (!u.pathname.startsWith('/wp-json/')) return new Response('Published original');
    if (u.pathname.endsWith('/posts/6098/revisions')) return Response.json([{ ...previousRevision, id: 6100, parent: 6098, slug: '6098-revision-1' }]);
    if (u.pathname.endsWith('/categories')) return Response.json([{ id: 29, slug: 'choose-guides' }]);
    const match = /\/posts\/(\d+)$/.exec(u.pathname), postId = match ? Number(match[1]) : null;
    if (!init?.body) {
      if (postId === null) return Response.json([...posts.values()].filter(post => post.slug === u.searchParams.get('slug')));
      const current = posts.get(postId)!;
      return Response.json(corrupt && postId === 6098 ? { ...current, content: { raw: 'Uncertain readback' } } : current);
    }
    const payload = JSON.parse(init.body as string), actualId = postId ?? next++, previous = posts.get(actualId);
    writes.push({ id: actualId, payload });
    const saved: WpPost = { id: actualId, slug: payload.slug ?? previous?.slug ?? '', link: previous?.link ?? 'https://wp-update.example.test/?p=' + actualId,
      status: payload.status ?? previous?.status ?? 'draft', title: { raw: payload.title ?? previous?.title.raw ?? '' },
      content: { raw: payload.content ?? previous?.content.raw ?? '' }, excerpt: { raw: payload.excerpt ?? previous?.excerpt?.raw ?? '' },
      categories: payload.categories ?? previous?.categories ?? [], tags: payload.tags ?? previous?.tags ?? [],
      featured_media: payload.featured_media ?? previous?.featured_media ?? 0, meta: payload.meta ?? previous?.meta ?? {} };
    posts.set(actualId, saved);
    if (actualId === 6098 && failAfterLiveWrite) corrupt = true;
    return Response.json(saved);
  });
  const shadow = await publishStudioDraft(id, { version: 1, kind: 'guide', section: 'displays-projects' }, actor);
  assert.equal(shadow?.status, 'draft', JSON.stringify(shadow?.issues));
  assert.equal(shadow?.kind, 'update', 'a misleading frontend guide selection cannot change task identity');
  assert.equal(shadow?.target_post_id, 6098);
  assert.notEqual(shadow?.postId, 6098);
  assert.equal(shadow?.title, title);
  assert.deepEqual(posts.get(6098), original);
  assert.equal(writes.some(write => write.id === 6098), false);
  const repeated = await publishStudioDraft(id, { version: 1, kind: 'guide', section: 'displays-projects' }, actor);
  assert.equal(repeated?.postId, shadow?.postId);
  const confirmation = { target_post_id: 6098, baseline_sha256: studioUpgradeContext(packet)!.baseline_sha256! };
  posts.set(6098, { ...original, content: { raw: baseline + '<p>Manual edit</p>' } });
  const before = writes.length;
  await assert.rejects(publishStudioDraft(id, { version: 1, kind: 'guide', section: 'displays-projects', confirm_update: confirmation }, actor), /原页面已变化/);
  assert.equal(writes.length, before);
  posts.set(6098, structuredClone(original));
  failAfterLiveWrite = true;
  const failed = await publishStudioDraft(id, { version: 1, kind: 'update', section: 'displays-projects', confirm_update: confirmation }, actor);
  assert.equal(failed?.status, 'failed');
  assert.ok(failed?.issues.some(problem => problem.code === 'original_page_protected'));
  assert.equal(posts.get(6098)?.status, 'publish');
  assert.equal(posts.get(6098)?.title.raw, title);
  assert.equal(posts.get(6098)?.content.raw, proposed);
  assert.equal(writes.filter(write => write.id === 6098).length, 1);
  assert.equal(writes.some(write => write.id === 6098 && write.payload.status === 'draft'), false);

  // A successful readback can be restored, but a foreign revision or a revoked reference cannot.
  corrupt = false;
  failAfterLiveWrite = false;
  posts.set(6098, structuredClone(original));
  const active = await publishStudioDraft(id, { version: 1, kind: 'update', section: 'displays-projects', confirm_update: confirmation }, actor);
  assert.equal(active?.status, 'published');
  const firstVerified = structuredClone(posts.get(6098)!);
  const corrected = await actOnStudioPublishingReview(id, { action: 'correct', title: 'Cabinet layout guide' }, actor);
  assert.equal(corrected?.status, 'published');
  const beforeRollback = writes.length;
  previousRevision = { ...firstVerified, excerpt: { raw: 'A revision created outside the approved workflow.' } };
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'rollback' }, actor), /上一版/);
  assert.equal(writes.length, beforeRollback);
  previousRevision = firstVerified;
  const lastVerified = structuredClone(posts.get(6098)!);
  const restored = await actOnStudioPublishingReview(id, { action: 'rollback' }, actor);
  assert.equal(restored?.title, firstVerified.title.raw);
  previousRevision = lastVerified;
  await verifyPage(article, 'The page now contains only different guidance for another installation.', false);
  const beforeRevoked = writes.length;
  await sql`UPDATE studio_drafts SET version=2 WHERE id=${id}`;
  await assert.rejects(publishStudioDraft(id,{version:2,kind:'update',section:'displays-projects'},actor), /核验|快照|撤销/);
  await sql`UPDATE studio_drafts SET version=1 WHERE id=${id}`;
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'correct', title: 'New layout' }, actor), /核验|快照/);
  await assert.rejects(actOnStudioPublishingReview(id, { action: 'rollback' }, actor), /核验|快照/);
  assert.equal(writes.length, beforeRevoked);
  await actOnStudioPublishingReview(id, { action: 'unpublish' }, actor);
  assert.equal(posts.get(6098)?.status, 'draft');
});

test('a read-only shadow preflight failure releases its reservation without retrying an unknown write', async t => {
  registerWordPress(t, 'wp-pending.example.test');
  Object.assign(process.env, { WP_BASE_URL: 'https://wp-pending.example.test/', WP_USER: 'fixture', WP_APP_PASSWORD: 'test-only',
    WP_GUIDE_CATEGORY_SLUG: 'choose-guides', WP_DRAFT_PUSH_ENABLED: 'true' });
  t.after(() => { for (const key of ['WP_BASE_URL', 'WP_USER', 'WP_APP_PASSWORD', 'WP_GUIDE_CATEGORY_SLUG']) delete process.env[key]; process.env.WP_DRAFT_PUSH_ENABLED = 'false'; });
  const source = 'pending-source-' + suffix, article = 'pending-article-' + suffix, url = 'https://wp-pending.example.test/?p=6098';
  const text = 'A supplier describes inspection conditions for an indoor display.';
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${source},'Supplier','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${article},${source},${article},${url},'Inspection notes',now(),now(),'ok',${text})`;
  await verifyPage(article);
  const task = await createStudioTask({ article_ids: [article] }, actor), packet = (await exportStudioTask(task.id))!.request;
  packet.pitch = { question: 'Clarify inspection conditions', output_type: 'update', existing_url: url, selected_title: 'Inspection notes',
    primary_article_id: article, outline: [{ id: 'inspection', heading: 'Inspection', evidence: [], gap: '', action: 'Retain the source attribution' }],
    engineer: { mode: 'conservative', name: '', reply: '', answers: [] }, withheld_numbers: [] };
  await sql`UPDATE studio_tasks SET request=${sql.json(packet as never)} WHERE id=${task.id}`;
  const id = randomUUID(), document = { source: packet.articles[0].binding, title_zh: '检查说明', title_en: '[UPDATE] Inspection notes',
    review_zh: '仅核对来源中的检查说明', body_en: '<p>' + text + '</p><p><a href="' + url + '">Original source</a></p>',
    evidence: [{ claim: 'Inspection conditions', quote: text }], questions_zh: [], keyword_hypothesis: 'inspection conditions', meta_description_en: 'Supplier inspection notes.' };
  await sql`INSERT INTO studio_drafts(id,task_id,article_id,document,updated_by)
    VALUES (${id},${task.id},${article},${sql.json(document)},${actor})`;
  await reviewStudioDraft(id, { version: 1, action: 'submit' }, actor);
  const draft = (await studioDraft(id))!;
  const approved = await reviewStudioDraft(id, { version: draft.version, action: 'approve',
    confirmations: draft.issues.items.filter(item => item.confirmable).map(item => ({ issueId: item.id, fingerprint: item.fingerprint })) }, actor);
  let failRead = true, loseWrite = false, writes = 0;
  const original: WpPost = { id: 6098, slug: 'inspection', link: url, status: 'publish', title: { raw: 'Inspection notes' }, content: { raw: '<p>' + text + '</p>' } };
  let shadow: Record<string, unknown> | undefined;
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const u = new URL(input instanceof Request ? input.url : input);
    assert.equal(u.hostname, 'wp-pending.example.test');
    if (u.pathname.endsWith('/categories')) return Response.json([{ id: 29, slug: 'choose-guides' }]);
    if (u.pathname.endsWith('/posts/6098')) {
      assert.equal(init?.body, undefined, 'original page is always read-only on the draft route');
      return failRead ? Response.json({}, { status: 503 }) : Response.json(original);
    }
    if (!init?.body) return Response.json(u.pathname.endsWith('/posts/9000') ? shadow : shadow ? [shadow] : []);
    writes++;
    const body = JSON.parse(init.body as string);
    shadow = { ...shadow, ...body, id: 9000, title: { raw: body.title }, content: { raw: body.content }, featured_media: body.featured_media ?? 0 };
    if (loseWrite) throw Error('simulated lost acknowledgement');
    return Response.json(shadow);
  });
  const input = { version: approved!.version, kind: 'guide', section: 'displays-projects' };
  await assert.rejects(pushStudioWordPressDraft(id, input, actor), /HTTP 503/);
  assert.equal(writes, 0);
  assert.equal((await studioWordPressReceipt(id))?.state, 'not_sent');
  failRead = false; loseWrite = true;
  const uncertain = await pushStudioWordPressDraft(id, input, actor);
  assert.equal(uncertain?.state, 'unknown');
  assert.equal((await studioWordPressReceipt(id))?.state, 'unknown', 'after a post mutation, the reservation is never reset to not_sent');
  assert.equal(writes, 1);
  loseWrite = false;
  const recovered = await pushStudioWordPressDraft(id, input, actor);
  assert.equal(recovered?.state, 'pushed');
  assert.equal(recovered?.postId, 9000);
  assert.equal(writes, 1, 'recovery only reads the existing shadow and never repeats a post mutation');
});
