import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { evaluatePersonaSsrIntent, type GeoPersona, type SeoGeoBoardResponse } from '@aihot/contracts/studio-seo-geo';
import { useOperatorMode } from './operator-mode';
import { copyText } from '../../lib/clipboard';
import type { useAdminAction } from './action';
import { Badge, Button, Card, Input, Select, Textarea } from './ui';

type Props = { board: Pick<SeoGeoBoardResponse, 'geoPersonas' | 'geoPersonasCustomized' | 'draftPersonaInputs'>; command: ReturnType<typeof useAdminAction> };
type Draft = SeoGeoBoardResponse['draftPersonaInputs'][number];
const endpoint = '/api/admin/studio/seo-geo/personas';
const feedbackLabel = '买家反馈（粘贴英文或中英混合的脱敏原话）';
const samples = [
  ['载入高意向买家反馈示例', '[演练示例文本] Complete 380 W/m2 peak and 135 W/m2 dimmed kWh breakdown with UL 48 and front-service clearance; ready to request BOM, CAD drawing, and formal quote.'],
  ['载入低意向空泛反馈示例', '[演练示例文本] Generic marketing fluff missing operating power specs, UL standards, and clearance; cannot submit and will not inquire.'],
] as const;
const ratings = ['1分 不询盘', '2分 暂缓询盘', '3分 待补条件', '4分 技术询盘', '5分 索取BOM/CAD报价'];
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

function DraftEvaluation({ persona, draft }: { persona: GeoPersona; draft: Draft }) {
  const [reaction, setReaction] = useState(''), [copyStatus, setCopyStatus] = useState('');
  const result = useMemo(() => evaluatePersonaSsrIntent({ persona, titleEn: draft.titleEn, bodyEn: draft.bodyEn, buyerReactionText: reaction }),
    [persona, draft, reaction]);
  const { ssr, coveredConditions, missingConditions } = result;
  async function copy() {
    try { await copyText(result.elicitationPrompt); setCopyStatus('已复制离线预审提示词包 ✓'); }
    catch { setCopyStatus('复制失败，请展开提示词包手动复制。'); }
  }
  return <div className="persona-evaluation">
    <div>
    <label className="block font-medium">{feedbackLabel}<Textarea rows={2} value={reaction} onChange={e => setReaction(e.target.value)}/></label>
    <div className="my-2 flex flex-wrap items-center gap-2"><span className="text-xs text-ink-3">[演练示例文本]</span>
      {samples.map(([label, value]) => <Button size="sm" key={label} onClick={() => setReaction(value)}>{label}</Button>)}
      <Button size="sm" disabled={!reaction} onClick={() => setReaction('')}>清空反馈</Button>
    </div>
    {ssr ? <div className="mt-4"><p className="font-semibold">期望询盘意向分 E[PI] <output className="num">{ssr.expectedIntent.toFixed(2)}</output></p>
      <p className="mb-2 text-xs text-ink-3">用反馈与锚点的词语、字串相似度估算，供编辑参考。</p>
      {ratings.map((label, i) => <div key={label} className="grid grid-cols-[8rem_1fr_3.5rem] items-center gap-2 py-1">
        <span>{label}</span><progress className="h-2 w-full accent-accent" aria-label={label} max={1} value={ssr.pmf[i]}/>
        <span className="num text-right">{(ssr.pmf[i]! * 100).toFixed(1)}%</span></div>)}
      <details className={detailsClass}><summary className="cursor-pointer">arXiv:2510.08338 Eq. 7–9 三组锚点余弦相似度明细 (m=3, ε=0.02)</summary>
        <table className="num mt-2 w-full text-left text-xs"><thead><tr><th scope="col">锚点组</th>
          {ratings.map((_, i) => <th scope="col" key={i}>{i + 1} 分</th>)}</tr></thead><tbody>{ssr.perSetSimilarities.map((row, i) =>
          <tr key={i}><th scope="row">第 {i + 1} 组</th>{row.map((v, j) => <td key={j}>{v.toFixed(3)}</td>)}</tr>)}</tbody></table>
      </details>
    </div> : <p className="mt-3 text-ink-3">待粘贴买家自由文本反馈（可先复制离线预审提示词包生成，或粘贴真实客户脱敏原话）</p>}
    </div>
    <div>
    <h3 className="mb-2 font-semibold">工况覆盖度 {result.coverageScore}%（已覆盖 {coveredConditions.length} / {persona.mandatoryConditions.length} 项必答条件）</h3>
    <ul className="space-y-2">{coveredConditions.map(c => <li key={c.id}><Badge tone="ok"><span className="text-ok-ink">已覆盖</span></Badge> {c.label}
      <span className="ml-2 text-xs text-ink-3">{c.matchedTerms.join(' · ')}</span></li>)}
      {missingConditions.map(c => <li key={c.id}><Badge tone="warn"><span className="text-amber-ink">缺失待补</span></Badge> {c.label}
        <span className="ml-2 text-xs text-ink-3">{c.expectedTerms.join(' · ')}</span></li>)}</ul>
    <Link className="my-3 inline-block text-accent-ink underline" to={'/admin/studio/drafts/' + encodeURIComponent(draft.draftId)}>打开审稿台补齐工况 →</Link>
    <div className="flex flex-wrap items-center gap-2"><Button onClick={copy}>复制 Persona 离线预审提示词包</Button><span role="status">{copyStatus}</span></div>
    {copyStatus.startsWith('复制失败') && <details><summary>查看提示词包</summary><pre className="whitespace-pre-wrap">{result.elicitationPrompt}</pre></details>}
    </div>
  </div>;
}

