import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { gate, tag } from './setup.ts';
import { closeDb, sql } from '@aihot/backend/db';
import { config } from '@aihot/backend/config';
import { requireVerifiedMaterials, verifyMaterial } from '@aihot/backend/editorial/verified-material';
import { createStudioTask, exportStudioTask, exportStudioDraft, receiveStudioTask, reviewStudioDraft, studioDraft, studioMaterial, studioOverview } from '@aihot/backend/studio/studio';
import { sha256 } from '@aihot/backend/lib/ids';

after(closeDb);

test('a source check belongs to the matching revision, cannot backdate a source, and is invalidated by a mismatch', async t => {
  const id = 'verified-' + tag();
  const url = 'https://supplier.example/articles/' + id;
  const body = 'The manufacturer describes the conditions for the sample inspection.';
  const html = '<html><head><title>Inspection</title></head><body><main>' + body + '</main></body></html>';
  const actor = 'test:verification';
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${id},'Supplier','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${id},${id},${id},${url},'Inspection',now(),now(),'ok',${body})`;
  let count = 0;
  const page = async (address:string) => {
    assert.equal(address,url); count++;
    return { url, status:200, headers:new Headers({'content-type':'text/html'}),body:Buffer.from(html),text:()=>html,truncated:false };
  };
  const off = t.mock.getter(config,'collectEnabled',()=>false);
  await assert.rejects(verifyMaterial(id,actor,page),/采集安全阀/);
  off.mock.restore();
  assert.equal(count,0);
  assert.equal((await studioMaterial(id))!.editorial_verified_at,null);
  await sql`UPDATE articles SET published_at=now() WHERE id=${id}`;
  const invented = await verifyMaterial(id,actor,page);
  assert.equal(invented?.verified,false);
  assert.match(invented!.notice,/日期/);
  await sql`UPDATE articles SET published_at=NULL WHERE id=${id}`;
  const check = await verifyMaterial(id,actor,page);
  assert.equal(count,2);
  assert.ok(check?.verified && check.receipt);
  assert.equal(check.receipt.content_sha256,sha256(Buffer.from(html)));
  assert.equal(check.receipt.source_published_at,'UNKNOWN');
  assert.equal(check.receipt.anchor_quote,body);
  const list = await studioOverview();
  assert.equal(list.rows.find(r=>r.id===id)?.editorial_verified_at,check.receipt.editorial_verified_at);
  const task = await createStudioTask({article_ids:[id]},actor);
  const { request } = (await exportStudioTask(task.id))!;
  const binding = request.articles[0]!.binding;
  assert.equal(binding.editorial_verified_at,check.receipt.editorial_verified_at);
  assert.equal(binding.published_at,null);
  await requireVerifiedMaterials(request,[id],sql);
  await receiveStudioTask(task.id,{
    task_id:task.id,run_id:'received-'+id,producer:{agent_id:'editor-fixture',model:null,input_files:['request.json']},
    decisions:[{article_id:id,decision:'KEEP',reason_zh:'供应商提供验货说明'}],
    drafts:[{source:binding,title_zh:'验货说明',review_zh:'供应商说明了验货条件。',title_en:'Inspection conditions',
      body_en:body + ' Source: ' + url,evidence:[{claim:'Inspection conditions',quote:body}],
      questions_zh:[],keyword_hypothesis:'inspection',meta_description_en:'Check the supplier inspection conditions.'}],
  },actor);
  const [draft] = await sql`SELECT id,version FROM studio_drafts WHERE task_id=${task.id}`;
  await reviewStudioDraft(draft.id,{version:draft.version,action:'submit'},actor);
  const reviewing = (await studioDraft(draft.id))!;
  await reviewStudioDraft(draft.id,{version:reviewing.version,action:'approve',english_reviewed:true,
    confirmations:reviewing.issues.items.filter(i=>i.confirmable).map(i=>({issueId:i.id,fingerprint:i.fingerprint}))},actor);
  assert.ok((await exportStudioDraft(draft.id,'docx'))!.body.length > 0);
  // Even a repeated mismatch has a newer observation than a delayed snapshot of the original.
  for (const state of ['verified','already revoked','no previous receipt']) {
    if (state==='no previous receipt') await sql`UPDATE articles SET editorial_source=NULL WHERE id=${id}`;
    const started=gate(), resume=gate();
    const late = verifyMaterial(id,actor,async address=>{
      const previous = await page(address);
      started.open();
      await resume.promise;
      return previous;
    });
    await started.promise;
    const changed = html.replace('manufacturer','retailer');
    const fail = await verifyMaterial(id,actor,async u=>({...await page(u),body:Buffer.from(changed),text:()=>changed}));
    assert.equal(fail?.verified,false);
    resume.open();
    await assert.rejects(late,/核验期间/,state);
    assert.equal((await studioMaterial(id))!.editorial_verified_at,null);
    if (state==='no previous receipt') continue;
    await assert.rejects(requireVerifiedMaterials(request,[id],sql),/失效/);
    await assert.rejects(exportStudioDraft(draft.id,'docx'), /失效/);
    await assert.rejects(exportStudioDraft(draft.id,'html'), /失效/);
  }
  await assert.rejects(verifyMaterial(id,actor,async u => {
    await sql`UPDATE articles SET revision=revision+1 WHERE id=${id}`;
    return page(u);
  }),/核验期间/);
  assert.equal((await studioMaterial(id))!.editorial_verified_at,null);
});

