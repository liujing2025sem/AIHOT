// Manual observations reuse the audit log. Missing observations never mean no human edits.
import { z } from 'zod';
import type { DraftStatus, ReviewObservationCategory } from '@aihot/contracts/studio-ledger';
import { sql, type Db } from '../db.ts';
import type { EditorialDraft, EditorialConfirmation, EditorialIssues, Packet } from '@aihot/contracts/studio-handoff';
import { editorialTopic, publicEnglishFindings } from '@aihot/site/editorial';
import { refreshedBindings } from '../editorial/verified-material.ts';
import { evaluateDraft } from './editorial-gate.ts';
import { syncBriefSources } from './studio-brief-content.ts';
import { draftContext } from './studio-handoff.ts';
import { renderedCopyText } from './studio-reviewed-html.ts';
import { audit, Conflict } from '../audit.ts';
import { sha256 } from '../lib/ids.ts';

export const documentIdentity = (d: Record<string, unknown>) => sha256(JSON.stringify([d.title_zh,d.title_en,d.review_zh,d.body_en,d.meta_description_en,d.keyword_hypothesis,d.news_status??'reported',d.questions_zh??[],d.source,d.figures??[],d.brief??null,...(d.evidence_sync?[d.evidence_sync]:[])]));
export async function currentDraftGate(packet: Packet, draft: EditorialDraft, id: string, db: Db = sql, chineseStale = false) {
  const history=await db`SELECT document->>'body_en' AS en,document->>'review_zh' AS zh FROM studio_drafts WHERE status='approved' AND id<>${id}`;
  const article=packet.articles.find(a=>a.binding.article_id===draft.source.article_id);
  const topic=editorialTopic(`${article?.title ?? ''}\n${article?.body_text ?? ''}`);
  const gate=evaluateDraft(packet,draft,{reviewLanguage:chineseStale?'en':undefined,publishedTexts:history.flatMap(r=>[r.en,r.zh]).filter(Boolean),newTopic:!!topic&&!history.some(r=>editorialTopic(`${r.en}\n${r.zh}`)===topic)});
  const findings=[...gate.findings];
  if(!draft.brief&&!draft.body_en.includes(draft.source.url)&&!(packet.pitch?.fragments_plan&&packet.pitch.output_type==='update'))findings.push({ruleId:'D1',severity:'BLOCK',field:'body_en',start:0,end:Math.min(300,draft.body_en.length),quote:draft.body_en.slice(0,300),reason:'英文稿缺少绑定原文链接；可以继续保存，交付前须补回出处。'});
  for (const issue of publicEnglishFindings(draft, packet.writing?.site, renderedCopyText))
    findings.push({ ruleId: 'D1', severity: 'BLOCK', ...issue });
  return {...gate,findings,blocked:findings.some(f=>f.severity==='BLOCK')};
}
function matchingConfirmations(issues: EditorialIssues, records: unknown): EditorialConfirmation[] {
  if (!Array.isArray(records)) return [];
  return records.filter(c=>c&&issues.items.some(i=>i.confirmable&&i.id===c.issueId&&i.fingerprint===c.fingerprint));
}
export async function priorConfirmations(id: string, issues: EditorialIssues, db: Db = sql) {
  const [record]=await db`SELECT after FROM audit_log WHERE subject=${`studio-draft:${id}`} AND action IN ('studio.draft.confirm','studio.draft.approve','studio.draft.sync-evidence') ORDER BY created_at DESC,id DESC LIMIT 1`;
  return matchingConfirmations(issues,record?.after?.confirmations);
}

