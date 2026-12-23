import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { geoToolUrl } from '../../lib/geo';
import {
  COMMERCIAL_KB_PAGE_SIZE, evaluateBuyerPersonaPreflight, type CommercialKbQuery, type CommercialKbResult,
  type KnowledgeCard, type KnowledgeEvidence, type KnowledgeLink, type PersonaJudgment, type GeoPersona, type SeoGeoBoardResponse,
} from '@aihot/contracts/studio-seo-geo';
import { useOperatorMode } from './operator-mode';
import type { useAdminAction } from './action';
import { bj } from './format';
import { Badge, Button, Card, CopyActionButton, Input, Select, Textarea } from './ui';

type Props = { board: Pick<SeoGeoBoardResponse, 'geoPersonas' | 'geoPersonasCustomized' | 'draftOptions' | 'selectedDraftPersonaInput' | 'personaJudgments'>; command: ReturnType<typeof useAdminAction> };
type Draft = NonNullable<SeoGeoBoardResponse['selectedDraftPersonaInput']>;
const endpoint = '/api/admin/studio/seo-geo/personas';
const ratings = ['不询盘', '暂缓询盘', '待补条件', '技术询盘', '索取正式报价'];
const detailsClass = 'operator-disclosure mt-3 rounded-control bg-bg-sunk p-3';

