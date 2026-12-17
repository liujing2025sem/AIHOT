import { tag } from './setup.ts';
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { unzipSync, strFromU8 } from 'fflate';
import { sql, closeDb } from '@aihot/backend/db';
import { stopBoss } from '@aihot/backend/jobs/queue';
import { listDistributionChannels, registerDistributionChannels } from '@aihot/backend/studio/geo-v5-service';
import {
  createStudioTask, exportStudioTask, receiveStudioTask, studioDraft,
  saveStudioDraft, reviewStudioDraft, exportStudioDraft,
} from '@aihot/backend/studio/studio';

const suffix = tag(), source = `v5-exp-${suffix}`, article = `v5-item-${suffix}`, actor = 'test:v5-export';

before(async () => {
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${source},'LED source','web_list',false)`;
  await sql`INSERT INTO articles(id,source_id,identity_key,url,title,discovered_at,timeline_at,body_status,body_text)
    VALUES (${article},${source},${article},${`https://example.com/${article}`},'LED driver launch',now(),now(),'ok',
      'At full 64-scan, the stated refresh rate is 15360 Hz. Samples are expected in Q4.')`;
});

after(async () => {
  await stopBoss();
  await closeDb();
});

test('approved Studio draft exports synchronized MD/HTML/DOCX and marks off-site channels stale on parent revision', async () => {
  const task = await createStudioTask({ article_ids: [article] }, actor);
  const pack = (await exportStudioTask(task.id))!;
  const a = pack.request.articles[0]!;
  const draftInput = {
    source: a.binding, title_zh: 'LED驱动器样品计划', review_zh: '厂商表示将于第四季度送样。',
    title_en: 'LED driver sample plan', body_en: `Samples are expected in Q4. Source: ${a.binding.url}`,
    evidence: [{ claim: '送样尚未完成', quote: 'Samples are expected in Q4.' }],
    questions_zh: ['核实当前送样阶段'], keyword_hypothesis: 'LED display driver',
    meta_description_en: 'Driver sample timing and scan conditions.',
  };
  await receiveStudioTask(task.id, {
    task_id: task.id, run_id: `run-${suffix}`,
    producer: { agent_id: 'test-agent', model: null, input_files: ['request.json'] },
    decisions: [{ article_id: article, decision: 'KEEP', reason_zh: '直接涉及LED驱动器' }],
    drafts: [draftInput],
  }, actor);
  const [row] = await sql<{ id: string }[]>`SELECT id FROM studio_drafts WHERE task_id=${task.id}`;
  let d = (await studioDraft(row!.id))!;
  await assert.rejects(exportStudioDraft(d.id, 'docx'), /审稿/);
  await reviewStudioDraft(d.id, { version: d.version, action: 'submit' }, actor);
  d = (await studioDraft(row!.id))!;
  await reviewStudioDraft(d.id, {
    version: d.version, action: 'approve', english_reviewed: true, note: '已核对原文',
    confirmations: d.issues.items.filter(i => i.confirmable).map(i => ({ issueId: i.id, fingerprint: i.fingerprint })),
  }, actor);
  d = (await studioDraft(row!.id))!;
  await assert.rejects(exportStudioDraft(d.id, 'docx', d.version + 1), /版本已更新/);
  const word = (await exportStudioDraft(d.id, 'docx', d.version))!;
  assert.equal(word.extension, 'docx');
  assert.equal(word.type, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  const documentXml = strFromU8(unzipSync(word.body)['word/document.xml']!);
  assert.match(documentXml, /LED driver sample plan/);
  assert.match(documentXml, /Meta description:/);
  assert.doesNotMatch(documentXml, /AIHOT|LED驱动器样品计划/i);
  const canonicalUrl = 'https://www.chipshow.com/led-driver/';
  await registerDistributionChannels(sql, 'global', {
    canonicalUrl, draftId: d.id, draftVersion: d.version,
    entries: [{ channel: 'linkedin', url: 'https://linkedin.com/posts/led-driver', backlink: canonicalUrl,
      source: 'linkedin', publishedAt: '2026-01-01' }],
  }, actor);
  assert.equal((await listDistributionChannels(sql, 'global')).entries.find(r => r.draftId === d.id)?.status, 'ACTIVE');
  await saveStudioDraft(d.id, { ...draftInput, version: d.version, title_zh: '再次修改' }, actor);
  assert.equal((await listDistributionChannels(sql, 'global')).entries.find(r => r.draftId === d.id)?.status, 'STALE_PARENT_REVISION');
});