/** Explicitly synchronize one draft. No task writes, provider calls, or reuse of earlier approval. */
export async function syncDraftEvidence(row: {id:string; version:number; task_id:string; status:string; document:Record<string,unknown>}, actor:string, tx:Db) {
  const [task] = await tx`SELECT request FROM studio_tasks WHERE id=${row.task_id} FOR SHARE`;
  const { packet, draft } = draftContext(task.request, row.document);
  const bindings = await refreshedBindings(packet, draft, tx);
  const byId = new Map(bindings.map(b => [b.article_id,b]));
  let changed = false;
  for (const article of packet.articles) {
    const next = byId.get(article.binding.article_id);
    if (!next || article.binding.editorial_verified_at === next.editorial_verified_at) continue;
    article.binding = next;
    changed = true;
  }
  if (!changed) return {id:row.id,status:row.status,version:row.version};
  const next = draft.brief ? syncBriefSources(draft,packet) : {...draft,source:byId.get(draft.source.article_id)!};
  const gate = await currentDraftGate(packet,next,row.id,tx);
  const document = {...row.document, source:next.source, body_en:next.body_en, brief:next.brief,
    evidence_sync:bindings, editorial_gate:gate};
  await tx`UPDATE studio_drafts SET document=${tx.json(document)},version=version+1,status='in_review',
    updated_by=${actor},updated_at=now(),reviewed_by=NULL,reviewed_at=NULL WHERE id=${row.id}`;
  await audit(actor,'studio.draft.sync-evidence',`studio-draft:${row.id}`,null,
    {version:row.version,status:row.status,source:draft.source,bindings:row.document.evidence_sync},
    {version:row.version+1,status:'in_review',source:next.source,bindings,confirmations:[]},{db:tx});
  return {id:row.id,status:'in_review',version:row.version+1};
}

export const reviewObservationCategorySchema = z.enum(['verify_source', 'rewrite_candidate', 'ui_operation', 'specialist_check']);
export const observation = z.object({ version:z.number().int().positive(),substantive:z.boolean(),categories:z.array(z.enum(['fact','attribution','conclusion','title','format'])),
  category: reviewObservationCategorySchema.nullable().optional(),
  minutes:z.number().finite().min(0).max(1440).nullable(),full_review:z.boolean(),missed_block:z.boolean(),major_fact_error:z.boolean(),note:z.string().trim().min(1).max(3000) });

type ReviewDraft = { id: string; status: DraftStatus; document: Record<string, unknown> };
type ReviewRecord = { subject: string; after: z.infer<typeof observation> & { document_hash: string }; created_at: Date | string };
type ReviewSubmission = { subject: string; after: { document_hash?: unknown } | null };
type ReviewPolicy = { tier: number; backtest_confirmed: boolean; started_at?: string | null };

export function evaluateStudioReviewMetrics(drafts: ReviewDraft[], records: ReviewRecord[], submissions: ReviewSubmission[],
  policy: ReviewPolicy = { tier: 30, backtest_confirmed: false }) {
  const latestObservations = new Map(records.map(r => [r.subject, r]));
  const latestSubmissions = new Map(submissions.map(s => [s.subject, s]));
  const reviews: ReviewRecord[] = [];
  let totalDrafts = 0;
  for (const draft of drafts) {
    const subject = 'studio-draft:' + draft.id;
    const submitted = latestSubmissions.get(subject);
    const currentHash = documentIdentity(draft.document);
    const lastSubmittedHash = submitted?.after?.document_hash;
    const record = latestObservations.get(subject);
    const observed = record && (record.after.document_hash === currentHash ||
      (draft.status === 'draft' && typeof lastSubmittedHash === 'string' && record.after.document_hash === lastSubmittedHash));
    if (observed) reviews.push(record);
    if (draft.status !== 'draft' || submitted || observed) totalDrafts++;
  }
  reviews.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  const stageReviews=reviews.filter(r=>!policy.started_at||+new Date(r.created_at)>=Date.parse(policy.started_at));
  const substantive=reviews.filter(r=>r.after.substantive).length;
  const complete = totalDrafts > 0 && reviews.length === totalDrafts;
  const minutesByCategory: Record<ReviewObservationCategory, number> = { verify_source: 0, rewrite_candidate: 0, ui_operation: 0, specialist_check: 0 };
  for (const { after } of reviews) {
    if (after.category && after.minutes != null) minutesByCategory[after.category] += after.minutes;
  }
  const qualifies=(n:number,rate:number)=>policy.backtest_confirmed===true&&complete&&stageReviews.length>=n
    &&stageReviews.slice(0,n).every(r=>r.after.full_review&&!r.after.missed_block&&!r.after.major_fact_error)
    &&stageReviews.slice(0,n).filter(r=>r.after.substantive).length/n<=rate;
  let streak=0;for(const r of stageReviews){if(!r.after.full_review||r.after.missed_block||r.after.major_fact_error)break;streak++;}
  return {tier:Number(policy.tier),tierStartedAt:policy.started_at??null,backtestConfirmed:policy.backtest_confirmed===true,
    complete, totalDrafts, unadoptedDrafts: drafts.length - totalDrafts, observedDrafts: reviews.length, unobservedDrafts: totalDrafts - reviews.length,
    minutesByCategory, substantiveDrafts:substantive,interventionRate:complete?substantive/totalDrafts:null,observedInterventionRate:reviews.length?substantive/reviews.length:null,
    zeroMissStreak:streak,eligible20:qualifies(10,.3),eligible10:qualifies(20,.2),
    mandatoryAlways:['认证资质','价格交期质保','客户案例','新领域首篇'],
    trend:reviews.slice(0,20).map(r=>({at:r.created_at,substantive:r.after.substantive,minutes:r.after.minutes,category:r.after.category??null,fullReview:r.after.full_review,missedBlock:r.after.missed_block,majorFactError:r.after.major_fact_error})),
    note:'30/20/10为审稿策略档位，不能作为已实现的人工工时占比。缺少人工记录时介入率保留未知。'};
}