const evidenceLabels = { fact: '企业事实', competitor: '竞对', source: '目标信源' };
const factPermissions: Record<string, string> = { INTERNAL_DRAFT: '内部草稿', LABELED_SCENARIO: '标注假设后用于估算', INTERNAL_GOVERNANCE: '内部口径', CONTENT_PLANNING: '选题规划', INTERNAL_EVIDENCE_REVIEW: '内部证据审查' };
const factStatuses: Record<string, string> = { SOURCE_DRAFT: '原件草稿', SOURCE_CONTEXT: '原件上下文', HISTORICAL: '历史版本', CONFLICT_OR_GAP_OPEN: '仍有冲突或缺项', ORIGINAL_NUMBER_MATCHED: '原件编号已核', ORIGINAL_DOCUMENT_READ: '原件已读', DRAFT_REVIEW: '待审稿', PENDING_CRM_SOURCE: '待补询盘原文', PARTIAL_USER_DECISION: '部分口径已定', WORDING_DECIDED: '表述已定', USER_DISPOSITION_DECIDED_SOURCE_LOCATED: '决定已有原件定位', CANDIDATE_NOT_ACTIVATED: '候选版本', ACTIVE_ESTIMATE_POLICY: '生效估算规则' };
const kbActions = { all: '查资料', reply: '首次询盘回复包', replacement: '旧页替换稿' } as const;
const kbLinkStyle = 'break-all text-accent-ink underline underline-offset-2';
function EvidenceLinks({ links }: { links: KnowledgeLink[] }) {
  return <ul className="space-y-1">{links.map(link => <li key={link.url}>
    <a className={kbLinkStyle} href={link.url} target="_blank" rel="noreferrer">{link.label || link.url}</a>
  </li>)}</ul>;
}
function EvidenceRecord({ row }: { row: KnowledgeEvidence }) {
  const status = row.status === 'verified' ? '本轮已核' : row.status === 'archive_only' ? '历史存档'
    : row.status === 'unavailable' ? '本轮未核实' : factStatuses[row.status] || row.status || '状态未注明';
  return <article className="min-w-0 space-y-1 break-words rounded-control border border-line bg-surface p-3">
    <div className="flex flex-wrap items-center gap-2"><Badge>{evidenceLabels[row.kind]}</Badge>
      <Badge tone={row.status === 'verified' ? 'ok' : 'warn'}>{status}</Badge>
      <span className="break-all">{row.id}{row.kind === 'fact' && row.cfgId && ' · ' + row.cfgId}</span></div>
    <h4 className="font-semibold">{row.title}</h4>
    {row.kind === 'fact' ? <>
      <p>{[row.item !== row.title && row.item, row.recordType, row.family].filter(Boolean).join(' · ')}</p>
      {row.requestedFamily && <p>请求系列 · {row.requestedFamily}</p>}
      <p>适用范围 · {row.scope || '未注明'}</p><p>用途许可 · {factPermissions[row.permission] || row.permission || '未注明'}</p>
      {row.commercialCopy && row.commercialCopy !== row.excerpt && <p>记录中的商业表述 · {row.commercialCopy}</p>}
    </> : <>
      <p>{row.organization} · {row.topic}</p>
      <p>{row.kind === 'competitor' ? '仅供内部竞对比对' : '供选题查证'} · 最近检查 {row.accessedAt || '未注明'}</p>
      {row.summary && <p>{row.summary}</p>}
      {row.status !== 'verified' && row.observation && <p>核对备注 · {row.observation}</p>}
    </>}
    {row.excerpt && <blockquote className="whitespace-pre-wrap border-l-2 border-line pl-3">{row.excerpt}</blockquote>}
    {row.locator && <p>原文位置 · {row.locator}</p>}
    {row.links.length ? <EvidenceLinks links={row.links}/> : <p className="text-ink-3">包内未提供可打开的出处链接。</p>}
  </article>;
}
function ManualKnowledgeCard({ card }: { card: KnowledgeCard }) {
  const [body, setBody] = useState(card.body);
  const [feedback, setFeedback] = useState('');
  const replacement = card.kind === 'replacement';
  return <section aria-label={card.title} className="space-y-3 border-t border-line pt-3">
    <h3 className="text-sm font-semibold">{card.title}</h3><p>{card.topic} · {card.id}</p>
    {replacement && <dl className="space-y-1">
      <dt className="font-medium">原页 URL</dt><dd>{card.sourceUrl
        ? <a className={kbLinkStyle} href={card.sourceUrl} target="_blank" rel="noreferrer">{card.sourceUrl}</a> : '未提供可打开的原页链接'}</dd>
      <dt className="font-medium">替换位置</dt><dd>{card.location || '未注明'}</dd>
      <dt className="font-medium">原句</dt><dd className="whitespace-pre-wrap">{card.originalText || '未提供'}</dd>
      <dt className="font-medium">替换原因</dt><dd>{card.reason || '未注明'}</dd>
    </dl>}
    {card.copyIssue ? <p role="status" className="studio-status-enter text-amber-ink">{card.copyIssue}</p> : <>
      <label className="block">{replacement ? '英文替换段落（人工采用）' : '首次询盘回复正文'}
        <Textarea rows={6} value={body} onChange={e => { setBody(e.target.value); setFeedback(''); }}/></label>
      <div className="flex flex-wrap items-center gap-2">
        <CopyActionButton
          text={body.trim() ? body : ''}
          label={replacement ? '复制替换段落' : '复制回复正文'}
          onCopied={() => setFeedback('已复制当前正文')}
          onError={() => setFeedback('复制失败，请选中正文手动复制。')}
        />
        <span role="status" className={feedback ? 'studio-status-enter text-xs text-ok-ink' : 'text-xs'}>{feedback}</span>
      </div>
    </>}
    <details className={detailsClass}><summary className="cursor-pointer">查看原依据（{card.references.length}{card.references.length < card.referenceCount && ' / ' + card.referenceCount}）</summary>
      <ul className="mt-2 space-y-2">{card.references.map(ref => <li key={JSON.stringify([ref.id, ref.evidence?.id])}>
        {ref.evidence ? <>{ref.id !== ref.evidence.id && <p>引用编号 · {ref.id}</p>}<EvidenceRecord row={ref.evidence}/></>
          : <p>{ref.id} · 当前包未找到此依据</p>}
      </li>)}</ul>
    </details>
    <div><h4 className="font-medium">附件{card.attachments.length < card.attachmentCount && '（前 ' + card.attachments.length + ' / ' + card.attachmentCount + '）'}</h4>
      {card.attachments.length ? <EvidenceLinks links={card.attachments}/> : '未提供可打开的附件'}</div>
    <p><strong>下一步</strong> · {card.nextStep || '未注明'}</p>
  </section>;
}
type KnowledgeBinding = {
  onBind?: (card: Pick<KnowledgeCard,'id'|'kind'|'title'>, remove?:boolean) => void;
  pending?: (id:string)=>boolean;
  linked?: {knowledgeCards?:Pick<KnowledgeCard,'id'|'kind'|'title'>[];replyCardId?:string;replacementCardId?:string};
};
function CommercialKnowledgeSearch({onBind,linked,pending}:KnowledgeBinding) {
  const [text, setText] = useState('');
  const [query, setQuery] = useState<CommercialKbQuery>({ scope: 'all', q: '', page: 1 });
  const [response, setResponse] = useState<{ query: CommercialKbQuery; data: CommercialKbResult | 'error' }>();
  const result = response?.query === query ? response.data : undefined;
  const cards = query.scope === 'reply' || query.scope === 'replacement';
  function search(scope: CommercialKbQuery['scope'], q: string) {
    setText(q);
    setQuery({ scope, q, page: 1 });
  }
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ scope: query.scope, q: query.q, page: String(query.page) });
    if (query.cardId) params.set('cardId', query.cardId);
    async function read() {
      try {
        const res = await fetch('/api/admin/studio/seo-geo/commercial-kb?' + params, {
          credentials: 'same-origin', cache: 'no-store', signal: controller.signal,
        });
        if (!res.ok) throw Error();
        const data: CommercialKbResult = await res.json();
        if (!controller.signal.aborted) setResponse({ query, data });
      } catch {
        if (!controller.signal.aborted) setResponse({ query, data: 'error' });
      }
    }
    void read();
    return () => controller.abort();
  }, [query]);
  return <div className="mt-3 min-w-0 space-y-3 break-words text-sm leading-6">
    <div>{linked?.knowledgeCards?.map(card=><div key={card.kind+card.id} className="flex flex-wrap items-center gap-2">
      <Button size="sm" onClick={()=>{setText(card.id);setQuery({scope:card.kind,q:card.id,page:1,cardId:card.id})}}>已关联 · {card.title}</Button>
      <Button size="sm" busy={pending?.(card.id)} onClick={()=>onBind?.(card,true)}>解除关联</Button>
    </div>)}</div>
    <div role="group" aria-label="商业资料与手工动作"  className="flex flex-wrap gap-2">
      {(['all', 'reply', 'replacement'] as const).map(scope => <Button type="button" size="sm" key={scope}
        aria-pressed={scope === (cards ? query.scope : 'all')} onClick={() => search(scope, '')}>{kbActions[scope]}</Button>)}</div>
    <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); search(query.scope, text); }}>
      {!cards && <label>检索范围<Select value={query.scope} onChange={e => search(e.target.value as CommercialKbQuery['scope'], text)}>
        <option value="all">全部资料</option>{(['fact', 'competitor', 'source'] as const).map(kind =>
          <option key={kind} value={kind}>{evidenceLabels[kind]}</option>)}</Select></label>}
      <label className="min-w-0 flex-1">{cards ? '卡片编号、情景或标题' : '记录编号、配置编号或中英文名称'}
        <Input value={text} maxLength={200} placeholder="多个词用空格分隔" onChange={e => setText(e.target.value)}/></label>
      <Button type="submit" size="sm">查询</Button>
    </form>
    {result === undefined ? <p role="status">正在读取本机资料包…</p> :
      result === 'error' ? <p role="alert" className="studio-alert-enter text-hot">读取失败，请检查后台登录后重新查询。</p> :
      result.state !== 'ready' ? <p role="status">{result.state === 'missing'
        ? '本机尚未安装商业知识库资料包。' : '本机资料包不完整或格式有误，请核对后重新查询。'}</p> : <>
        <p>企业资料 {result.release} · 快照日期 {result.asOf}</p>
        <ul className="text-xs text-ink-2"><li>企业事实 {result.counts.fact.total} 条 · 用途见各条记录</li>
          {(['competitor', 'source'] as const).map(kind => {
            const count = result.counts[kind];
            return <li key={kind}>{evidenceLabels[kind]} {count.total} 条 · 本轮已核 {count.verified} · 其余候选 {count.total - count.verified}
              {'（历史 ' + count.archiveOnly + '、待核 ' + count.unavailable + '）'}</li>;
          })}</ul>
        <p role="status">{result.total ? '匹配 ' + result.total + ' 条' : cards ? '未找到匹配的卡片。' : '未找到匹配的资料。'}</p>
        {result.rows.map(row => <EvidenceRecord key={row.id} row={row}/>)}
        {!!result.cards.length && <label className="block">选择卡片<Select value={result.card?.id ?? ''}
          onChange={e => setQuery({ ...query, cardId: e.target.value || undefined })}>
          <option value="">请选择</option>{result.cards.map(card => <option key={card.id} value={card.id}>{card.title} · {card.id}</option>)}</Select></label>}
        {result.card && <><ManualKnowledgeCard key={result.card.id} card={result.card}/>
          {onBind && !linked?.knowledgeCards?.some(c=>c.id===result.card!.id) && <Button size="sm" busy={pending?.(result.card.id)} onClick={()=>onBind(result.card!)}>关联到当前项目资料体检</Button>}</>}
        {(result.total > COMMERCIAL_KB_PAGE_SIZE || query.page > 1) && <div className="flex items-center gap-2">
          <Button type="button" size="sm" disabled={query.page === 1} onClick={() => setQuery({ ...query, page: query.page - 1, cardId: undefined })}>上一页</Button>
          <span>第 {query.page} 页</span>
          <Button type="button" size="sm" disabled={query.page * COMMERCIAL_KB_PAGE_SIZE >= result.total} onClick={() => setQuery({ ...query, page: query.page + 1, cardId: undefined })}>下一页</Button>
        </div>}
    </>}
  </div>;
}
export function CommercialKnowledgePanel(props:KnowledgeBinding) {
  const [open, setOpen] = useState(false);
  return <details className={detailsClass} onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer text-sm font-medium">商业知识库</summary>
    {open && <CommercialKnowledgeSearch {...props}/>}
  </details>;
}