test('review separates adopted evidence from candidates and never rewrites a dispatched request', async () => {
  const prefix = 'n3-' + tag();
  const actor = 'test:n3';
  const makeArt = async (suffix: string, body: string) => {
    const id = `${prefix}-${suffix}`;
    const url = `https://supplier.example/articles/${id}`;
    await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${id},'Supplier','web_list',false)`;
    await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
      VALUES (${id},${id},${id},${url},${'Doc ' + suffix},now(),now(),'ok',${body})`;
    const html = `<html><head><title>Doc ${suffix}</title></head><body><main>${body}</main></body></html>`;
    const fetcher = async (addr: string) => ({
      url: addr, status: 200, headers: new Headers({ 'content-type': 'text/html' }),
      body: Buffer.from(html), text: () => html, truncated: false,
    });
    return { id, url, body, html, fetcher };
  };

  const adopted = await makeArt('adopted', 'Adopted supplier specification for fixture inspection.');
  const candidate = await makeArt('candidate', 'Unused candidate specification held in reserve.');

  // Another writer can still hold the packet after export. Verify the material without rewriting the dispatched version.
  const dispatched = await createStudioTask({article_ids:[adopted.id]}, actor);
  const before = (await exportStudioTask(dispatched.id))!.request;
  const vRes = await verifyMaterial(adopted.id, actor, adopted.fetcher);
  assert.ok(vRes?.verified && vRes.receipt);
  assert.deepEqual((await exportStudioTask(dispatched.id))!.request, before);
  const waitingTask = await createStudioTask({article_ids:[adopted.id,candidate.id]}, actor);
  const fresh = (await exportStudioTask(waitingTask.id))!.request;
  const binding = fresh.articles.find(a => a.binding.article_id === adopted.id)!.binding;
  assert.equal(binding.editorial_verified_at, vRes.receipt.editorial_verified_at);
  assert.equal(fresh.articles.find(a => a.binding.article_id === candidate.id)!.binding.editorial_verified_at, undefined);
  await receiveStudioTask(waitingTask.id, {
    task_id: waitingTask.id, run_id: 'n3-run-' + prefix,
    producer: { agent_id: 'editor-fixture', model: null, input_files: ['request.json'] },
    decisions: [
      { article_id: adopted.id, decision: 'KEEP', reason_zh: '采用' },
      { article_id: candidate.id, decision: 'SKIP', reason_zh: '备选未使用' },
    ],
    drafts: [{
      source: binding, title_zh: '核验摘要测试', review_zh: '采用供应商说明。',
      title_en: 'Adopted specification', body_en: `${adopted.body} Source: ${adopted.url}`,
      evidence: [{ claim: 'Adopted spec', quote: adopted.body }],
      questions_zh: [], keyword_hypothesis: 'spec', meta_description_en: 'Adopted specification summary.',
    }],
  }, actor);
  const [draftRow] = await sql`SELECT id,version FROM studio_drafts WHERE task_id=${waitingTask.id}`;

  // 1. Valid adopted + unverified candidate.
  const d1 = (await studioDraft(draftRow.id))!;
  assert.equal(d1.evidence_summary.adopted_total, 1);
  assert.equal(d1.evidence_summary.adopted_ready, 1);
  assert.equal(d1.evidence_summary.adopted[0]!.state, 'valid');
  assert.equal(d1.evidence_summary.candidates.length, 1);
  assert.equal(d1.evidence_summary.candidates[0]!.state, 'unverified');

  // 2. Transient server 503 -> pending state (does not revoke, nor mutate received draft).
  await verifyMaterial(adopted.id, actor, async addr => ({
    url: addr, status: 503, headers: new Headers({ 'content-type': 'text/html' }),
    body: Buffer.from('Service Unavailable'), text: () => 'Service Unavailable', truncated: false,
  }));
  const dPending = (await studioDraft(draftRow.id))!;
  assert.equal(dPending.evidence_summary.adopted[0]!.state, 'pending');
  assert.equal(dPending.evidence_summary.adopted_ready, 0);

  // 3. Definitive 404 -> revoked state.
  await verifyMaterial(adopted.id, actor, async addr => ({
    url: addr, status: 404, headers: new Headers({ 'content-type': 'text/html' }),
    body: Buffer.from('Not Found'), text: () => 'Not Found', truncated: false,
  }));
  const dRevoked = (await studioDraft(draftRow.id))!;
  assert.equal(dRevoked.evidence_summary.adopted[0]!.state, 'revoked');

  // 4. Revision change -> changed_revision state.
  await sql`UPDATE articles SET revision=revision+1 WHERE id=${adopted.id}`;
  const dChanged = (await studioDraft(draftRow.id))!;
  assert.equal(dChanged.evidence_summary.adopted[0]!.state, 'changed_revision');

  // 5. Legacy unstamped approved draft is STILL blocked on delivery if its same-revision source was revoked.
  const legacy = await makeArt('legacy', 'Legacy unstamped material specification for review.');
  const legacyTask = await createStudioTask({ article_ids: [legacy.id] }, actor);
  const legacyReq = (await exportStudioTask(legacyTask.id))!.request;
  const legacyBinding = legacyReq.articles[0]!.binding;
  assert.equal(legacyBinding.editorial_verified_at, undefined);
  await receiveStudioTask(legacyTask.id, {
    task_id: legacyTask.id, run_id: 'n3-legacy-' + prefix,
    producer: { agent_id: 'editor-fixture', model: null, input_files: ['request.json'] },
    decisions: [{ article_id: legacy.id, decision: 'KEEP', reason_zh: '采用' }],
    drafts: [{
      source: legacyBinding, title_zh: '旧任务测试', review_zh: '旧任务材料。',
      title_en: 'Legacy spec', body_en: `${legacy.body} Source: ${legacy.url}`,
      evidence: [{ claim: 'Legacy spec', quote: legacy.body }],
      questions_zh: [], keyword_hypothesis: 'legacy', meta_description_en: 'Legacy spec summary.',
    }],
  }, actor);
  const [legacyDraft] = await sql`SELECT id,version FROM studio_drafts WHERE task_id=${legacyTask.id}`;
  await reviewStudioDraft(legacyDraft.id, { version: legacyDraft.version, action: 'submit' }, actor);
  const legacyRev = (await studioDraft(legacyDraft.id))!;
  await reviewStudioDraft(legacyDraft.id, {
    version: legacyRev.version, action: 'approve', english_reviewed: true,
    confirmations: legacyRev.issues.items.filter(i => i.confirmable).map(i => ({ issueId: i.id, fingerprint: i.fingerprint })),
  }, actor);
  // An internal copy remains available, but a public-facing export requires the exact reviewed receipt.
  assert.match((await exportStudioDraft(legacyDraft.id,'review'))!.body, /INTERNAL_REVIEW_ONLY/);
  await assert.rejects(exportStudioDraft(legacyDraft.id,'html'), /核验/);
  await verifyMaterial(legacy.id, actor, legacy.fetcher);
  await assert.rejects(exportStudioDraft(legacyDraft.id, 'docx'), /核验/);
  await verifyMaterial(legacy.id,actor,async url=>({
    url,status:503,headers:new Headers({'content-type':'text/html'}),body:Buffer.from('Busy'),text:()=> 'Busy',truncated:false,
  }));
  await assert.rejects(exportStudioDraft(legacyDraft.id, 'md'), /暂挂|核验/);
  assert.equal((await studioDraft(legacyDraft.id))!.evidence_summary.adopted[0]!.state, 'pending');
  await verifyMaterial(legacy.id, actor, async addr => ({
    url: addr, status: 404, headers: new Headers({ 'content-type': 'text/html' }),
    body: Buffer.from('Not Found'), text: () => 'Not Found', truncated: false,
  }));
  await assert.rejects(exportStudioDraft(legacyDraft.id, 'html'), /已被撤销/);
  const approved = (await studioDraft(legacyDraft.id))!;
  const sync = (version: number) => reviewStudioDraft(legacyDraft.id, {version,action:'sync_evidence'}, actor);
  await assert.rejects(sync(approved.version), /撤销|失效|核验/);
  const [originalRecord] = await sql`SELECT response_hash,request,response FROM studio_tasks WHERE id=${legacyTask.id}`;
  const restored = await verifyMaterial(legacy.id, actor, legacy.fetcher);
  const rebound = (await sync(approved.version))!;
  assert.equal(rebound.version, approved.version + 1);
  assert.equal(rebound.status, 'in_review');
  assert.deepEqual((await sql`SELECT response_hash,request,response FROM studio_tasks WHERE id=${legacyTask.id}`)[0], originalRecord);
  const freshDraft = (await studioDraft(legacyDraft.id))!;
  assert.equal(freshDraft.document.source.editorial_verified_at,restored!.receipt!.editorial_verified_at);
  assert.equal(freshDraft.evidence_summary.adopted_ready, 1);
  assert.equal(freshDraft.document.body_en,approved.document.body_en);
  assert.deepEqual(freshDraft.confirmed_issues,[]);
  assert.equal((await sync(freshDraft.version))!.version, freshDraft.version);
  await assert.rejects(sync(approved.version), /版本已更新/);
  await assert.rejects(exportStudioDraft(legacyDraft.id,'html'),/审稿/);
  await reviewStudioDraft(legacyDraft.id, {version:freshDraft.version,action:'approve',english_reviewed:true,
    confirmations:freshDraft.issues.items.filter(i=>i.confirmable).map(i=>({issueId:i.id,fingerprint:i.fingerprint}))}, actor);
  assert.ok((await exportStudioDraft(legacyDraft.id,'html'))!.body.includes(restored!.receipt!.editorial_verified_at));
  assert.equal((await sql`SELECT count(*)::int AS n FROM receipts WHERE subject LIKE ${'%' + legacyDraft.id + '%'}`)[0].n,0);
  await sql`UPDATE articles SET revision=revision+1 WHERE id=${legacy.id}`;
  await assert.rejects(sync((await studioDraft(legacyDraft.id))!.version), /已变化|已变更|失效|更新/);
});