export function GeoPersonaSsrCard({ board, command }: Props) {
  const expert = useOperatorMode() === 'expert';
  const [personaId, setPersonaId] = useState(''), [draftId, setDraftId] = useState('');
  const persona = board.geoPersonas.find(p => p.id === personaId) ?? board.geoPersonas[0]!;
  const draft = board.draftPersonaInputs.find(d => d.draftId === draftId) ?? board.draftPersonaInputs[0];
  return <Card title="买家工况画像与 SSR 询盘意向预审" className="min-w-0 text-sm leading-6 [&>div:first-child]:flex-wrap"
    right={<Badge tone="info"><span className="whitespace-normal">Persona SSR · 合成意向</span></Badge>}>
    <div className="flex flex-wrap gap-2">{board.geoPersonas.map(p => <button key={p.id} type="button" aria-pressed={p.id === persona.id}
      className={'rounded-full px-3 py-2 ' + (p.id === persona.id ? 'bg-ink text-bg' : 'bg-bg-sunk text-ink-2')} onClick={() => setPersonaId(p.id)}>{p.nameZh}</button>)}</div>
    {draft ? <><label className="my-3 block font-medium">预审英文稿<Select value={draft.draftId} onChange={e => setDraftId(e.target.value)}>
      {board.draftPersonaInputs.map(d => <option key={d.draftId} value={d.draftId}>{d.titleEn} · v{d.version}</option>)}</Select></label>
      <DraftEvaluation key={JSON.stringify([persona, draft.draftId, draft.version])} persona={persona} draft={draft}/></>
      : <><p>暂无可预审的英文稿。</p><ul className="list-disc pl-5">{persona.mandatoryConditions.map(c => <li key={c.id}>{c.label}</li>)}</ul></>}
    <details className={detailsClass} open={expert}><summary>查看画像工况与买家追问</summary>
    <div className="my-4 grid gap-4 border-y border-line py-4 lg:grid-cols-2">
      <div><h3 className="font-semibold">{persona.roleLabel} · {persona.regionLabel}</h3>
        <p lang="en">{persona.operatingContextEn}</p><p className="mt-2" lang="en">{persona.budgetAndTariffEn}</p>
        <div className="mt-2 flex flex-wrap gap-2">{persona.complianceStandards.map((s, i) => <Badge key={i}>{s}</Badge>)}</div></div>
      <div><h3 className="font-semibold">买家追问</h3><ul lang="en" className="list-disc space-y-1 pl-5">{persona.fanOutPromptsEn.map((p, i) => <li key={i}>{p}</li>)}</ul></div>
    </div>
      <a className="text-xs text-accent underline" href="https://arxiv.org/abs/2510.08338" target="_blank" rel="noreferrer">SSR 方法来源 · arXiv:2510.08338</a>
    </details>
    <PersonaEditor key={JSON.stringify(persona)} persona={persona} board={board} command={command}/>
  </Card>;
}