function PersonaEditor({ persona, board, command }: Props & { persona: GeoPersona }) {
  const expert = useOperatorMode() === 'expert';
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const read = (key: string) => String(form.get(key)).trim();
    const updated = { ...persona, nameZh: read('nameZh'), budgetAndTariffEn: read('budget'), operatingContextEn: read('context'),
      complianceStandards: read('standards').split(/[,，]/).map(s => s.trim()).filter(Boolean),
      fanOutPromptsEn: read('prompts').split('\n').map(s => s.trim()).filter(Boolean) };
    await command.run('POST', endpoint, { personas: board.geoPersonas.map(p => p.id === persona.id ? updated : p) }, { success: '画像配置已保存' });
  }
  return <details open={expert} className={detailsClass}><summary className="cursor-pointer font-medium">编辑/自定义买家画像参数</summary>
    <form className="mt-3 grid gap-3" onSubmit={save}>
      <label>画像名称<Input name="nameZh" required minLength={2} maxLength={80} defaultValue={persona.nameZh}/></label>
      <label>项目工况（英文）<Textarea name="context" required minLength={20} maxLength={600} defaultValue={persona.operatingContextEn}/></label>
      <label>{ACTIVE_PACK.slot4Editorial.energyBudgetHeading ? '预算与电价' : '预算与费用条件'}（英文）<Textarea name="budget" required minLength={10} maxLength={300} defaultValue={persona.budgetAndTariffEn}/></label>
      <label>适用标准（逗号分隔）<Input name="standards" required defaultValue={persona.complianceStandards.join(', ')}/></label>
      <label>买家追问（每行一项）<Textarea name="prompts" rows={4} required defaultValue={persona.fanOutPromptsEn.join('\n')}/></label>
      <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={command.busy}>保存画像配置</Button>
        {board.geoPersonasCustomized && <Button type="button" disabled={command.busy}
          onClick={() => command.run('POST', endpoint, { reset: true }, { success: '已恢复默认画像' })}>{ACTIVE_PACK.slot2Strategy.defaultGeoPersonas.length === 4 ? '恢复默认四类画像' : '恢复默认画像'}</Button>}
      </div>
    </form>
  </details>;
}

