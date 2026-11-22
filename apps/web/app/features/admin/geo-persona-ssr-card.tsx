import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { evaluateBuyerPersonaPreflight, type PersonaJudgment, type GeoPersona, type SeoGeoBoardResponse } from '@aihot/contracts/studio-seo-geo';
import { useOperatorMode } from './operator-mode';
import { copyText } from '../../lib/clipboard';
import type { useAdminAction } from './action';
import { bj } from './format';
import { Badge, Button, Card, Input, Select, Textarea } from './ui';

type Props = { board: Pick<SeoGeoBoardResponse, 'geoPersonas' | 'geoPersonasCustomized' | 'draftOptions' | 'selectedDraftPersonaInput' | 'personaJudgments'>; command: ReturnType<typeof useAdminAction> };
type Draft = NonNullable<SeoGeoBoardResponse['selectedDraftPersonaInput']>;
const endpoint = '/api/admin/studio/seo-geo/personas';
const ratings = ['不询盘', '暂缓询盘', '待补条件', '技术询盘', '索取正式报价'];
const detailsClass = 'operator-disclosure mt-3 rounded-control bg-bg-sunk p-3';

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
      <label>预算与电价（英文）<Textarea name="budget" required minLength={10} maxLength={300} defaultValue={persona.budgetAndTariffEn}/></label>
      <label>适用标准（逗号分隔）<Input name="standards" required defaultValue={persona.complianceStandards.join(', ')}/></label>
      <label>买家追问（每行一项）<Textarea name="prompts" rows={4} required defaultValue={persona.fanOutPromptsEn.join('\n')}/></label>
      <div className="flex flex-wrap gap-2"><Button type="submit" tone="primary" disabled={command.busy}>保存画像配置</Button>
        {board.geoPersonasCustomized && <Button type="button" disabled={command.busy}
          onClick={() => command.run('POST', endpoint, { reset: true }, { success: '已恢复默认画像' })}>恢复默认四类画像</Button>}
      </div>
    </form>
  </details>;
}

function DraftEvaluation({ persona, draft, judgment, command }: {
  persona: GeoPersona; draft: Draft; judgment?: PersonaJudgment; command: Props['command'];
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const result = useMemo(() => evaluateBuyerPersonaPreflight({ persona, titleEn: draft.titleEn, bodyEn: draft.bodyEn }), [persona, draft]);
  async function copy() {
    try { await copyText(result.elicitationPrompt); setCopyStatus('已复制离线预审提示词'); }
    catch { setCopyStatus('复制失败，请展开提示词手动复制。'); }
  }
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
      <p>已提及 {result.coveredConditions.length} / {persona.mandatoryConditions.length} 项</p>
      <ul className="mt-2 space-y-2">{result.coveredConditions.map(c => <li key={c.id}><Badge tone="ok">已提及</Badge> {c.label}
        <blockquote className="text-ink-2" lang="en">{c.excerpt}</blockquote></li>)}
        {result.missingConditions.map(c => <li key={c.id}><Badge tone="warn">未提及</Badge> {c.label}</li>)}</ul>
      <Link className="my-3 inline-block text-accent-ink underline" to={'/admin/studio/drafts/' + encodeURIComponent(draft.draftId)}>打开审稿台补齐工况 →</Link>
    </div>
    <div className="min-w-0 break-words">
      <Button onClick={copy}>复制离线预审提示词</Button> <span role="status">{copyStatus}</span>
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
  const [personaId, setPersonaId] = useState('');
  const persona = board.geoPersonas.find(p => p.id === personaId) ?? board.geoPersonas[0]!;
  const draft = board.selectedDraftPersonaInput;
  return <Card title="买家画像预审" className="min-w-0 text-sm leading-6 [&>div:first-child]:flex-wrap">
    <div className="flex flex-wrap gap-2">{board.geoPersonas.map(p => <button key={p.id} type="button" aria-pressed={p.id === persona.id}
      className={'rounded-full px-3 py-2 ' + (p.id === persona.id ? 'bg-ink text-bg' : 'bg-bg-sunk text-ink-2')} onClick={() => setPersonaId(p.id)}>{p.nameZh}</button>)}</div>
    {board.draftOptions.length > 0 && <label className="my-3 block font-medium">预审英文稿<Select value={draft?.draftId ?? ''}
      onChange={e => navigate('?' + new URLSearchParams({view: 'preflight', draftId: e.target.value}), {preventScrollReset: true})}>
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
