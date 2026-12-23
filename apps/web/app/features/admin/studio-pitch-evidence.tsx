import { useState } from 'react';
import { Badge, Button, Field, Input, Time } from './ui';
import {
  pitchPath, type Material, coverageLabels, type CoverageStatus, type Fact, type Subquestion, opLabels,
  type Edit, type V2, type Prep, type PitchRow, type Run, muted, warning
} from './studio-pitch-model';
import { publicPitchUrl } from '@aihot/contracts/studio-pitch';
import { SourceLink } from './material-source';

export const readable = (material: Material) => !material.body_status || material.body_status === 'ok';
export const disclosure = 'cursor-pointer break-words text-sm font-medium text-accent';
export const inset = 'min-w-0 space-y-2 rounded-control bg-bg-sunk p-3 [overflow-wrap:anywhere]';
export const changeEntries = (v2: V2) => v2.edit_plan.map((edit, index) => ({ edit, index })).filter(({ edit }) => edit.op !== 'keep');
export const changeHeading = (v2: V2, edit: Edit) => edit.heading?.trim()
  || v2.subquestions.find(question => question.id === edit.subquestion)?.zh || (edit.paragraph ? '原文 ' + edit.paragraph : '新章节');

function Demand({ demand }: { demand: Subquestion['demand'] }) {
  if (!demand?.queries.length && !demand?.inquiries) return <p className={muted}>无需求数据</p>;
  return <div className={muted}>
    <p>需求信号：{demand?.inquiries ?? 0} 条已登记询盘</p>
    {!!demand?.queries.length && <ul className="mt-1 space-y-1">
      {demand.queries.map(({ query, impressions, position }, i) => <li key={i}>{query} · 曝光 {impressions} · {position == null ? '无排名数据' : '排名 ' + position}</li>)}
    </ul>}
  </div>;
}

function EvidenceList({ entries, v2 }: { entries: (string | Partial<Fact>)[]; v2: V2 }) {
  if (!entries.length) return null;
  return <ul className="space-y-2 text-sm">
    {entries.map((entry, i) => {
      const id = typeof entry === 'string' ? entry : entry.id;
      const fact = v2.facts.find(item => item.id === id) ?? (typeof entry === 'string' ? null : entry);
      return <li key={i} className="space-y-1 border-l-2 border-line-strong pl-2 [overflow-wrap:anywhere]">
        {fact ? <>
          {fact.statement && <p>{fact.statement}</p>}
          {fact.quote && <blockquote className={muted}>原文：{fact.quote}</blockquote>}
          {fact.url ? <SourceLink url={fact.url} title={fact.attribution || fact.url} /> : fact.attribution && <p className={muted}>{fact.attribution}</p>}
        </> : <p className={muted}>未返回证据详情{id ? '（' + id + '）' : ''}</p>}
      </li>;
    })}
  </ul>;
}

function EvidenceLookup({ pitch, question, run, busy }: { pitch: PitchRow; question: Subquestion; run: Run; busy: boolean }) {
  const [url, setUrl] = useState('');
  const valid = !url.trim() || !!publicPitchUrl(url.trim());
  return <form className="space-y-2" onSubmit={async e => {
    e.preventDefault();
    if (busy || !valid) return;
    if (await run('POST', pitchPath(pitch.id) + '/evidence', { version: pitch.version, subquestion_id: question.id, ...(url.trim() ? { url: url.trim() } : {}) },
      { success: '已安排自动查找。取得原文后会重新核对范围与大纲。' })) setUrl('');
  }}>
    <p className={muted}>系统查找并读取公开资料，补齐这一题的回答依据。取得资料后会重新拟定大纲，可能调用模型并产生费用。</p>
    <Button type="submit" size="sm" disabled={busy || !valid}>自动查找这一题</Button>
    <details>
      <summary className={disclosure}>我有参考链接（选填）</summary>
      <Field label="补充公开证据链接（选填）" hint="已有原始资料时可加快核对。留空也能自动查找。">
        <Input type="url" aria-label={'补充证据链接：' + question.zh} placeholder="https://" value={url} onChange={e => setUrl(e.target.value)} disabled={busy} />
      </Field>
    </details>
  </form>;
}

export function Coverage({ pitch, v2, run, busy, editable, pendingPlan = false }: { pitch: PitchRow; v2: V2; run: Run; busy: boolean; editable: boolean; pendingPlan?: boolean }) {
  const statuses: CoverageStatus[] = ['missing', 'engineer', 'page_weak', 'direct', 'calc', 'page_good'];
  return <div className="space-y-3">
    <h3 className="text-sm font-semibold">买家子问题覆盖</h3>
    {pendingPlan && !!v2.subquestions.length && <p className={muted}>编辑计划尚未返回。以下仅为自动检索和计算结果；未命中不代表旧页没有答案。</p>}
    {!v2.subquestions.length && <p className={muted}>本次未返回买家子问题。</p>}
    {statuses.map(status => {
      const questions = v2.subquestions.filter(question => question.coverage.status === status);
      if (!questions.length) return null;
      return <section key={status} className="space-y-2">
        <h4 className="text-sm font-medium">{status === 'missing' && pendingPlan ? '待核对旧页与资料' : coverageLabels[status]} · {questions.length} 题</h4>
        {questions.map(question => <article key={question.id} className={inset}>
          <h5 className="text-sm font-medium">{question.zh || question.en}</h5>
          {question.coverage.reason && <p className={muted}>{question.coverage.reason}</p>}
          {question.coverage.action && <p className={muted}>下一步：{question.coverage.action}</p>}
          {!!question.coverage.page_paragraphs?.length && <details>
            <summary className={disclosure}>查看旧页依据（{question.coverage.page_paragraphs.join('、')}）</summary>
            <ul className="mt-2 space-y-2 text-sm">{question.coverage.page_paragraphs.map(id => <li key={id}>
              {id}：{v2.paragraphs.find(paragraph => paragraph.id === id)?.text || '未返回段落原文'}
            </li>)}</ul>
          </details>}
          <EvidenceList entries={question.coverage.evidence ?? []} v2={v2} />
          <Demand demand={question.demand} />
          {editable && (status === 'missing' || status === 'page_weak') && <EvidenceLookup pitch={pitch} question={question} run={run} busy={busy} />}
        </article>)}
      </section>;
    })}
  </div>;
}

