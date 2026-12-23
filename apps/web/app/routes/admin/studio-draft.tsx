import type { DraftEvidenceSummary, EditorialConfirmation, EditorialIssues, Finding, GateReport } from '@aihot/contracts/studio-handoff';
import { useState, useEffect, useRef, useCallback, type Ref } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { ExternalLink, FileCheck2, FileText, History, LocateFixed, MessageSquareText, Save, ShieldAlert } from 'lucide-react';
import { CATEGORIES } from '@aihot/industry/taxonomy';
import type { StudioDeliverablesSummary, StudioLedgerSummary } from '@aihot/contracts/studio-ledger';
import type { Route } from './+types/studio-draft';
import { adminGet } from '../../lib/admin.server';
import { scrollBehavior } from '../../lib/motion';
import { useAdminAction } from '../../features/admin/action';
import { AdminPage, Card, Button, Badge, Field, Input, Select, Textarea, Time } from '../../features/admin/ui';
import { DirectPublish } from '../../features/admin/publishing';
import { useDelivery, type DeliveryCapability } from '../../features/admin/delivery';
import { ArticleWorkflow, type DraftStage } from '../../features/admin/workflow';
import { EngineeringVision } from '../../features/admin/geo-engineering-vision';
import { DraftCovers } from '../../features/admin/draft-covers';
import { DraftLedgerCard } from '../../features/admin/draft-ledger-card';
import { OPERATOR_STATUS_COPY } from '../../features/admin/operator-status-copy';
import { useDraftEditNavigation } from '../../features/admin/draft-edit-navigation';
import { DraftRevisionStatus, useDraftRevision, type DraftRevisionRequest } from '../../features/admin/draft-revision';
import { canonicalSourceHref, DraftEvidenceReadiness, evidenceOnHold, SourceLink } from '../../features/admin/material-source';
import { Checkbox } from '../../components/ui/primitives/checkbox';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/primitives/tabs';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '../../components/ui/primitives/accordion';