function DraftEvaluation({ persona, draft, judgment, command }: {
  persona: GeoPersona; draft: Draft; judgment?: PersonaJudgment; command: Props['command'];
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const result = useMemo(() => evaluateBuyerPersonaPreflight({ persona, titleEn: draft.titleEn, bodyEn: draft.bodyEn }), [persona, draft]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    await command.run('POST', '/api/admin/studio/seo-geo/persona-preflight', {
      draftId: draft.draftId, personaId: persona.id, rating: Number(form.get('rating')),
      buyerReactionText: form.get('buyerReactionText'), rationale: form.get('rationale'),
    }, {success: '人工预审结论已保存'});
  }
  return <div className="persona-evaluation">
    <div className="min-w-0 break-words">
      <h3 className="mb-2 font-semibold">必答工况提及检查</h3>
      <p className="num">已提及 {result.coveredConditions.length} / {persona.mandatoryConditions.length} 项</p>
      <ul className="mt-2 space-y-2">{result.coveredConditions.map(c => <li key={c.id}><Badge tone="ok">已提及</Badge> {c.label}
        <blockquote className="text-ink-2" lang="en">{c.excerpt}</blockquote></li>)}
        {result.missingConditions.map(c => <li key={c.id}><Badge tone="warn">未提及</Badge> {c.label}</li>)}</ul>
      <Link className="my-3 inline-block text-accent-ink underline" to={'/admin/studio/drafts/' + encodeURIComponent(draft.draftId)}>打开审稿台补齐工况 →</Link>
    </div>
    <div className="min-w-0 break-words">
      <div className="flex flex-wrap items-center gap-2">
        <CopyActionButton
          size="md"
          text={result.elicitationPrompt}
          label="复制离线预审提示词"
          onCopied={() => setCopyStatus('已复制离线预审提示词')}
          onError={() => setCopyStatus('复制失败，请展开提示词手动复制。')}
        />
        <span role="status" className={copyStatus ? 'studio-status-enter text-xs text-ok-ink' : 'text-xs'}>{copyStatus}</span>
      </div>
      {copyStatus.startsWith('复制失败') && <details><summary>查看提示词</summary><pre className="whitespace-pre-wrap">{result.elicitationPrompt}</pre></details>}
      {judgment && <div className="my-3 rounded-control bg-bg-sunk p-3">
        <h3 className="font-semibold">最近人工结论 · {judgment.rating} {ratings[judgment.rating - 1]}</h3>
        <p>{judgment.rationale}</p><time dateTime={judgment.recordedAt}>记录于 {bj(judgment.recordedAt, true)}（北京时间）</time>
      </div>}
      <form className="mt-3 grid gap-3" onSubmit={save}>
        <label>外部 AI 或买家反馈（已脱敏）<Textarea name="buyerReactionText" rows={3} required minLength={10} maxLength={4000}/></label>
        <label>人工判断档位<Select name="rating" defaultValue="" required><option value="" disabled>选择 1–5 档</option>
          {ratings.map((label, i) => <option key={label} value={i+1}>{i+1} {label}</option>)}</Select></label>
        <label>一句话理由<Input name="rationale" required minLength={4} maxLength={500}/></label>
        <div><Button type="submit" tone="primary" disabled={command.busy}>保存人工预审结论</Button></div>
      </form>
    </div>
  </div>;
}

export function BuyerPersonaPreflightCard({ board, command }: Props) {
  const expert = useOperatorMode() === 'expert';
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [personaId, setPersonaId] = useState('');
  const persona = board.geoPersonas.find(p => p.id === personaId) ?? board.geoPersonas[0]!;
  const draft = board.selectedDraftPersonaInput;
  return <Card title="买家画像预审" className="min-w-0 text-sm leading-6 [&>div:first-child]:flex-wrap">
    <div className="flex flex-wrap gap-2">{board.geoPersonas.map(p => <button key={p.id} type="button" aria-pressed={p.id === persona.id}
      className={'touch-manipulation rounded-full px-3 py-2 transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ' + (p.id === persona.id ? 'bg-ink text-bg' : 'bg-bg-sunk text-ink-2 hover:bg-bg-muted')} onClick={() => setPersonaId(p.id)}>{p.nameZh}</button>)}</div>
    {board.draftOptions.length > 0 && <label className="my-3 block font-medium">预审英文稿<Select value={draft?.draftId ?? ''}
      onChange={e => navigate(geoToolUrl(params, 'preflight', { draftId: e.target.value }), {preventScrollReset: true})}>
      {!draft && <option value="">请选择稿件</option>}
      {draft && !board.draftOptions.some(d => d.draftId === draft.draftId) && <option value={draft.draftId}>{draft.titleEn} · v{draft.version}</option>}
      {board.draftOptions.map(d => <option key={d.draftId} value={d.draftId}>{d.titleEn} · v{d.version}</option>)}</Select></label>}
    {draft ? <DraftEvaluation key={JSON.stringify([persona.id, draft.draftId, draft.version])} persona={persona} draft={draft} command={command}
      judgment={board.personaJudgments.find(j => j.draftId === draft.draftId && j.personaId === persona.id)}/>
      : <p>{board.draftOptions.length ? '所选稿件不可用。' : '暂无可预审的英文稿。'}</p>}
    <details className={detailsClass} open={expert}><summary>查看画像工况与买家追问</summary>
    <div className="my-4 grid gap-4 border-y border-line py-4 lg:grid-cols-2">
      <div><h3 className="font-semibold">{persona.roleLabel} · {persona.regionLabel}</h3>
        <p lang="en">{persona.operatingContextEn}</p><p className="mt-2" lang="en">{persona.budgetAndTariffEn}</p>
        <div className="mt-2 flex flex-wrap gap-2">{persona.complianceStandards.map((s, i) => <Badge key={i}>{s}</Badge>)}</div></div>
      <div><h3 className="font-semibold">买家追问</h3><ul lang="en" className="list-disc space-y-1 pl-5">{persona.fanOutPromptsEn.map((p, i) => <li key={i}>{p}</li>)}</ul></div>
    </div>
    </details>
    <PersonaEditor key={JSON.stringify(persona)} persona={persona} board={board} command={command}/>
  </Card>;
}