export function EditPlan({ v2, inclusion }: { v2: V2; inclusion?: { included: boolean[]; headings: string[]; setHeading: (index: number, value: string) => void; toggle: (index: number) => void; busy: boolean } }) {
  const keeps = v2.edit_plan.filter(edit => edit.op === 'keep');
  const changes = changeEntries(v2);
  return <div className="space-y-3">
    <h3 className="text-sm font-semibold">编辑计划：这次补了什么</h3>
    {v2.conclusion === 'no_change' ? <p className={muted}>无需升级。旧页已经覆盖本次要回答的问题，可以保留原文。</p>
      : !changes.length && <p className={muted}>还没有可确认的改写或新增项。</p>}
    {changes.map(({ edit, index }, i) => {
      const question = v2.subquestions.find(item => item.id === edit.subquestion);
      const heading = changeHeading(v2, edit);
      return <article key={index} className={inset}>
        <h4 className="text-sm font-medium">{opLabels[edit.op]} · {heading}</h4>
        {inclusion && <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={inclusion.included[i]} disabled={inclusion.busy} onChange={() => inclusion.toggle(i)} aria-label={'保留改动：' + heading} />
          本次纳入
        </label>}
        {inclusion && <Input aria-label={'第 ' + (i + 1) + ' 处改动的小节标题'} maxLength={200}
          disabled={inclusion.busy || !inclusion.included[i]} value={inclusion.headings[i]}
          onChange={event => inclusion.setHeading(i, event.target.value)} />}
        {edit.paragraph && <p className={muted}>{edit.op === 'insert_after' ? '插入在原文之后：' : '改写原文：'}{edit.paragraph}</p>}
        <p className="text-sm">买家问题：{question?.zh || question?.en || '未返回对应问题'}</p>
        {edit.reason && <p className={muted}>修改理由：{edit.reason}</p>}
        <p className={muted}>所用依据：{edit.facts?.length ? '' : question?.coverage.action || '没有列出可用事实'}</p>
        <EvidenceList entries={edit.facts ?? []} v2={v2} />
        <Demand demand={question?.demand} />
      </article>;
    })}
    {!!keeps.length && <details className={inset}>
      <summary className={disclosure}>原样保留 {keeps.length} 段</summary>
      <ul className="space-y-2 text-sm">{keeps.map(({ paragraph }, i) => <li key={i}>
        {paragraph}：{v2.paragraphs.find(item => item.id === paragraph)?.text || '保留原文'}
      </li>)}</ul>
    </details>}
  </div>;
}

function MaterialList({ materials, selected, toggle, busy }: { materials: Material[]; selected: string[]; toggle: (id: string) => void; busy: boolean }) {
  return <div className="divide-y divide-line">
    {materials.map(material => <div key={material.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 py-3 first:pt-0 last:pb-0">
      <input type="checkbox" className="mt-1" aria-label={'选用 ' + material.title} disabled={busy || !readable(material)} checked={selected.includes(material.id)} onChange={() => toggle(material.id)} />
      <div className="space-y-1">
        <SourceLink url={material.url} title={material.title || material.url} />
        <p className="text-xs leading-5 text-ink-3">
          {material.existing_page ? '已有页面正文' : material.first_party ? '一手来源' : '其他来源'}
          {' · '}原文日期：{material.publication_time && /^\d{4}-\d{2}-\d{2}$/.test(material.publication_time) ? material.publication_time : material.published_at ? <Time at={material.published_at} /> : '未知'}
          {' · '}版本：{material.revision ?? '未知'} · 命中 {material.hit_count} 项
        </p>
        {material.snippet && <blockquote className="break-words border-l-2 border-accent pl-2 text-sm">{material.snippet}</blockquote>}
        {!readable(material) && <Badge tone="warn">缺完整正文</Badge>}
      </div>
    </div>)}
  </div>;
}

export function CandidateMaterials({ prep, selected, toggle, busy }: { prep: Prep; selected: string[]; toggle?: (id: string) => void; busy: boolean }) {
  const weak = new Set(prep.v2?.weak_material_ids);
  const strong = prep.materials.filter(material => !weak.has(material.id));
  const weakMaterials = prep.materials.filter(material => weak.has(material.id));
  const list = (materials: Material[]) => toggle ? <MaterialList materials={materials} selected={selected} toggle={toggle} busy={busy} />
    : <ul className="space-y-1">{materials.map(material => <li key={material.id}><SourceLink url={material.url} title={material.title || material.url} /></li>)}</ul>;
  return <div className="space-y-3">
    {strong.length ? list(strong) : <p className={warning}>暂未取得可用原文。可继续自动查找，或选择系统给出的有依据范围。</p>}
    {!!weakMaterials.length && <details className={inset}>
      <summary className={disclosure}>弱相关 {weakMaterials.length} 条</summary>
      <p className={muted}>这些候选没有找到能直接回答子问题的句子。</p>
      {list(weakMaterials)}
    </details>}
  </div>;
}