export async function studioReviewMetrics() {
  const [drafts, records, submissions, policies] = await Promise.all([
    sql<ReviewDraft[]>`SELECT id, status, document FROM studio_drafts ORDER BY created_at DESC, id`,
    sql<ReviewRecord[]>`SELECT DISTINCT ON (subject) subject, after, created_at FROM audit_log
      WHERE action='studio.review.observation' ORDER BY subject, created_at DESC, id DESC`,
    sql<ReviewSubmission[]>`SELECT DISTINCT ON (subject) subject, after FROM audit_log
      WHERE action IN ('studio.draft.submit', 'studio.draft.approve') ORDER BY subject, created_at DESC, id DESC`,
    sql<{ after: ReviewPolicy }[]>`SELECT after FROM audit_log WHERE action='studio.review.policy' ORDER BY created_at DESC, id DESC LIMIT 1`,
  ]);
  return evaluateStudioReviewMetrics(drafts, records, submissions, policies[0]?.after);
}
export async function recordStudioReview(id:string,input:unknown,actor:string) {
  const b=observation.parse(input);
  if(b.substantive&&!b.categories.some(c=>c!=='format'))throw Object.assign(Error('实质修改需指出事实、归属、结论或标题。'),{statusCode:400});
  return sql.begin(async tx=>{
    const [row]=await tx`SELECT version,document FROM studio_drafts WHERE id=${id} FOR UPDATE`;
    if(!row)return null;if(row.version!==b.version)throw new Conflict('稿件版本已更新，请刷新后记录。');
    await audit(actor,'studio.review.observation',`studio-draft:${id}`,b.note,null,{...b,document_hash:documentIdentity(row.document)},{db:tx});
    if(b.major_fact_error){
      const [p]=await tx`SELECT after FROM audit_log WHERE action='studio.review.policy' ORDER BY created_at DESC,id DESC LIMIT 1`;
      const tier=Number(p?.after?.tier??30);const next=tier===10?20:30;
      await audit(actor,'studio.review.policy','studio-review-policy','重大事实错误，立即退回上一档',p?.after??null,{tier:next,backtest_confirmed:false,started_at:new Date().toISOString(),trigger_draft:id},{db:tx});
    }
    return {id,recorded:true};
  });
}
export async function setStudioReviewPolicy(input:unknown,actor:string) {
  const b=z.object({tier:z.union([z.literal(30),z.literal(20),z.literal(10)]),backtest_confirmed:z.boolean(),note:z.string().trim().min(1).max(3000)}).parse(input);
  const metrics=await studioReviewMetrics();
  if(b.tier===10&&!(metrics.tier===20&&metrics.eligible10)||b.tier===20&&metrics.tier===30&&!metrics.eligible20)throw Object.assign(Error('连续样本、人工记录或历史回测条件尚未满足，不能降档。'),{statusCode:400});
  await audit(actor,'studio.review.policy','studio-review-policy',b.note,null,{...b,started_at:b.tier===metrics.tier?metrics.tierStartedAt:new Date().toISOString()});
  return studioReviewMetrics();
}