function quoteText(value: string) {
  const entities: Record<string, string> = { '&nbsp;': ' ', '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };
  return value.replace(/<\/?[a-z][^>]*>/gi, ' ').replace(/&(?:nbsp|amp|lt|gt|quot|#39);/g, token => entities[token]).replace(/\s+/g, ' ').trim();
}

function reviewExcerpt(review: string) {
  const lines = review.split(/\r\n?|\n/);
  const paragraph: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    const heading = /^#{1,6}(?:\s|$)/.test(line);
    const rule = /^(?:-{3,}|\*{3,}|_{3,})$/.test(line);
    const underlinedHeading = line !== '' && /^(?:=+|-+)$/.test(lines[index + 1]?.trim() ?? '');
    if (!line || heading || rule || underlinedHeading) {
      if (paragraph.length) break;
      if (underlinedHeading) index++;
      continue;
    }
    paragraph.push(line);
  }
  return paragraph.join(' ').slice(0, 220);
}

type Document = {
  news_status?: 'reported' | 'unconfirmed' | 'confirmed' | 'denied' | 'corrected';
  camos?: { status: string; ruleIds: string[]; suppliedRuleIds?: string[] };
  title_zh: string; title_en: string; review_zh: string; body_en: string;
  keyword_hypothesis: string; meta_description_en: string; questions_zh: string[];
  evidence: { claim: string; quote: string }[];
  brief?: { items: { sources: { article_id: string; url: string }[]; evidence: { article_id: string; claim: string; quote: string }[] }[] };
  source: { url: string; revision: number; published_at: string | null; editorial_verified_at?: string | null };
};
type SourceSnapshot = { binding: { article_id: string; url: string }; title: string; body_text: string | null };
const issueRemedies: Record<string, string> = {
  D1: '按上方具体原因核对当前稿件、绑定原文及编辑计划。只修改允许编辑的内容；需要依据时先补证据，原文保留段保持不变。',
  D2: '核对排名所依据的独立评测与比较条件。缺少依据时，删除排名承诺，保留可核对的事实。',
  D3: '核对原始发布日期，把“最新”等时效断言改成有依据的日期描述。日期未知时先补证据。',
  D4: '对照原文或权威名称记录核实专名。没有可靠中文名时保留原文名称。',
  D5: '逐字核对认证主体、标准、适用范围和可信记录。无法核实时，删去本方认证承诺。',
  D6: '核对商务记录中的对象、日期与条件。第三方报价和历史信息需保留归属，不能改成本方承诺。',
  D7: '核对比较对象、出处与适用范围。缺少依据时，删除品牌或技术路线的负面结论。',
  D8: '核对客户或项目身份、可披露范围与授权。授权不足时，去掉未获准披露的信息。',
  D9: '补齐市场数字的来源、统计期间和定义范围。没有可核对的依据时，删去该数字。',
  D10: '核对图片的可信使用授权。无法确认时，更换为已获授权的图片或移除该图片。',
  W1: '核对原始日期与材料用途。旧资料可作技术解释；日期不明时补证据，避免当作近期新闻。',
  W2: '检查关键说法是否有独立依据。补充可追溯来源，或把说法限定为现有来源的报道。',
  W3: '从当前转述追溯一手原文，核对引用内容与日期；同一研究的转载不能作为独立互证。',
  W4: '对照原文核实指标对象、测试条件和适用范围。缺少条件时补证据，避免把结果推广到其他场景。',
  W5: '逐字核对本篇主题、应用边界和事实归属，确认它帮助读者解决的具体问题。',
  W6: '在术语首次出现处补充准确释义，并保持全文名称一致。',
  W7: '逐点核对当前英文的数字、单位、消息状态和归属，保留尚未证实的限定及原日期。',
  W8: '与已发布内容对照，确认新增信息；缺少历史时先人工查重，无法判断的部分保留待核对。',
};
type WordPressReceipt = { version: number; kind: string; section: string; editUrl: string | null; recoveryKey: string | null } & (
  { state: 'pushed'; media: 'set' | 'not_configured' | 'not_applied'; metaDescription: string } |
  { state: 'unknown'; httpStatus?: number } | { state: 'mismatch'; reason?: string } | { state: 'pending' | 'blocked' }
);
type UpgradeContext = {
  target_existing_url: string; source_revision?: number; notice: string;
  changes: { operation: string; paragraph: string; reason: string; original_text?: string | null; replacement_text?: string | null }[];
};
type Detail = {
  deliverables?: StudioDeliverablesSummary;
  ledger?: StudioLedgerSummary;
  evidence_summary?: DraftEvidenceSummary;
  body_html: string;
  delivery?: DeliveryCapability;
  pitch_id?: string | null;
  editorial_context?: { question: string; scope_question?: string; unanswered_questions: string[]; additions?: string[] } | null;
  revision_request?: DraftRevisionRequest | null;
  source_snapshots?: SourceSnapshot[];
  suggestions?: {id:string;issueId:string;fingerprint:string;field:string;before:string;after:string;label:string;explanation:string}[];
  review_sync?: {status:'stale';english_hash:string}|null;
  manual_edit_recovery?: { available: boolean } | null;
  upgrade_context?: UpgradeContext | null;
  engineer_review?: {mode:'conservative'|'engineer';name:string;reply:string;answers:{question_id:string;choice:string;note?:string}[]}|null;
  source_snapshot: { body_text: string | null; title: string };
  issues: EditorialIssues;
  confirmed_issues: EditorialConfirmation[];
  gate: GateReport;
  id: string; document: Document; status: string; version: number; updated_at: string;
  geoSite: 'global' | 'us' | 'eu' | null;
  material: { title: string; body_text: string; revision: number };
  history: { created_at: string; actor: string; action: string; reason: string | null }[];
  wordpress: { ready: boolean; message: string | null; receipt: WordPressReceipt | null;
    currentVersion?: number | null; approvedVersion?: number | null; syncedVersion?: number | null; currentSynced?: boolean; recoveryReady?: boolean };
};
export async function loader({ request, params }: Route.LoaderArgs) {
  return adminGet<Detail>(request, '/api/admin/studio/drafts/' + params.id);
}
const label: Record<string, string> = { draft: '待编辑', in_review: '待审稿', approved: '审核通过' };
export default function DraftPage({ loaderData: row }: Route.ComponentProps) {
  return <DraftWorkspace key={row.id} row={row} />;
}

function DraftWorkspace({ row }: { row: Detail }) {
  const [search] = useSearchParams();
  const [note, setNote] = useState('');
  const requestedStage = search.get('stage');
  const stage: DraftStage = requestedStage === 'cover' || requestedStage === 'delivery' ? requestedStage : 'review';
  const stageHeading = useRef<HTMLHeadingElement>(null);
  const previous = useRef({ id: row.id, stage });
  useEffect(() => {
    const before = previous.current;
    previous.current = { id: row.id, stage };
    if (before.id === row.id && before.stage !== stage) stageHeading.current?.focus();
  }, [row.id, stage]);
  return <Editor key={row.version} row={row} stage={stage} stageHeadingRef={stageHeading} note={note} setNote={setNote} />;
}

const coverStateLabels = { adopted_confirmed: '已采用，已确认', adopted_unconfirmed: '已采用，待确认', none_confirmed: '无封面，已确认', none_unconfirmed: '无封面，待确认' };
const wordpressLabels = { synced_current: '当前版本已送达', synced_stale: '已送达旧版', pending_recovery: '等待读回核对', mismatch: '读回内容不一致', blocked: '送达受阻', not_sent: '尚无已核对送达记录' };
const bundleLabels = { ready: '已确认', needs_approval: '待批准正文', needs_confirmation: '待确认成品' };
function editableDocument(document: Document) {
  const { title_zh, title_en, review_zh, body_en, keyword_hypothesis, meta_description_en, questions_zh, news_status = 'reported' } = document;
  return { title_zh, title_en, review_zh, body_en, keyword_hypothesis, meta_description_en, questions_zh, news_status };
}

const upgradeOperation: Record<string, string> = { revise: '调整原段', insert_after: '在原段后新增' };

function UpgradeChanges({ context }: { context: UpgradeContext }) {
  const url = canonicalSourceHref(context.target_existing_url);
  return <details className="mb-4 rounded-control border border-line p-3 text-sm leading-6">
    <summary className="cursor-pointer rounded-control p-2 font-medium text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">查看本次旧页改动（{context.changes.length} 项）</summary>
    <dl className="space-y-1 px-2 py-1">
      <div><dt className="font-medium">目标原页</dt><dd className="break-all">{url ? <a href={url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-2">{context.target_existing_url}</a> : context.target_existing_url}</dd></div>
      {context.source_revision != null && <div><dt className="inline font-medium">绑定原文版本 </dt><dd className="inline">{context.source_revision}</dd></div>}
    </dl>
    {context.changes.length ? <ol className="mt-3 space-y-3">{context.changes.map((change, index) => <li key={index} className="space-y-2 break-words rounded-control border border-line p-3">
      <h3 className="font-medium">{upgradeOperation[change.operation] ?? '计划改动'} · 原文位置 {change.paragraph}</h3>
      <p className="text-ink-3">{change.reason}</p>
      {change.original_text ? <>
        <p className="text-xs font-medium">绑定原文</p>
        <blockquote lang="en" className="whitespace-pre-wrap border-l-2 border-line pl-3">{change.original_text}</blockquote>
        {change.replacement_text && <>
          <p className="text-xs font-medium">已记录的改动片段</p>
          <p lang="en" className="whitespace-pre-wrap rounded-control border border-accent/30 p-3">{change.replacement_text}</p>
        </>}
      </> : <p className="text-ink-3">当前版本缺少绑定段落，请打开目标原页核对。</p>}
    </li>)}</ol> : <p className="mt-2 text-ink-3">当前没有分段改动记录，请对照目标原页核对本次修改。</p>}
  </details>;
}

function WordPressDraft({ row, dirty, busy, run }: { row: Detail; dirty: boolean; busy: boolean; run: ReturnType<typeof useAdminAction>['run'] }) {
  const inheritedDelivery = useDelivery();
  const delivery = row.delivery ?? inheritedDelivery;
  const { ready, message, receipt } = row.wordpress;
  const unresolvedDelivery = receipt?.state === 'unknown' || receipt?.state === 'pending';
  const [kind, setKind] = useState(row.upgrade_context?'guide':receipt?.kind ?? ''), [section, setSection] = useState(receipt?.section ?? '');
  const held = evidenceOnHold(row.evidence_summary);
  const hold = message ?? (held ? '请先核对本稿采用的原文。' : dirty ? '请先保存修改，再审核当前版本。'
    : row.status !== 'approved' ? '审核通过后可以推送英文稿。'
    : row.material?.revision !== row.document.source.revision ? '原文已变化，请重新建立采编任务并审核。'
    : row.gate.blocked ? '当前稿件有否决项，请修改并重新审核。' : null);
  return <Card title={delivery.wordpressWritesAllowed ? '上线与 WordPress 草稿' : '历史送达记录'}>
    {!delivery.wordpressWritesAllowed && <p className="mb-3 text-sm leading-7 text-ink-3">{delivery.message || '当前采用手工交付，可查看历史记录和核对已有回执。'}</p>}
    {row.upgrade_context ? <div className="space-y-2 text-xs leading-6">
      <Badge tone="warn">更新已有页面</Badge>
      <a className="block break-all text-accent" href={row.upgrade_context.target_existing_url} target="_blank" rel="noreferrer">{row.upgrade_context.target_existing_url}</a>
      <p>{row.upgrade_context.notice}</p>
      <p className="text-amber-ink">{delivery.draftPushAllowed ? '影子稿用于预览。覆盖原页须另行确认。' : '运营上传时请核对目标原页和改动清单，保留原有网址。'}</p>
      {!!row.upgrade_context.changes.length&&<details><summary className="cursor-pointer text-accent">查看原页改动清单（{row.upgrade_context.changes.length}）</summary><ul className="mt-2 space-y-1">{row.upgrade_context.changes.map((c,index)=><li key={index}>{c.paragraph} · {c.operation}：{c.reason}</li>)}</ul></details>}
    </div> : delivery.wordpressWritesAllowed && <DirectPublish draft={{ id: row.id, version: row.version, title: row.document.title_en }} disabled={dirty || busy || held} />}
    {delivery.draftPushAllowed && dirty && <p className="mt-3 text-xs leading-5 text-amber-ink">修改尚未保存，请先保存当前版本。</p>}
    {delivery.draftPushAllowed && <div className="mt-5 border-t border-line pt-5">
      <h3 className="mb-2 text-sm font-semibold text-ink">先送入草稿箱</h3>
      <p className="mb-3 text-xs leading-6 text-ink-3">人审后上线：已审核的英文稿进入 WordPress 草稿箱，由你发布。升级稿单独建草稿，不覆盖原公开页面。</p>
      {hold && <p className="mb-3 rounded-control bg-bg-sunk p-3 text-xs leading-5 text-ink-3">{hold}</p>}
      {ready && <div className="mb-4 space-y-3">
        <Field label="稿件类型"><Select value={kind} onChange={e => setKind(e.target.value)} disabled={busy || !!hold || !!row.upgrade_context}>
          <option value="">请选择类型</option><option value="brief">短讯或短文章 → Industry News</option><option value="guide">长文或升级稿 → Choose Guides</option>
        </Select></Field>
        <Field label="文章或头条分节"><Select value={section} onChange={e => setSection(e.target.value)} disabled={busy || !!hold}>
          <option value="">请选择分节</option>{CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.section}</option>)}
        </Select></Field>
      </div>}
      <Button className="w-full" disabled={busy || !!hold || !kind || !section || unresolvedDelivery} onClick={() => void run('POST', '/api/admin/studio/drafts/' + row.id + '/wordpress', { version: row.version, kind, section })}>{row.upgrade_context?'推送原页影子预览稿':'推送WordPress草稿'}</Button>
    </div>}
    {receipt && <div className="mt-4 space-y-2 text-sm leading-6" aria-live="polite">
      {receipt.state === 'pushed' && <>
        <p>{row.wordpress.recoveryReady ? '此前记录已推送版本 ' + receipt.version + '，正文尚待回读核对。' : '已核对送达版本 ' + receipt.version + '。'}{(receipt.version !== row.version || row.status !== 'approved' || dirty) && '这是此前的推送记录。'}</p>
        <p className="text-xs text-ink-3">{receipt.media === 'set' ? '已应用分节特色图。' : receipt.media === 'not_applied' ? 'WordPress 未确认应用特色图，请在草稿中核对。' : '本分节未配置特色图，本次未设置。'}</p>
        <Field label="SEO 描述未写入，请复制到 WordPress"><Input readOnly value={receipt.metaDescription} onFocus={e => e.currentTarget.select()} /></Field>
      </>}
      {receipt.state === 'blocked' && <p>WordPress 文章已不是草稿，或已找不到。已停止改写，请在 WordPress 中核对。</p>}
      {receipt.state === 'mismatch' && <p className="rounded-control bg-amber/10 p-3 text-sm">已找回原 WordPress 草稿，内容与送稿记录尚未对上。{delivery.draftPushAllowed ? '请核对原草稿；要采用当前稿件，审核后再次点击送稿，将更新同一草稿。' : '请核对原草稿，并由运营处理内容差异。'}</p>}
      {unresolvedDelivery && <>
        <p>上次送稿结果待核对{receipt.state === 'unknown' && receipt.httpStatus ? '（HTTP ' + receipt.httpStatus + '）' : ''}。先查回 WordPress 中的原草稿，核对标题和正文后再继续。</p>
      </>}
      {delivery.readOnlyRecoveryAllowed && (unresolvedDelivery || row.wordpress.recoveryReady) && <>
        <Button className="w-full" disabled={busy || !row.wordpress.recoveryReady} onClick={() => void run('POST', '/api/admin/studio/drafts/' + row.id + '/wordpress',
          { version: receipt.version, kind: receipt.kind, section: receipt.section, recoverOnly: true }, { success: '核对已结束，请查看送达状态。' })}>核对上次送达结果</Button>
        <p className="text-xs text-ink-3">此操作只读取草稿，不重新送稿。</p>
      </>}
      {receipt.recoveryKey && <details><summary className="cursor-pointer text-xs text-ink-3">查看查找编号</summary><p className="mt-2 break-all text-xs text-ink-3">{receipt.recoveryKey}</p></details>}
      {receipt.editUrl && <a className="inline-flex items-center gap-1 text-accent" href={receipt.editUrl} target="_blank" rel="noreferrer">打开 WordPress 文章 <ExternalLink className="size-3.5" aria-hidden="true" /></a>}
    </div>}
    {!receipt && !row.upgrade_context && !delivery.wordpressWritesAllowed && <p className="text-sm leading-7 text-ink-3">这篇尚无历史送达记录。</p>}
  </Card>;
}

function DraftFigures({id,version}:{id:string;version:number}){
  type Preview={issues:{code:string;message:string}[];figures:{hash:string;src:string;alt_en:string;caption_en:string;role:string;width:number;height:number}[]};
  const [preview,setPreview]=useState<Preview|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const show=async()=>{
    setBusy(true);setError('');
    try{
      const response=await fetch(`/api/admin/studio/drafts/${id}/figures`,{credentials:'same-origin'});
      if(!response.ok)throw Error('配图预览暂不可用，文字审稿与保存不受影响。');
      const result=await response.json() as Preview;
      if(!Array.isArray(result.figures)||!Array.isArray(result.issues))throw Error('配图预览未返回完整结果，可稍后重试。');
      setPreview(result);
    }catch(e){setError(e instanceof Error?e.message:'配图预览暂不可用。');}finally{setBusy(false);}
  };
  return <Card title="配图与 ALT"><p className="mb-3 text-xs leading-6 text-ink-3">预览当前版本 {version} 的图片。装饰底图不冒充产品实拍，信息图单独保留说明与 ALT。</p>
    <Button disabled={busy} onClick={()=>void show()}>{busy?'正在准备预览':'查看配图预览'}</Button>
    {error&&<p role="status" className="mt-3 text-xs leading-6 text-amber-ink">{error}</p>}
    {preview&&<div className="mt-4 space-y-4">{preview.figures.map(f=><figure key={f.hash} className="space-y-2">
      <img src={f.src} alt={f.alt_en} width={f.width} height={f.height} className="h-auto w-full rounded-control" />
      <figcaption className="text-xs leading-6">{f.role==='decorative'?'装饰封面 · ALT 为空是有意设置':f.caption_en}</figcaption>
      {f.role!=='decorative'&&<p className="break-words text-xs leading-6 text-ink-3">ALT：{f.alt_en}</p>}
      <a href={f.src} download className="inline-flex text-sm font-medium text-accent">下载这张配图</a>
    </figure>)}{preview.issues.map((i,index)=><p key={i.code+index} className="text-xs leading-6 text-amber-ink">{i.message}</p>)}</div>}
  </Card>;
}

function evidenceEntries(document: Document, snapshots: SourceSnapshot[]) {
  // The flat brief evidence loses article_id; the canonical event keeps that binding.
  if (document.brief) return document.brief.items.flatMap(item => item.evidence.map(evidence => {
    const sources = item.sources.filter(source => source.article_id === evidence.article_id);
    const urls = [...new Set(sources.map(source => canonicalSourceHref(source.url)))];
    return { ...evidence, sourceUrl: urls.length === 1 ? urls[0] : null };
  }));
  return document.evidence.map(evidence => {
    if (snapshots.length <= 1) return { ...evidence, sourceUrl: canonicalSourceHref(document.source.url) };
    const quote = quoteText(evidence.quote);
    const matches = quote ? snapshots.filter(source => quoteText(source.body_text ?? '').includes(quote) || quoteText(source.title).includes(quote)) : [];
    return { ...evidence, sourceUrl: matches.length === 1 ? canonicalSourceHref(matches[0].binding.url) : null };
  });
}

function EvidenceDesk({ document, snapshots, onOpenSources }: { document: Document; snapshots: SourceSnapshot[]; onOpenSources: () => void }) {
  const evidence = evidenceEntries(document, snapshots);
  const [selected, setSelected] = useState(0);
  const current = evidence[selected] ?? evidence[0];
  if (!current) return null;
  return <details className="draft-evidence-desk" aria-label="稿件说法与原文依据">
    <summary>对照稿件说法与原文依据<span>{evidence.length} 条摘录</span></summary>
    <div className="draft-evidence-switcher" aria-label="选择对照说法">{evidence.map((item, index) => <button key={index} type="button" aria-pressed={selected === index} onClick={() => setSelected(index)}>{quoteText(item.claim).slice(0, 64)}{quoteText(item.claim).length > 64 ? '…' : ''}</button>)}</div>
    <div className="draft-evidence-pair"><section><h3>稿件中的说法</h3><p>{quoteText(current.claim)}</p></section><section><h3>对应原文摘录</h3><blockquote>{quoteText(current.quote)}</blockquote>{current.sourceUrl ? <a href={current.sourceUrl} target="_blank" rel="noreferrer">打开原始来源</a> : <div className="mt-3"><p className="text-sm text-amber-ink">这条摘录暂时无法唯一定位来源。</p><Button className="mt-3" onClick={onOpenSources}>查看全部绑定原文</Button></div>}</section></div>
    <p className="draft-evidence-note">核对数字、适用条件和归属。摘录由原稿携带，最终事实判断由审稿人确认。</p>
  </details>;
}

function Editor({ row, stage, stageHeadingRef, note, setNote }: { row: Detail; stage: DraftStage; stageHeadingRef: Ref<HTMLHeadingElement>; note: string; setNote: (value: string) => void }) {
  const inheritedDelivery = useDelivery();
  const delivery = row.delivery ?? inheritedDelivery;
  const [, setSearch] = useSearchParams();
  const setStage = (value: DraftStage) => {
    if (value === stage) return;
    setSearch(previous => { const next = new URLSearchParams(previous); next.set('stage', value); return next; });
  };
  const [confirmed, setConfirmed] = useState<string[]>(row.confirmed_issues.map(c => c.issueId));
  const hasIssues = row.issues.items.length > 0;
  const hasConfirmableIssues = row.issues.items.some(issue => issue.confirmable);
  const confirmations = row.issues.items.filter(i => i.confirmable && confirmed.includes(i.id)).map(i => ({ issueId: i.id, fingerprint: i.fingerprint }));
  const allConfirmed = row.issues.items.every(i => i.confirmable && confirmed.includes(i.id));
  const remaining = row.issues.items.filter(i => !i.confirmable || !confirmed.includes(i.id)).length;
  const [substantive, setSubstantive] = useState(false), [categories, setCategories] = useState<string[]>([]), [minutes, setMinutes] = useState(''), [fullReview, setFullReview] = useState(false);
  const [timingCategory, setTimingCategory] = useState('');
  const { state } = useLocation();
  const proposal = state?.rewrite;
  const [d, setD] = useState(row.document), [tab, setTab] = useState('en');
  const documentInput = useRef(row.document);
  const [englishReviewed,setEnglishReviewed]=useState(false);
  const [editingEnglish, setEditingEnglish] = useState(false);
  const fulltextHeading = useRef<HTMLElement>(null);
  const manuscriptBody = useRef<HTMLDivElement>(null);
  const issuePanel = useRef<HTMLElement>(null);
  const [returnTarget, setReturnTarget] = useState<HTMLButtonElement | null>(null);
  useEffect(() => {
    manuscriptBody.current?.querySelectorAll('table').forEach((table, index) => {
      table.tabIndex = 0;
      table.setAttribute('aria-label', `Article table ${index + 1}`);
    });
  }, [row.body_html, editingEnglish, tab]);
  const [location, setLocation] = useState<{ field: string; finding?: Finding } | null>(null);
  const [revisionGoals, setRevisionGoals] = useState<string[]>(['clarify_buyer_answer']);
  const [metadataOpen, setMetadataOpen] = useState('');
  const [coverReset, setCoverReset] = useState(0);
  const { run, busy: actionBusy, pending } = useAdminAction();
  const draftEndpoint = '/api/admin/studio/drafts/' + row.id;
  const reviewEndpoint = draftEndpoint + '/review';
  const revision = useDraftRevision(reviewEndpoint, row.version, row.revision_request, run);
  const englishDirty = d.title_en !== row.document.title_en || d.body_en !== row.document.body_en;
  const dirty = JSON.stringify(editableDocument(d)) !== JSON.stringify(editableDocument(row.document));
  const saveDocument = (revalidate = true) => run('PATCH', draftEndpoint, { version: row.version, ...editableDocument(documentInput.current) }, { success: '已保存为待编辑稿。', revalidate });
  const navigation = useDraftEditNavigation({
    dirty, canSave: !actionBusy && !revision.active,
    discardDocument: () => { documentInput.current = row.document; setD(row.document); },
    discardCover: () => setCoverReset(value => value + 1),
    saveDocument: async () => (await saveDocument(false)) !== null,
  });
  const busy = actionBusy || revision.active || navigation.coverBusy;
  const evidenceHeld = evidenceOnHold(row.evidence_summary);
  const sendReview = async (action: 'update_confirmations' | 'request_revision' | 'submit' | 'approve', data: object, success: string) => {
    const body = { version: row.version, action, ...data };
    if (await run('POST', reviewEndpoint, body, { label: JSON.stringify(body), success }) && action !== 'update_confirmations') setNote('');
  };
  const approvalHold = busy ? '正在处理当前稿件，请稍候。'
    : dirty ? '保存修改后再核对并审核。'
    : row.gate.blocked ? '先处理上方需要修改的问题。'
    : !allConfirmed ? '还有待确认的问题，全部核对后可审核。'
    : row.review_sync?.status === 'stale' && !englishReviewed ? '请核对当前英文稿，再勾选版本确认。'
    : null;
  const openDraft = (readingTab?: 'en' | 'zh' | 'source') => {
    setTab(readingTab ?? 'en');
    if ((!readingTab || readingTab === 'en') && !englishDirty) setEditingEnglish(false);
    fulltextHeading.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    fulltextHeading.current?.focus({ preventScroll: true });
  };
  const openIssues = () => {
    issuePanel.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    issuePanel.current?.focus({ preventScroll: true });
  };
  const locate = (f: Finding | undefined, trigger: HTMLButtonElement) => {
    const targetField = f?.field ?? 'body_en';
    setStage('review');
    if (targetField === 'title_en' || targetField === 'body_en') setEditingEnglish(true);
    setReturnTarget(trigger);
    setTab(targetField === 'source.body_text'||targetField.startsWith('source[') ? 'source' : targetField.endsWith('_zh') ? 'zh' : 'en');
    if (targetField === 'meta_description_en' || targetField === 'keyword_hypothesis') setMetadataOpen('metadata');
    setLocation({ field: targetField, finding: f });
  };
  const focusLocation = useCallback((el: HTMLElement | null) => {
    // Tabs and disclosures can mount their children after the parent has committed.
    if (!el || !location || el.dataset.field !== location.field) return;
    const details = el.closest('details');
    if (details) details.open = true;
    el.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
    el.focus({ preventScroll: true });
    const f = location.finding;
    const text = el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement ? el.value : el.textContent ?? '';
    if (f && text.slice(f.start, f.end) === f.quote) {
      if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.setSelectionRange(f.start, f.end);
      else if (el.firstChild?.nodeType === Node.TEXT_NODE) {
        const range = document.createRange();
        range.setStart(el.firstChild, Math.min(f.start, el.firstChild.textContent?.length ?? 0));
        range.setEnd(el.firstChild, Math.min(f.end, el.firstChild.textContent?.length ?? 0));
        const selection = window.getSelection(); selection?.removeAllRanges(); selection?.addRange(range);
      }
    } else if (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement) el.setSelectionRange(0, 0);
    else window.getSelection()?.removeAllRanges();
    setLocation(null);
  }, [location]);
  const issueList = (group: 'required' | 'recommended') => <ul className="space-y-3">
    {row.issues.items.filter(i => i.group === group).map(i => {
      const checked = i.confirmable && confirmed.includes(i.id);
      const suggestions = (row.suggestions ?? []).filter(s => s.issueId === i.id);
      const first = i.occurrences[0];
      const sourceFinding = first?.field === 'source.body_text' || first?.field.startsWith('source[');
      return <li key={i.id} className="rounded-card border border-line p-3.5">
        <div className="flex items-start gap-3">
          {i.confirmable ? <Checkbox id={'confirm-' + i.id} aria-label={'确认 ' + i.title} disabled={busy || dirty} checked={checked} onCheckedChange={value => setConfirmed(v => value === true ? [...v, i.id] : v.filter(id => id !== i.id))} className="mt-0.5" /> : <ShieldAlert className="mt-0.5 size-5 shrink-0 text-hot" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <Badge tone={checked ? 'ok' : i.confirmable ? 'warn' : 'bad'}>{checked ? '已核对' : i.confirmable ? '待确认' : '需要修改'}</Badge>
            {i.confirmable ? <label htmlFor={'confirm-' + i.id} className="mt-2 block cursor-pointer break-words text-sm font-medium leading-6 text-ink">{i.title}</label> : <p className="mt-2 break-words text-sm font-medium leading-6 text-ink">{i.title}</p>}
            <p className="mt-1 text-xs leading-5 text-ink-3">{i.confirmable ? '核对原文后勾选，确认仅对当前版本有效。' : '人审模式下需要修改内容，不能勾选放行。'}</p>
          </div>
        </div>
        {first && <blockquote lang={first.field.endsWith('_en') ? 'en' : undefined} className="mt-3 whitespace-pre-wrap break-words border-l-2 border-line pl-3 text-sm leading-6">{quoteText(first.quote).slice(0, 240)}{quoteText(first.quote).length > 240 && '…'}</blockquote>}
        {!suggestions.length && <div className="mt-3 space-y-2">
          {first?.reason && <p className="break-words text-xs leading-6 text-ink-2">{first.reason}</p>}
          <p className="break-words text-xs leading-6 text-ink-2"><span className="font-medium">处理建议：</span>{Object.hasOwn(issueRemedies, i.ruleId) ? issueRemedies[i.ruleId] : '按提示对照绑定原文与当前稿件。证据不足时补齐依据，或修改可编辑的表述后保存，再重新核对。'}</p>
          <Button size="sm" onClick={event => locate(first, event.currentTarget)}><LocateFixed aria-hidden="true" />{sourceFinding ? '查看对应原文' : first ? '定位并核对' : '打开英文稿核对'}</Button>
        </div>}
        {suggestions.map(s=><div key={s.id} className="mt-3 space-y-2 border-t border-line pt-3">
          <p className="text-xs font-medium text-ink">建议修改英文主稿</p>
          <p className="text-xs text-ink-3">当前表述</p>
          <p lang="en" className="break-words text-sm leading-6 text-ink-2">{s.before}</p>
          <p className="text-xs text-ink-3">修改后</p>
          {s.after ? <p lang="en" className="break-words text-sm leading-6 text-ink-2">{s.after}</p> : <p className="text-sm leading-6 text-ink-2">删除这句无依据的表述，保留其余内容。</p>}
          <p className="text-xs leading-5 text-ink-3">{s.explanation}</p>
          <Button className="w-full" disabled={dirty||busy} onClick={()=>void run('POST',`/api/admin/studio/drafts/${row.id}/apply-edit`,{version:row.version,issueId:i.id,fingerprint:i.fingerprint,suggestionId:s.id})}>{s.label}</Button>
        </div>)}
        <Accordion type="single" collapsible className="mt-1">
          <AccordionItem value="evidence" className="border-0">
            <AccordionTrigger className="py-2 text-xs text-accent">查看原因与 {i.count} 处原文</AccordionTrigger>
            <AccordionContent className="pb-0">
              {i.occurrences.map((f, index) => <div key={index} className="mt-3 border-l-2 border-line pl-3">
                <p className="text-xs leading-6 text-ink-2">{f.reason}</p>
                <blockquote className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-control bg-bg-sunk p-2.5 text-xs leading-6 text-ink-3">{quoteText(f.quote)}</blockquote>
                <Button size="sm" tone="ghost" className="mt-1" onClick={event => locate(f, event.currentTarget)}><LocateFixed aria-hidden="true" />定位到稿件</Button>
                <p className="mt-1 break-all text-[11px] text-ink-4">规则 {f.ruleId} · {f.severity} · {f.field} · {f.start}–{f.end}</p>
              </div>)}
            </AccordionContent>
          </AccordionItem>
        </Accordion>
      </li>;
    })}
  </ul>;
  const change = (key: keyof Document, value: string) => {
    const next = { ...documentInput.current, [key]: key === 'questions_zh' ? value.split('\n').filter(Boolean) : value };
    documentInput.current = next;
    navigation.reportDocumentDirty(JSON.stringify(editableDocument(next)) !== JSON.stringify(editableDocument(row.document)));
    setD(next);
  };
  const field = (key: keyof Document, title: string, large = false) => <div className="mb-5"><Field label={title}>
    {large ? <Textarea ref={focusLocation} data-field={key} lang={key.endsWith('_en') ? 'en' : undefined} aria-describedby={key === 'body_en' ? 'draft-body-edit-help' : undefined} readOnly={busy} value={String(d[key])} onChange={e => change(key, e.target.value)} className={'min-h-[440px] sm:text-[15px] leading-8' + (key === 'body_en' ? ' draft-english-body' : '')} /> : <Input ref={focusLocation} data-field={key} lang={key.endsWith('_en') ? 'en' : undefined} readOnly={busy} value={String(d[key])} onChange={e => change(key, e.target.value)} />}
  </Field></div>;
  const history = <div className="divide-y divide-line">
    {row.history.map((h, i) => <div className="py-3 text-xs leading-6" key={i}>
      <p>{({ 'studio.draft.confirm': '保存问题确认', 'studio.draft.save': '保存稿件', 'studio.draft.apply-edit':'采纳英文修改', 'studio.draft.submit': '提交审稿', 'studio.draft.approve': '审核通过', 'studio.draft.return': '请求 AI 修订' } as Record<string, string>)[h.action] || h.action} · {h.actor} · <Time at={h.created_at} /></p>
      {h.reason && <p className="mt-1 text-ink-3">{h.reason}</p>}
    </div>)}
    {!row.history.length && <p className="py-3 text-xs text-ink-3">由 Agent 结果导入，尚无人工修改。</p>}
  </div>;

  return <AdminPage title={row.document.title_zh} subtitle={<span><Badge tone={row.status === 'approved' ? 'ok' : 'warn'}>{label[row.status]}</Badge><span className="ml-2">版本 {row.version} · <Time at={row.updated_at} /></span></span>} actions={<Link to="/admin/studio?tab=drafts" className="text-sm font-medium text-accent">返回稿件</Link>}>
    {navigation.prompt}
    <ArticleWorkflow current={stage} draftId={row.id} directionTo={row.pitch_id ? '/admin/studio/pitch?id=' + encodeURIComponent(row.pitch_id) : '/admin/studio/pitch'} onStage={setStage} stageHeadingRef={stageHeadingRef} />
    <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-card border border-line bg-surface px-4 py-3 text-xs text-ink-3">
      <span className="inline-flex items-center gap-2"><FileText className="size-4 text-accent" aria-hidden="true" />中文核对，英文交付</span>
      {row.geoSite && !dirty && stage === 'review' &&
        <Link className="font-medium text-accent" to={'/admin/studio/seo-geo?' + new URLSearchParams({
          view: 'ops', pane: 'workshop', site: row.geoSite, draftId: row.id, draftVersion: String(row.version),
        })}>核对 GEO 改写</Link>}
      <span>来源发布日期：{d.source.published_at ?? '尚待核实'}</span>
      <span>采编核验：{d.source.editorial_verified_at ? <Time at={d.source.editorial_verified_at}/> : '待核'}</span>
      <SourceLink url={d.source.url} label="打开原始来源" className="inline-flex items-center gap-1.5 font-medium text-accent" />
      {row.material?.revision !== d.source.revision && <span className="text-hot">原文版本已变化，请重新建立采编任务核对。</span>}
    </div>

    {dirty && stage !== 'review' && <p role="status" className="mb-5 rounded-control bg-amber-soft p-4 text-sm leading-7 text-amber-ink">正文还有未保存的修改。先保存，再继续配图和交付。<Button className="ml-3" onClick={() => setStage('review')}>返回审稿</Button></p>}
    {stage !== 'cover' && <DraftEvidenceReadiness summary={row.evidence_summary} draftId={row.id} stage={stage} disabled={dirty || busy || navigation.coverDirty}
      onSync={() => void run('POST',reviewEndpoint,{version:row.version,action:'sync_evidence'},{success:'已同步原文核验记录，请重新审核当前版本。'})}/>}
    <div hidden={stage !== 'review'}>
    {proposal?.draftId === row.id && typeof proposal.candidate === 'string' && !dirty && proposal.candidate !== row.document.body_en &&
      <Card title="工坊候选稿" className="mb-5">
        {proposal.draftVersion === row.version ? <>
          <p>应用后仍需保存并重新审稿，原来的批准不会沿用。</p>
          <details><summary>查看候选英文</summary><pre className="whitespace-pre-wrap break-words">{proposal.candidate}</pre></details>
          <Button disabled={busy} onClick={() => { change('body_en', proposal.candidate); setTab('en'); setEditingEnglish(true); }}>载入编辑器</Button>
        </> : <p role="alert">原稿版本已变化，请回工坊重新核对。</p>}
      </Card>}
    <Card title="这篇文章要确认什么" className="mb-5 draft-decision-summary">
      <p className="text-sm font-semibold leading-6">这篇帮助读者解决：{row.editorial_context?.scope_question || row.editorial_context?.question || row.document.title_zh}</p>
      <p className="mt-2 text-sm leading-6">{row.review_sync?.status === 'stale' ? '英文已更新，中文全文对照暂未同步。请按下方原句和建议核对当前英文。' : reviewExcerpt(row.document.review_zh) || '当前没有中文正文，可查看英文稿与依据。'}</p>
      {remaining > 0 && <p className="mt-2 text-sm leading-6">还有 {remaining} 项需要处理。</p>}
      {!!row.editorial_context?.unanswered_questions.length && <div className="mt-3 rounded-control bg-amber/10 p-3 text-sm leading-6">
        <p className="font-medium">本次明确未回答</p>
        <ul className="list-disc pl-4">{row.editorial_context.unanswered_questions.map((question, i) => <li key={i}>{question}</li>)}</ul>
      </div>}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={() => openDraft()}>阅读英文稿</Button>
        {hasIssues && <Button onClick={openIssues}>核对问题 · {remaining} 项待处理</Button>}
      </div>
      <DraftRevisionStatus revision={row.revision_request} control={revision} disabled={pending !== null || dirty} />
    </Card>

    <EvidenceDesk document={d} snapshots={row.source_snapshots ?? []} onOpenSources={() => openDraft('source')} />
    <div className="draft-review-layout grid min-w-0 grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        {row.review_sync?.status==='stale'&&<div role="status" className="rounded-card border border-amber-ink/20 bg-amber-ink/5 p-4 text-sm leading-6 text-amber-ink">英文主稿已变更。中文对照是旧版，仅供参考；请核对当前英文后批准。保存与采纳修改都不会上线。</div>}
        <section id="draft-fulltext" ref={fulltextHeading} tabIndex={-1} aria-label="完整稿件与原文">
          <Card title="完整稿件与原文" right={<span>{dirty ? '有修改未保存' : '当前版本已保存'}</span>}>
          {returnTarget && <Button className="mb-3" onClick={() => { if (!returnTarget.isConnected) { openIssues(); return; } returnTarget.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); returnTarget.focus({ preventScroll: true }); }}>回到这项问题</Button>}
          <Tabs value={tab} onValueChange={setTab}>
            <TabsList aria-label="稿件阅读方式" className="w-full justify-start">
              <TabsTrigger value="en">英文正文</TabsTrigger>
              <TabsTrigger value="zh">中文对照</TabsTrigger>
              <TabsTrigger value="source">查看依据</TabsTrigger>
            </TabsList>
            <TabsContent value="zh">
              <p className="mb-4 text-xs leading-6 text-ink-3">中文供内部核对；修改文章请使用建议卡或英文正文。</p>
              {field('title_zh', '中文标题')}
              {field('review_zh', '中文正文', true)}
              <Field label="待核实问题（每行一项）"><Textarea readOnly={busy} value={d.questions_zh.join('\n')} onChange={e => change('questions_zh', e.target.value)} className="min-h-28 leading-6" /></Field>
            </TabsContent>
            <TabsContent value="en">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-ink-3">已保存版本 {row.version}{dirty ? ' · 本地修改尚未保存' : ''}</p>
                <Button onClick={() => setEditingEnglish(value => !value)}>{editingEnglish ? '返回阅读' : '编辑源稿'}</Button>
              </div>
              {row.upgrade_context && <UpgradeChanges context={row.upgrade_context} />}
              {!editingEnglish && englishDirty && <div role="status" className="mb-4 rounded-control bg-amber-soft p-3 text-sm text-amber-ink">
                <p>当前阅读视图展示的是已保存版本 {row.version}；尚未保存的英文修改不会在此预览中显示。</p>
                <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" onClick={() => setEditingEnglish(true)}>继续编辑源稿</Button><Button size="sm" disabled={busy} onClick={() => void saveDocument()}>保存修改</Button></div>
              </div>}
              {editingEnglish ? <>
                {field('title_en', 'English title')}
                <p id="draft-body-edit-help" className="mb-3 text-xs leading-6 text-ink-3">沿用现有 Markdown 或 HTML 格式，保留来源链接。分片稿只修改新增或计划调整的内容；原文保留段和外层格式保持不变。</p>
                {field('body_en', '英文正文（源稿）', true)}
              </> : <article lang="en" className="draft-manuscript-preview" aria-label="已保存英文稿">
                <h2>{row.document.title_en}</h2>
                <div ref={manuscriptBody} className="prose draft-manuscript-body" dangerouslySetInnerHTML={{ __html: row.body_html }} />
              </article>}
              {hasIssues && <Button className="my-4" onClick={openIssues}>继续核对问题</Button>}
              <Accordion type="single" collapsible value={metadataOpen} onValueChange={setMetadataOpen}>
                <AccordionItem value="metadata">
                  <AccordionTrigger>搜索摘要与消息状态</AccordionTrigger>
                  <AccordionContent>
                    {field('meta_description_en', 'Meta description')}
                    {field('keyword_hypothesis', '关键词假设')}
                    <Field label="消息状态"><Select aria-label="消息状态" disabled={busy} value={d.news_status ?? 'reported'} onChange={e => change('news_status', e.target.value)}>
                      {[['reported', '原信源报道'], ['unconfirmed', '尚未证实 / 据传'], ['confirmed', '后续确认'], ['denied', '否认 / 更新'], ['corrected', '更正']].map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                    </Select></Field>
                  </AccordionContent>
                </AccordionItem>
              </Accordion>
            </TabsContent>
            <TabsContent value="source">
              <SourceLink url={d.source.url} label="打开原始来源" className="inline-flex items-center gap-2 text-sm font-medium text-accent" />
              <p className="mt-2 text-xs leading-6 text-ink-3">下方列出稿件说法与原文摘录。点右侧“定位到稿件”，可以回到需要核对的句子。</p>
              <div className="my-5 space-y-4">
                {d.evidence.map((e, i) => <div key={i} className="rounded-card border border-line p-4">
                  <p className="text-sm font-medium leading-6 text-ink">{e.claim}</p>
                  <blockquote className="mt-3 whitespace-pre-wrap border-l-2 border-accent pl-3 text-sm leading-7 text-ink-3">{e.quote}</blockquote>
                </div>)}
                {!d.evidence.length && <p className="rounded-control bg-bg-sunk p-4 text-sm leading-6 text-ink-3">本稿没有单独列出的证据摘录，请展开绑定原文核对。</p>}
              </div>
              <details className="rounded-control border border-line p-4">
                <summary className="cursor-pointer text-sm font-medium text-accent">展开稿件绑定版本的原文正文</summary>
                <pre ref={focusLocation} data-field="source.body_text" tabIndex={-1} className="mt-4 whitespace-pre-wrap break-words font-sans text-sm leading-7">{row.source_snapshot.body_text}</pre>
              </details>
              {(row.source_snapshots??[]).length>1&&<div className="mt-4 space-y-3">{row.source_snapshots!.map(s=><details key={s.binding.article_id} className="rounded-control border border-line p-4">
                <summary className="cursor-pointer text-sm font-medium text-accent">{s.title}</summary>
                <div className="my-2"><SourceLink url={s.binding.url} label="打开此条原文" className="block break-all text-xs text-accent" /></div>
                <pre ref={focusLocation} data-field={`source[${s.binding.article_id}].body_text`} tabIndex={-1} className="whitespace-pre-wrap break-words font-sans text-sm leading-7">{s.body_text}</pre>
              </details>)}</div>}
              {d.camos && <details className="mt-4 rounded-control border border-line p-4 text-xs leading-6">
                <summary className="cursor-pointer font-medium text-ink-3">CAMOS 方法引用</summary>
                <p className="mt-2">接入状态：{d.camos.status === 'connected' ? '已接入' : '未接入'}。</p>
                <p>写作者声明采用的规则：{d.camos.ruleIds.join('、') || '未记录'}。</p>
                <p>条目 ID 证明引用可追踪，不证明方法已正确应用或事实已批准。</p>
              </details>}
            </TabsContent>
          </Tabs>
          </Card>
        </section>

        <Card>
          <Accordion type="multiple">
            <AccordionItem value="history"><AccordionTrigger><span className="inline-flex items-center gap-2"><History className="size-4" aria-hidden="true" />修改记录 · {row.history.length}</span></AccordionTrigger><AccordionContent>{history}</AccordionContent></AccordionItem>
            <AccordionItem value="review-help">
              <AccordionTrigger>人工全审参考</AccordionTrigger>
              <AccordionContent>
                <p className="text-xs leading-6 text-ink-3">先判断变化是否值得写、是否与已有内容重复。再核对型号、数字、条件、日期、归属和消息状态；认证、商务承诺、客户案例和新领域首篇逐字确认。人审档的所有 WARN 仍须逐项确认，数量不会改变放行规则。</p>
                <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => openDraft('source')}>看原文与证据</Button><Button size="sm" onClick={() => openDraft('zh')}>审中文</Button><Button size="sm" onClick={() => openDraft('en')}>核对英文出口</Button></div>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </Card>
      </div>

      <aside ref={issuePanel} tabIndex={-1} className="min-w-0 space-y-5" aria-label="审稿确认与交付">
        <Card title={<span className="inline-flex items-center gap-2">{row.gate.blocked ? <ShieldAlert className="size-4 text-hot" aria-hidden="true" /> : <FileCheck2 className="size-4 text-accent" aria-hidden="true" />}{row.gate.blocked ? '需要修改' : hasIssues ? '问题确认' : '核对稿件'}</span>} right={<Badge tone={row.gate.blocked ? 'bad' : !hasIssues ? 'muted' : remaining ? 'warn' : 'ok'}>{row.gate.blocked ? '人审待修改' : !hasIssues ? '本版没有待勾选项' : remaining ? '剩余 ' + remaining + ' 项' : '当前问题均已勾选'}</Badge>}>
          {hasIssues && <p className="mb-4 text-xs leading-6 text-ink-3">查看对应原文，再勾选确认。</p>}
          {row.gate.blocked && <p className="mb-4 rounded-control bg-hot-soft p-3 text-xs leading-6 text-hot">请先处理阻断问题，再确认通过。可以随时保存修改和核对进度。</p>}
          {issueList('required')}
          {row.issues.summary.recommendedCount > 0 && <Accordion type="single" collapsible className="mt-2">
            <AccordionItem value="recommended">
              <AccordionTrigger className="text-xs">其他待确认 · {row.issues.summary.recommendedCount} 项</AccordionTrigger>
              <AccordionContent>{issueList('recommended')}</AccordionContent>
            </AccordionItem>
          </Accordion>}
          {!hasIssues && <div className={'flex items-start gap-2 rounded-control p-3 text-sm leading-6 ' + (row.gate.blocked ? 'bg-hot-soft text-hot' : 'bg-bg-sunk text-ink-3')}>{row.gate.blocked ? <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <FileCheck2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}<p>{row.gate.blocked ? '当前未提供可勾选的放行项。请查看稿件与原文，处理否决项后再审核。' : '请核对正文中的事实与原文。'}</p></div>}
          {dirty && <p className="mt-3 text-xs leading-6 text-amber-ink">先保存修改，系统会按新版本重新核对。</p>}
          {hasConfirmableIssues && <>
            <Button className="mt-4 w-full" aria-describedby="draft-confirmation-help" disabled={busy || dirty} onClick={() => void sendReview('update_confirmations', { confirmations }, '已保存问题确认，可稍后继续审稿。')}>保存问题确认</Button>
            <p id="draft-confirmation-help" className="mt-2 text-xs leading-6 text-ink-3">下次可继续；确认通过时也会保存当前勾选。内容或来源变化后需重新核对。</p>
          </>}
        </Card>

        <Card title="当前动作">
          <Button tone={dirty ? 'primary' : 'secondary'} className="w-full" disabled={busy || !dirty} onClick={() => void saveDocument()}><Save aria-hidden="true" />保存修改</Button>
          <p className="my-2 text-xs leading-5 text-ink-3">{dirty ? '有修改尚未保存。保存后将按新版本重新审核。' : '当前版本已保存。'}</p>
          {['draft', 'in_review'].includes(row.status) && row.manual_edit_recovery?.available && <div className="my-3 space-y-2">
            <p className="text-xs leading-6 text-ink-3">已保存的修改需要重新核对。正文保持不变，完成后请继续审稿。</p>
            <Button className="w-full" disabled={busy || dirty} onClick={() => void run('PATCH', '/api/admin/studio/drafts/' + row.id, { version: row.version, ...editableDocument(row.document) }, { success: '已重新保存，请继续核对并提交审稿。' })}>重新核对已存修改</Button>
          </div>}
          <div className="my-4"><Field label="审稿意见（选填）" hint="可补充人工审稿意见或 AI 修订要求。"><Textarea aria-label="审稿意见" value={note} disabled={busy} maxLength={2000} onChange={e => setNote(e.target.value)} placeholder="可留空" className="min-h-20" /></Field></div>
          <details className="my-4 border-y border-line py-1">
            <summary className="min-h-12 cursor-pointer rounded-control py-3 text-sm font-medium text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">AI 修订设置</summary>
            <fieldset disabled={busy || dirty} className="my-4 space-y-2">
              <legend className="mb-2 text-sm font-semibold">修订目标（可多选）</legend>
              <p className="text-xs leading-6 text-ink-3">选择修改目标，生成新版本后再核对。</p>
              {([['clarify_buyer_answer', '更直接回答买家问题'], ['shorten', '压缩篇幅与重复内容'], ['evidence_only', '只保留有依据的说法']] as const).map(([key, text]) => <label key={key} htmlFor={'draft-revision-' + key} className="flex min-h-12 items-center gap-2 text-sm">
                <Checkbox id={'draft-revision-' + key} checked={revisionGoals.includes(key)} onCheckedChange={value => setRevisionGoals(goals => value === true ? [...goals, key] : goals.filter(goal => goal !== key))} />{text}
              </label>)}
            </fieldset>
            <Button className="mb-3 w-full" disabled={busy || dirty || (!revisionGoals.length && !note.trim())} onClick={() => void sendReview('request_revision', { revision_goals: revisionGoals, note }, '已提交 AI 修订请求。完成后请重新审稿。')}>请求 AI 修订</Button>
            {!revisionGoals.length && !note.trim() && <p className="mb-3 text-xs text-ink-3">请选择修改目标，或填写审稿意见。</p>}
          </details>
          {row.review_sync?.status==='stale'&&<label className="mb-3 flex items-start gap-2 text-xs leading-6"><Checkbox checked={englishReviewed} onCheckedChange={value=>setEnglishReviewed(value===true)} disabled={busy||dirty} aria-label={`我已核对当前英文稿（版本 ${row.version}）`} className="mt-1" />我已核对当前英文稿（版本 {row.version}）</label>}
          <div className="flex flex-wrap gap-2">
            {row.status === 'draft' && <Button tone={dirty ? 'secondary' : 'primary'} className="w-full" disabled={busy || dirty} onClick={() => void sendReview('submit', { note }, '已提交审稿。')}>提交审稿</Button>}
            {row.status === 'in_review' && <Button tone={dirty ? 'secondary' : 'primary'} className="w-full" disabled={approvalHold !== null} aria-describedby="approval-hint" onClick={() => void sendReview('approve', { note, confirmations, ...(row.review_sync?.status === 'stale' ? { english_reviewed: englishReviewed } : {}) }, '审核通过，可以导出。')}>确认通过</Button>}
          </div>
          {row.status === 'in_review' && <p id="approval-hint" role="status" className="mt-3 text-xs leading-6 text-ink-3">{approvalHold ?? '确认审核只记录审稿结果，不会自动公开。'}</p>}
        </Card>

        {row.engineer_review&&<Card title="工程师确认记录"><Badge tone={row.engineer_review.mode==='engineer'?'ok':'warn'}>{row.engineer_review.mode==='engineer'?'已有人工回复':'保守写法 · 未获工程署名'}</Badge>
          <p className="mt-2 text-xs leading-6 text-ink-3">{row.engineer_review.mode==='engineer'?'以下为本任务已存档的真实答复，不代表所有公司参数已获许可。':'不代勾工程确认，未确认的公司参数继续保留限制。'}</p>
          <ul className="mt-3 space-y-2 text-xs leading-6">{row.engineer_review.answers.map(a=><li key={a.question_id}>{a.question_id}：{a.choice}{a.note?' · '+a.note:''}</li>)}</ul>
          {row.engineer_review.reply&&<p className="mt-2 text-xs leading-6">{row.engineer_review.reply}</p>}
        </Card>}
        <Card>
          <Accordion type="single" collapsible>
            <AccordionItem value="intervention" className="border-0">
              <AccordionTrigger className="py-1 text-sm"><span className="inline-flex items-center gap-2"><MessageSquareText className="size-4" aria-hidden="true" />记录人工介入</span></AccordionTrigger>
              <AccordionContent className="pb-0 pt-4">
                <p className="mb-4 text-xs leading-6 text-ink-3">没有记录的稿件不会被当作零修改；分母按稿件数计算。</p>
                <label className="flex items-start gap-2.5 text-sm leading-6"><Checkbox checked={substantive} onCheckedChange={value => setSubstantive(value === true)} className="mt-0.5" />本稿需要实质修改才能发布</label>
                <div className="my-4 flex flex-wrap gap-3">{[['fact', '事实'], ['attribution', '归属'], ['conclusion', '结论'], ['title', '标题'], ['format', '格式']].map(([key, name]) => <label key={key} className="flex items-center gap-2 text-xs"><Checkbox checked={categories.includes(key)} onCheckedChange={value => setCategories(v => value === true ? [...v, key] : v.filter(x => x !== key))} />{name}</label>)}</div>
                <Field label="人工耗时（分钟，可留空）"><Input type="number" min="0" max="1440" value={minutes} onChange={e => setMinutes(e.target.value)} /></Field>
                <Field label="耗时归类（选填）"><Select aria-label="耗时归类" value={timingCategory} onChange={e => setTimingCategory(e.target.value)}>
                  <option value="">未归类</option><option value="verify_source">核查原文</option><option value="rewrite_candidate">改写候选</option>
                  <option value="ui_operation">界面操作</option><option value="specialist_check">专业复核</option>
                </Select></Field>
                <label className="my-4 flex items-start gap-2.5 text-sm leading-6"><Checkbox checked={fullReview} onCheckedChange={value => setFullReview(value === true)} className="mt-0.5" />本次完成了逐篇全审</label>
                <Button className="w-full" disabled={busy || dirty || !note.trim()} onClick={() => void run('POST', '/api/admin/studio/drafts/' + row.id + '/intervention', { version: row.version, substantive, categories, minutes: minutes === '' ? null : Number(minutes), ...(timingCategory ? { category: timingCategory } : {}), full_review: fullReview, missed_block: false, major_fact_error: false, note }, { success: '人工介入记录已保存。' })}>保存审稿观察</Button>
                <Button className="mt-3 w-full" disabled={busy || dirty || !note.trim()} onClick={() => void run('POST', '/api/admin/studio/drafts/' + row.id + '/intervention', { version: row.version, substantive: true, categories: ['fact'], minutes: minutes === '' ? null : Number(minutes), ...(timingCategory ? { category: timingCategory } : {}), full_review: fullReview, missed_block: true, major_fact_error: true, note }, { success: '已记录重大事实错误，审稿策略退回上一档。' })}>记录重大事实错误并退档</Button>
                <p className="mt-3 text-xs leading-5 text-ink-3">以上使用“审稿意见”作为说明。记录严重错误时写清原文位置。</p>
              </AccordionContent>
            </AccordionItem>
          </Accordion>
        </Card>
      </aside>
    </div>
    {row.status === 'approved' && <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
      <p className="text-xs text-ink-3">配图可选。</p>
      <Button disabled={busy || dirty} onClick={() => setStage('delivery')}>查看交付</Button>
      <Button tone="primary" disabled={busy || dirty} onClick={() => setStage('cover')}>继续配图</Button>
    </div>}
    </div>

    <section hidden={stage !== 'cover'} aria-label="配图" className="draft-stage-content space-y-5">
      {stage === 'cover' && row.geoSite && row.status === 'approved' && !dirty &&
        <EngineeringVision site={row.geoSite} draftId={row.id} draftVersion={row.version}/>}
      {stage === 'cover' && <DraftCovers key={coverReset} id={row.id} version={row.version} approved={row.status === 'approved'} disabled={busy || dirty} stage="cover" onEditStateChange={navigation.reportCoverEdit} onDelivery={() => setStage('delivery')} onReview={() => setStage('review')} />}
      <DraftFigures id={row.id} version={row.version} />
    </section>

    <section hidden={stage !== 'delivery'} aria-label="交付" className="draft-stage-content space-y-5">
      {stage === 'delivery' && !evidenceHeld && <DraftCovers key={coverReset} id={row.id} version={row.version} approved={row.status === 'approved'} disabled={busy || dirty} stage="delivery" onEditStateChange={navigation.reportCoverEdit} onDelivery={() => setStage('delivery')} onReview={() => setStage('review')} />}
      <Card title="当前稿件与交付版本">
        {row.deliverables && <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm" aria-label="稿件版本对应">
          <dt>正文版本</dt><dd>版本 {row.deliverables.prose.version} · {label[row.deliverables.prose.status]}{dirty && '，尚有未保存修改'}</dd>
          <dt>最近人工批准</dt><dd>{row.deliverables.prose.approvedVersion == null ? '尚未批准' : '版本 ' + row.deliverables.prose.approvedVersion}</dd>
          <dt>封面状态</dt><dd>{coverStateLabels[row.deliverables.cover.state]} · 封面版本 {row.deliverables.cover.revision}</dd>
          <dt>正文配图</dt><dd>{row.deliverables.figures.configuredCount} 张，绑定正文版本 {row.deliverables.figures.boundVersion}</dd>
          <dt>交付包</dt><dd>{evidenceHeld ? '待核验' : bundleLabels[row.deliverables.bundle.state]}</dd>
          <dt>社媒派生</dt><dd>当前版本 {row.deliverables.social.currentVersionCount} 条，旧版 {row.deliverables.social.staleVersionCount} 条</dd>
          <dt>WordPress 送达</dt><dd>{wordpressLabels[row.deliverables.wordpress.state]}{row.deliverables.wordpress.syncedVersion != null && ` · 版本 ${row.deliverables.wordpress.syncedVersion}`}</dd>
        </dl>}
        {row.ledger && <DraftLedgerCard ledger={row.ledger} />}
        <p className="mt-3 text-sm leading-7 text-ink-3">{evidenceHeld ? '已暂停对外交付，内部审稿材料仍可查看。' : row.wordpress.currentSynced && !dirty ? '当前版本与已核对的 WordPress 草稿对应。' : delivery.wordpressWritesAllowed ? '修改稿件后，需要审核当前版本，再更新原 WordPress 草稿。' : row.status === 'approved' && row.deliverables?.bundle.state === 'ready' ? '当前正文与封面均已确认，可直接下载交付包，或在官网发布后派生海外社媒稿。' : OPERATOR_STATUS_COPY.draftPendingConfirmation}</p>
        {row.status === 'approved' && !evidenceHeld && <p className="mt-2 text-sm"><Link to={`/admin/studio/social?tab=derive&draft_id=${encodeURIComponent(row.id)}`} className="font-medium text-accent underline underline-offset-2">去派生本稿的海外社媒帖文 →</Link></p>}
      </Card>
      <Card title="单独下载正文">
        {row.status === 'approved' && !dirty ? <div className="flex flex-wrap gap-3">
          {!evidenceHeld && ['md', 'html', 'docx', 'json'].map(format => <a key={format} href={'/api/admin/studio/drafts/' + row.id + '/export?format=' + format + '&version=' + row.version} className="rounded-control border border-accent/30 px-4 py-3 text-sm font-medium text-accent">{'英文 ' + format.toUpperCase()}</a>)}
          <a href={'/api/admin/studio/drafts/' + row.id + '/export?format=review&version=' + row.version} className="rounded-control border border-line px-4 py-3 text-sm text-ink-3">内部中英审稿包</a>
        </div> : <p className="text-sm leading-7 text-ink-3">人工审核通过并保存后，可下载 Markdown、HTML、Word 和结构化稿件。</p>}
      </Card>
      {(!row.upgrade_context || row.status === 'approved' || row.wordpress.receipt) && <WordPressDraft row={row} dirty={dirty} busy={busy} run={run} />}
    </section>
  </AdminPage>;
}
