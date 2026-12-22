// Manual observations reuse the audit log. Missing observations never mean no human edits.
import { z } from 'zod';
import type { DraftStatus, ReviewObservationCategory } from '@aihot/contracts/studio-ledger';
import { sql } from '../db.ts';
import { audit, Conflict } from '../audit.ts';
import { sha256 } from '../lib/ids.ts';

export const documentIdentity = (d: Record<string, unknown>) => sha256(JSON.stringify([d.title_zh,d.title_en,d.review_zh,d.body_en,d.meta_description_en,d.keyword_hypothesis,d.news_status??'reported',d.questions_zh??[],d.source,d.figures??[],d.brief??null]));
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
