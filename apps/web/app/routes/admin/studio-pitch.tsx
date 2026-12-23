import { useEffect, useState } from 'react';
import { SITE } from '@aihot/site';
import { Link, useRevalidator } from 'react-router';
import type { Route } from './+types/studio-pitch';
import { adminGet } from '../../lib/admin.server';
import { useAdminAction } from '../../features/admin/action';
import { AdminPage, Badge, Button, ButtonLink, Card, Field, Input, Select, Textarea, Time } from '../../features/admin/ui';
import { ArticleWorkflow } from '../../features/admin/workflow';
import { CommercialKnowledgePanel } from '../../features/admin/geo-persona-ssr-card';
import {
  base, desk, pitchPath, pitchLink, taskLink, outputLabels, statusLabels, type OperatorFact, opLabels,
  fragmentLabels, type Fragment, type V2, type Prep, type PitchRow, type Pitch, type PitchResponse,
  type SavedQuestion, type Run, muted, warning, readPrep
} from '../../features/admin/studio-pitch-model';
import { History, NewPitch, Reprepare } from '../../features/admin/studio-pitch-intake';
import { SourceLink } from '../../features/admin/material-source';
import { publicPitchUrl } from '@aihot/contracts/studio-pitch';
import {
  disclosure, inset, changeEntries, changeHeading, Coverage, EditPlan, CandidateMaterials
} from '../../features/admin/studio-pitch-evidence';
import { Confirmation } from '../../features/admin/studio-pitch-confirmation';

type GenerationStatus = { ready: boolean; reason: string };

export async function loader({ request }: Route.LoaderArgs) {
  const query = new URL(request.url).searchParams;
  const id = query.get('id'), questionId = query.get('question_id');
  const [history, pitch, questions] = await Promise.all([
    adminGet<{ rows: PitchRow[]; generation: GenerationStatus; collection_enabled: boolean }>(request, base + '/pitches'),
    id ? adminGet<PitchResponse>(request, pitchPath(id)) : null,
    !id && questionId ? adminGet<{ rows: SavedQuestion[] }>(request, base + '/questions') : null,
  ]);
  const collectionEnabled = history.collection_enabled === true;
  return {
    history: history.rows.map(({ id, title, site, status, version, task_id }) => ({ id, title, site, status, version, task_id })),
    pitch: pitch ? { ...pitch, prep: readPrep(pitch.prep), collectionEnabled } : null,
    questionId, question: questions?.rows.find(row => row.id === questionId) ?? null,
    generation: history.generation, collectionEnabled,
  };
}

export const meta = () => [{ title: `买家问题 · ${SITE.name}` }];

function ReviewText({ children }: { children: string }) {
  return <p className="whitespace-pre-wrap text-sm leading-6 [overflow-wrap:anywhere]">{children}</p>;
}

function FactInputs({ pitch, prep, onPending }: { pitch: PitchRow; prep: Prep; onPending: (pending: boolean) => void }) {
  const { run, busy } = useAdminAction();
  const [facts, setFacts] = useState<OperatorFact[]>(prep.operator_facts ?? []);
  const editable = (fact: OperatorFact) => ({ ...(fact.id ? { id: fact.id } : {}), ...(fact.subquestion_id ? { subquestion_id: fact.subquestion_id } : {}),
    statement: fact.statement, attribution: fact.attribution, url: fact.url ?? '', quote: fact.quote ?? '', ...(fact.article_id ? { article_id: fact.article_id } : {}) });
  const saved = prep.operator_facts ?? [];
  const changed = JSON.stringify(facts.map(editable)) !== JSON.stringify(saved.map(editable));
  useEffect(() => onPending(changed || busy), [changed, busy, onPending]);
  const valid = facts.every(fact => fact.statement.trim() && fact.attribution.trim() && (!fact.url?.trim() || publicPitchUrl(fact.url.trim())));
  const update = (index: number, values: Partial<OperatorFact>) => setFacts(items => items.map((fact, i) => i === index ? { ...fact, ...values } : fact));
  return <Card title="补充与更正事实" right={<Badge tone="muted">已保存 {saved.length} 条</Badge>}>
    <details>
      <summary className={disclosure}>我有原始资料或需要更正的事实</summary>
      <p className="my-3 text-sm leading-6 text-ink-3">填入具体事实和出处，保存后可随时回来继续。已取得的原文可直接核对；个人补充会保留为待核资料。保存只更新资料，重新备料由你单独启动。</p>
      <form className="space-y-4" onSubmit={event => {
        event.preventDefault();
        if (!busy && changed && valid) void run('POST', pitchPath(pitch.id) + '/facts', { version: pitch.version, facts: facts.map(editable) },
          { success: '事实已保存。旧大纲已标为待更新；尚未调用模型。' });
      }}>
        {facts.map((fact, index) => <fieldset key={fact.id ?? index} disabled={busy} className={inset}>
          <legend className="text-sm font-semibold">事实 {index + 1}</legend>
          <p className="text-xs text-ink-3">{JSON.stringify(editable(fact)) !== JSON.stringify(saved[index] && editable(saved[index])) ? '有未保存的修改'
            : fact.verification === 'source_verified' ? '已与所选原文逐字核对' : '用户补充 · 待核对'}</p>
          <Field label="事实内容" hint="保留日期、单位和适用条件。若要逐字核对，请填写原文中的说法。">
            <Textarea aria-label={'事实内容 ' + (index + 1)} rows={2} maxLength={2000} value={fact.statement} onChange={event => update(index, { statement: event.target.value })} />
          </Field>
          <Field label="事实出处"><Input aria-label={'事实出处 ' + (index + 1)} maxLength={300} placeholder="例如：厂家规格书、工程师原回复" value={fact.attribution} onChange={event => update(index, { attribution: event.target.value })} /></Field>
          <details>
            <summary className={disclosure}>绑定已有原文或补链接（选填）</summary>
            <div className="mt-3 space-y-3">
              <Field label="已有原文"><Select aria-label={'已有原文 ' + (index + 1)} value={fact.article_id ?? ''} onChange={event => update(index, { article_id: event.target.value || undefined })}>
                <option value="">尚未绑定原文</option>{prep.materials.map(material => <option key={material.id} value={material.id}>{material.title}</option>)}
              </Select></Field>
              <Field label="引用原句"><Textarea aria-label={'引用原句 ' + (index + 1)} rows={2} maxLength={300} value={fact.quote ?? ''} onChange={event => update(index, { quote: event.target.value })} /></Field>
              <Field label="来源链接"><Input aria-label={'来源链接 ' + (index + 1)} type="url" maxLength={2000} value={fact.url ?? ''} onChange={event => update(index, { url: event.target.value })} placeholder="https://" /></Field>
            </div>
          </details>
          <Button type="button" size="sm" onClick={() => setFacts(items => items.filter((_, i) => i !== index))}>移除事实 {index + 1}</Button>
        </fieldset>)}
        <div className="flex flex-wrap gap-2">
          <Button type="button" disabled={busy || facts.length >= 20} onClick={() => setFacts(items => [...items, { statement: '', attribution: '' }])}>添加事实</Button>
          <Button type="submit" tone="primary" disabled={busy || !changed || !valid}>保存事实，不调用模型</Button>
          {changed && <Button type="button" disabled={busy} onClick={() => setFacts(saved)}>放弃本次修改</Button>}
        </div>
        {changed && <p className={muted}>修改尚未保存。保存后，当前大纲和选择需要按更新后的事实重新核对。</p>}
      </form>
    </details>
  </Card>;
}

function ResearchChoices({ pitch, prep, run, busy, modelPaused }: { pitch: Pitch; prep: Prep; run: Run; busy: boolean; modelPaused: boolean }) {
  const research = prep.research;
  return <div className="space-y-4">
    <p className="text-sm leading-6">{modelPaused
      ? '当前模型已暂停，已保留问题与已取得资料；开启模型连接后再继续查找或更换范围。'
      : !pitch.collectionEnabled ? '采集已暂停，当前只能使用已有材料。选择范围可能调用模型并产生费用。' : '可以查找原文或缩小回答范围。两项操作都会重新拟定大纲，可能调用模型并产生费用。'}</p>
    {research?.state === 'disabled' ? <p className={muted}>本轮采集未启用，未发起公开检索。</p> : research && <p className={muted}>本轮已取得 {research.imported} 份原文。{research.state === 'unavailable' ? '本轮公开检索未取得可用结果。' : research.state === 'partial' ? '部分资料未能读取，已保留成功结果。' : '原文已进入核对；取得资料不代表每个结论已获支持。'}</p>}
    <Button tone="primary" disabled={busy || modelPaused || !pitch.collectionEnabled} onClick={() => void run('POST', pitchPath(pitch.id) + '/evidence', { version: pitch.version }, { success: '已安排继续自动查找，完成后会更新可选范围。' })}>继续自动查找资料</Button>
    {(prep.scope_options ?? []).map(option => <section key={option.id} className={inset}>
      <h3 className="text-sm font-semibold">可继续的范围：{option.question}</h3>
      <p className={muted}>选择后会按以下范围重做大纲，仍需你确认后才成稿。</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><h4 className="text-sm font-medium">这篇会回答</h4><ul className="mt-1 list-disc space-y-1 pl-4 text-sm">{option.includes.map((text, i) => <li key={i}>{text}</li>)}</ul></div>
        <div><h4 className="text-sm font-medium">本次暂不回答</h4><ul className="mt-1 list-disc space-y-1 pl-4 text-sm text-ink-3">{option.omits.map((text, i) => <li key={i}>{text}</li>)}</ul></div>
      </div>
      <Button disabled={busy || modelPaused} onClick={() => void run('POST', pitchPath(pitch.id) + '/scope', { version: pitch.version, scope_id: option.id }, { success: '已选定范围，正在准备对应大纲。原问题与暂未回答项会保留。' })}>选择此范围，准备大纲</Button>
    </section>)}
    <p className={muted}>题目和已取得资料已保存。也可先返回工作台，稍后继续，无需补填任何内容。</p>
    <ButtonLink to="/admin/workbench">先保留，返回工作台</ButtonLink>
    {!!research?.failures.length && <details>
      <summary className={disclosure}>查看未完成的检索（{research.failures.length}）</summary>
      <ul className="mt-2 space-y-2 text-xs leading-6 text-ink-3">{research.failures.map((failure, i) => <li key={i} className="break-words">{failure.url && failure.url+' · '}{failure.reason}</li>)}</ul>
    </details>}
  </div>;
}

function FragmentReview({ pitch, v2, run, busy, modelPaused = false, awaitingRetry, onRetryQueued }: {
  pitch: PitchRow; v2: V2; run: Run; busy: boolean; modelPaused?: boolean; awaitingRetry?: number; onRetryQueued: (fragment: Fragment) => void;
}) {
  const [retryIndex, setRetryIndex] = useState<number | null>(null);
  const changes = changeEntries(v2);
  const done = v2.fragments.filter(fragment => fragment.status === 'done').length;
  const review = v2.assembled;
  async function retry(fragment: Fragment) {
    const index = fragment.op_index;
    if (busy || modelPaused || retryIndex !== index || awaitingRetry !== undefined) return;
    const result = await run('POST', pitchPath(pitch.id) + '/fragments/' + index + '/retry', {
      version: pitch.version, confirm_unknown: true,
    });
    if (result) {
      setRetryIndex(null);
      onRetryQueued(fragment);
    }
  }

  if (!changes.length && !review) return null;
  return <Card title="片段进度与审稿" right={<Badge tone={review ? 'ok' : 'muted'}>{done} / {changes.length} 已完成</Badge>}>
    <div className="space-y-3">
      {changes.map(({ edit, index }, i) => {
        const fragment = v2.fragments.find(item => item.op_index === index);
        const status = fragment?.status ?? 'pending';
        const needsRetry = !!fragment && (status === 'unknown' || status === 'failed');
        const retryable = !modelPaused && needsRetry && awaitingRetry !== index;
        return <article key={index} className={inset}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 text-sm font-medium">{i + 1}. {opLabels[edit.op]} · {changeHeading(v2, edit)}</h3>
            <Badge tone={status === 'done' ? 'ok' : needsRetry ? 'warn' : status === 'running' ? 'accent' : 'muted'}>{awaitingRetry === index ? '重试已提交' : fragmentLabels[status]}</Badge>
          </div>
          {fragment?.error && <p className={muted}>{fragment.error}</p>}
          {fragment?.receipt_id != null && <p className={muted}>调用回执：{fragment.receipt_id}</p>}
          {status === 'done' && fragment?.zh_review && <details>
            <summary className={disclosure}>查看中文片段审稿</summary>
            <ReviewText>{fragment.zh_review}</ReviewText>
          </details>}
          {status === 'done' && fragment?.html_en && !review && <details>
            <summary className={disclosure}>查看英文片段 HTML 原文</summary>
            <ReviewText>{fragment.html_en}</ReviewText>
          </details>}
          {needsRetry && modelPaused && <p className={muted}>当前模型已暂停，暂不可重试此片段。</p>}
          {retryable && <>
            {status === 'unknown' && <p className={warning}>上一次调用结果未知，可能已经计费。重试会再次调用模型，可能产生新费用。</p>}
            {retryIndex === index ? <div className="space-y-2">
              <p className={muted}>确认重新生成这一段？已经完成的其他片段会保留。</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" tone="primary" disabled={busy || awaitingRetry !== undefined} onClick={() => void retry(fragment)}>确认重试此片段</Button>
                <Button size="sm" disabled={busy} onClick={() => setRetryIndex(null)}>取消</Button>
              </div>
            </div> : <Button size="sm" disabled={busy || awaitingRetry !== undefined} onClick={() => setRetryIndex(index)}>只重试此片段</Button>}
          </>}
        </article>;
      })}
      {review && <div className="space-y-3 border-t border-line pt-3">
        <h3 className="text-sm font-semibold">新旧对比</h3>
        <p className={muted}>这里只列出改动。展开后可查看新旧 HTML 原文。</p>
        {review.diff.map(({ op, paragraph, before, after }, index) => <details key={index} className={inset}>
          <summary className={disclosure}>{opLabels[op]}{paragraph ? ' · ' + paragraph : ' · 新章节'}</summary>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="min-w-0"><h4 className="text-sm font-semibold">修改前</h4><ReviewText>{before || '无原文'}</ReviewText></div>
            <div className="min-w-0"><h4 className="text-sm font-semibold">修改后</h4><ReviewText>{after || '无内容'}</ReviewText></div>
          </div>
        </details>)}
        {review.draft_id && <ButtonLink tone="primary" to={'/admin/studio/drafts/' + encodeURIComponent(review.draft_id)}>打开稿件审阅 →</ButtonLink>}
      </div>}
    </div>
  </Card>;
}

function PitchWork({ pitch, modelPaused }: { pitch: Pitch; modelPaused: boolean }) {
  const { run, busy } = useAdminAction();
  const { revalidate, state } = useRevalidator();
  const [confirmation, setConfirmation] = useState<{ taskId: string | null } | null>(null);
  const [generation, setGeneration] = useState<{ task_id: string; queued: boolean } | null>(null);
  const [retryReceipt, setRetryReceipt] = useState<{ fragment: Fragment; submittedAt: number } | null>(null);
  const prep = pitch.prep;
  const v2 = prep?.v2;
  const status = confirmation ? 'confirmed' : pitch.status;
  const taskId = generation?.task_id ?? pitch.task_id ?? confirmation?.taskId;
  const fragmentStarted = v2?.fragments.some(fragment => fragment.status !== 'pending');
  const retrySnapshot = retryReceipt?.fragment;
  const awaitingRetry = retryReceipt && retrySnapshot && Date.now() - retryReceipt.submittedAt < 20_000 && v2?.fragments.some(fragment =>
    fragment.op_index === retrySnapshot.op_index && fragment.status === retrySnapshot.status
    && fragment.receipt_id === retrySnapshot.receipt_id && fragment.error === retrySnapshot.error) ? retrySnapshot.op_index : undefined;
  const readyToGenerate = status === 'confirmed' && !generation && !v2?.assembled && !fragmentStarted && v2?.conclusion !== 'no_change'
    && (pitch.task_state === 'waiting' || !pitch.task_state && (!taskId || !!confirmation));
  const canGenerate = readyToGenerate && !modelPaused;
  const preparing = status === 'preparing' && !taskId;
  const fragmentActive = v2?.fragments.some(fragment => fragment.status === 'running'
    || fragment.status === 'pending' && fragmentStarted && !['received', 'blocked', 'failed'].includes(pitch.task_state ?? ''));
  const writing = !v2?.assembled && (pitch.task_state === 'writing' || pitch.task_state === 'queued' || !!fragmentActive || awaitingRetry !== undefined
    || !!generation?.queued && !fragmentStarted && !['received', 'blocked', 'unknown', 'failed'].includes(pitch.task_state ?? ''));

  useEffect(() => {
    if (!((preparing && !modelPaused) || writing) || state !== 'idle') return;
    const timer = window.setTimeout(() => void revalidate(), 3500);
    return () => window.clearTimeout(timer);
  }, [preparing, modelPaused, writing, state, revalidate]);

  async function generate() {
    if (!canGenerate) return;
    const result = await run<{ id: string; task_id: string; queued: boolean }>('POST', pitchPath(pitch.id) + '/generate', {});
    if (result) setGeneration(result);
  }

  async function upgrade() {
    if (busy || modelPaused || v2 || pitch.status !== 'confirmed') return;
    if (await run('POST', pitchPath(pitch.id) + '/upgrade', { version: pitch.version }, { success: '已开始新版备料。原任务仍保留。' })) {
      setConfirmation(null);
      setGeneration(null);
    }
  }

  if (taskId || status === 'confirmed') return <div className="space-y-4">
    <Card title="生成与继续任务" right={<Badge tone={pitch.task_state === 'unknown' || (readyToGenerate && modelPaused) ? 'warn' : 'ok'}>{writing ? '正在成稿'
      : v2?.assembled ? '已拼装' : pitch.task_state === 'unknown' ? '结果待核对' : readyToGenerate && modelPaused ? '模型已暂停' : taskId && !canGenerate ? '已有任务' : '已确认'}</Badge>}>
      <div className="space-y-3">
        <p role="status" className={muted}>{v2?.assembled ? v2.assembled.draft_id
          ? '改动已拼装。请核对中文片段和新旧对比，再打开稿件审阅。' : '改动已拼装。稿件尚未入库，可以先查看中文片段和新旧对比。'
          : v2 && (writing || fragmentStarted) ? '下方可查看每个片段的进度。已完成的片段会保留。'
          : pitch.task_state === 'unknown' ? '模型调用没有返回确定结果，可能已经计费。已保留任务和回执，请维护人核对后再决定是否重试。'
          : writing ? '英文稿正在后台处理，可以离开本页，稍后继续原任务查看结果。'
          : canGenerate ? '备料已确认。点击生成后，后台会排队写英文稿。'
          : readyToGenerate && modelPaused ? '备料已确认，当前模型生成已暂停，暂不可生成英文稿。开启模型连接后再继续原任务。'
          : '已有采编任务，请在工作台继续原任务并查看进度。'}</p>
        <div className="flex flex-wrap gap-2">
          {canGenerate && <Button tone="primary" disabled={busy} onClick={() => void generate()}>生成英文稿</Button>}
          {v2 && !canGenerate && !v2.assembled && <Button disabled={busy} onClick={() => void revalidate()}>刷新状态</Button>}
          {taskId && <ButtonLink tone={canGenerate ? 'secondary' : 'primary'} to={taskLink(taskId)}>继续原采编任务 →</ButtonLink>}
        </div>
        {!v2 && pitch.status === 'confirmed' && <div className="space-y-2 border-t border-line pt-3">
          <p className={muted}>{modelPaused
            ? '当前模型已暂停，暂不可改用片段采编（新备料）。原任务和回执会保留。'
            : '新版会调用模型重新备料，再按片段成稿。原任务和回执会保留；结果未知的调用不会重试。'}</p>
          <Button disabled={busy || modelPaused} onClick={() => void upgrade()}>改用片段采编（新备料）</Button>
        </div>}
      </div>
    </Card>
    {v2 && <FragmentReview pitch={pitch} v2={v2} run={run} busy={busy} modelPaused={modelPaused} awaitingRetry={awaitingRetry}
      onRetryQueued={fragment => setRetryReceipt({ fragment, submittedAt: Date.now() })} />}
  </div>;

  if (status === 'unprepared' && prep) return <Card title="买家问题已保存" right={<Badge tone="muted">未启动备料</Badge>}>
    <p role="status" className={muted}>问题、目标页和参考链接已保存。尚未查找资料或调用模型。</p>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      {!modelPaused && <Button tone="primary" disabled={busy} onClick={() => void run('PATCH', pitchPath(pitch.id), {
        version: pitch.version, links: prep.links, output_type: prep.output_type, existing_url: prep.existing_url,
      }, { success: '已启动备料。' })}>{pitch.collectionEnabled ? '查找资料并准备大纲（调用模型）' : '用已有资料准备大纲（调用模型）'}</Button>}
      <ButtonLink to="/admin/workbench">先保留，返回工作台</ButtonLink>
    </div>
  </Card>;

  if (preparing) return <Card title={modelPaused ? '买家问题已保存' : '正在准备资料与大纲'} right={<Badge tone={modelPaused ? 'muted' : 'accent'}>{modelPaused ? '模型已暂停' : '查找资料中'}</Badge>}>
    <p role="status" className={muted}>{modelPaused
      ? '已存在备料任务。当前模型已暂停，请刷新查看原任务的最新结果。'
      : '正在查找素材、对照已有页面并拟定大纲。可以离开，回来后从已保存的买家问题继续。'}</p>
    {!modelPaused && prep?.started_at && <p className="mt-2 text-xs text-ink-3">开始时间：<Time at={prep.started_at} /></p>}
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <Button disabled={state !== 'idle'} onClick={() => void revalidate()}>刷新状态</Button>
      {modelPaused && <ButtonLink to="/admin/workbench">先保留，返回工作台</ButtonLink>}
    </div>
  </Card>;

  if (v2?.conclusion === 'no_change') return <div className="space-y-4">
    <Card title="无需升级" right={<Badge tone="ok">可保留原文</Badge>}><EditPlan v2={v2} /></Card>
    <Card title="核对判断依据"><Coverage pitch={pitch} v2={v2} run={run} busy={busy} editable={false} /></Card>
    {prep && <Reprepare key={pitch.version} pitch={pitch} prep={prep} run={run} busy={busy} generationReady={!modelPaused} />}
  </div>;

  if (status === 'ready' && prep && modelPaused) return <Card title="备料已保存" right={<Badge tone="warn">模型已暂停</Badge>}>
    <div className="space-y-4">
      <p className={muted}>已保留备料方向与大纲，待模型连接开启后再确认成稿。</p>
      {prep.titles.length > 0 && <div className="space-y-1">
        <h3 className="text-sm font-semibold">已备候选方向（只读）</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {prep.titles.map((candidate, i) => <li key={i} className="break-words">{candidate.anchor || candidate.title} <span className="text-xs text-ink-3" lang="en">({candidate.title})</span></li>)}
        </ul>
      </div>}
      {v2 ? <EditPlan v2={v2} /> : prep.outline.length > 0 && <div className="space-y-1">
        <h3 className="text-sm font-semibold">已备大纲（只读）</h3>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          {prep.outline.map(section => <li key={section.id} className="break-words">{section.heading}</li>)}
        </ol>
      </div>}
      {(v2 || prep.materials.length > 0) && <details>
        <summary className={disclosure}>查看候选材料（{prep.materials.length}）</summary>
        <div className="mt-3 space-y-4">
          {v2 && <Coverage pitch={pitch} v2={v2} run={run} busy={busy} editable={false} />}
          {prep.materials.length > 0 && <CandidateMaterials prep={prep} selected={[]} busy={true} />}
        </div>
      </details>}
      <ButtonLink to="/admin/workbench">先保留，返回工作台</ButtonLink>
    </div>
  </Card>;

  if (status === 'ready' && prep) return <Confirmation key={pitch.version} pitch={pitch} prep={prep}
    onConfirmed={(taskId, queued) => { setConfirmation({ taskId }); if (taskId && queued) setGeneration({ task_id: taskId, queued }); }} />;

  return <div className="space-y-4">
    <Card title={prep?.model_outcome==='unknown'?'结果待核对':statusLabels[status]} right={<Badge tone="warn">{prep?.model_outcome==='unknown'?'未重试':statusLabels[status]}</Badge>}>
      <p role="status" className={warning}>{status === 'insufficient' ? '部分问题还缺可核对的依据。你可以继续自动查找，或明确选择有依据的回答范围。'
        : prep?.model_outcome==='unknown'?'模型没有返回确定结果，可能已经计费。已保存的拆题与检索仍可查看，等待核对后决定下一步。'
        : status === 'failed' ? '这次备料没有完成。已保留取得的资料，可选择继续自动查找。' : '还没有可确认的备料内容。'}</p>
      {prep?.error && <p className="mt-2 break-words text-sm text-ink-3">{prep.error}</p>}
      {prep && prep.model_outcome !== 'unknown' && <div className="mt-4"><ResearchChoices pitch={pitch} prep={prep} run={run} busy={busy} modelPaused={modelPaused} /></div>}
      {(status === 'insufficient'||prep?.model_outcome==='unknown') && prep && v2 ? <div className="mt-3 space-y-4">
        <Coverage pitch={pitch} v2={v2} run={run} busy={busy} editable={status==='insufficient' && !modelPaused && pitch.collectionEnabled} pendingPlan={prep.model_outcome==='unknown'&&!v2.edit_plan.length} />
        {!!prep.materials.length && <CandidateMaterials prep={prep} selected={[]} busy={busy} />}
      </div> : status === 'insufficient' && !!prep?.materials.length && <div className="mt-3 space-y-2">
        <p className={muted}>已找到 {prep.materials.length} 条候选：</p>
        {prep.materials.map(material => <div key={material.id}><SourceLink url={material.url} title={material.title || material.url} /></div>)}
      </div>}
      {!prep && <Button className="mt-3" disabled={state !== 'idle'} onClick={() => void revalidate()}>刷新状态</Button>}
    </Card>
    {prep && prep.model_outcome!=='unknown' && <Reprepare key={pitch.version} pitch={pitch} prep={prep} run={run} busy={busy} generationReady={!modelPaused} />}
  </div>;
}

export default function StudioPitch({ loaderData }: Route.ComponentProps) {
  const { history, pitch, question, questionId, generation, collectionEnabled } = loaderData;
  const modelPaused = generation?.ready !== true;
  return <AdminPage title="买家问题" subtitle={modelPaused ? '模型生成已暂停：可检查客户信息并保存问题，开启模型后再备料成稿。' : '写下问题，确认方向后生成英文稿。'}
    actions={<><ButtonLink to={desk} tone="ghost">新买家问题</ButtonLink><Link to="/admin/workbench" className="inline-flex min-h-12 items-center text-sm font-medium text-accent">返回工作台</Link></>}>
    <ArticleWorkflow current="direction" directionTo={pitch ? pitchLink(pitch.id) : desk} draftId={pitch?.prep?.v2?.assembled?.draft_id ?? undefined} />
    {modelPaused && <p role="status" className="mb-4 rounded-control border border-amber/30 bg-amber-soft px-4 py-2.5 text-sm leading-6 text-amber-ink">
      {generation?.reason || '当前无法确认模型状态。'} 可保存问题和事实补充。
      <Link to="/admin/channels" className="ml-2 font-medium text-accent-ink underline underline-offset-2">查看模型连接 →</Link>
    </p>}
    {pitch ? <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] lg:items-start">
      <aside className="contents lg:block lg:space-y-4">
        <div className="order-1 min-w-0"><BriefSummary pitch={pitch} /></div>
        <PitchContext pitch={pitch} />
        <div className="order-4 min-w-0"><History rows={history} activeId={pitch.id} /></div>
      </aside>
      <PitchWorkspace key={pitch.id} pitch={pitch} modelPaused={modelPaused} />
    </div> : <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.4fr)] lg:items-start">
      <div className="min-w-0 lg:col-start-2 lg:row-start-1"><NewPitch key={questionId ?? ''} question={question} missing={!!questionId && !question} generationReady={!modelPaused} collectionEnabled={collectionEnabled} /></div>
      <div className="min-w-0 lg:col-start-1 lg:row-start-1"><History rows={history} /></div>
    </div>}
    <CommercialKnowledgePanel/>
  </AdminPage>;
}

function PitchWorkspace({ pitch, modelPaused }: { pitch: Pitch; modelPaused: boolean }) {
  const [factsPending, setFactsPending] = useState(false);
  return <div className="order-2 min-w-0 space-y-4 lg:order-none">
    {pitch.prep && !pitch.task_id && pitch.status !== 'preparing' && pitch.status !== 'confirmed' && pitch.prep.model_outcome !== 'unknown' &&
      <FactInputs key={pitch.id + ':' + pitch.version} pitch={pitch} prep={pitch.prep} onPending={setFactsPending} />}
    {factsPending && <p role="status" className={warning}>事实修改尚未保存。先保存或放弃修改，再继续备料与成稿。</p>}
    <fieldset disabled={factsPending} className="min-w-0"><PitchWork pitch={pitch} modelPaused={modelPaused} /></fieldset>
  </div>;
}

function BriefSummary({ pitch }: { pitch: Pitch }) {
  const prep = pitch.prep;
  return <Card title="题目与搜索方向">
      {pitch.site && <p className={muted}>目标站 <bdi>{pitch.site}</bdi></p>}
      <p className="whitespace-pre-wrap break-words text-sm font-medium">{prep?.question || pitch.title}</p>
      {prep && <div className="mt-3 space-y-2 text-sm">
        <p className={muted}>产出类型：{outputLabels[prep.output_type]}</p>
        {prep.question_en && <p className="break-words" lang="en">{prep.question_en}</p>}
        {prep.keywords.length > 0 && <ul aria-label="关键词" className="flex flex-wrap gap-1.5">
          {prep.keywords.map((word, i) => <li key={i} className="max-w-full break-words rounded-control bg-bg-sunk px-2 py-1 text-xs">{word}</li>)}
        </ul>}
        {pitch.status !== 'preparing' && prep.blacklist?.configured === false &&
          <p className={warning}>公司事实黑名单未配置。请核对涉及公司的说法。</p>}
      </div>}
  </Card>;
}

function PitchContext({ pitch }: { pitch: Pitch }) {
  const prep = pitch.prep;
  if (!prep || (!prep.existing_url && !prep.related_pages.length && (pitch.status === 'preparing' || prep.blacklist?.configured === false))) return null;
  return <Card title="已有页面与公司事实" className="order-3 min-w-0">
      <div className="space-y-3">
        {prep.existing_url && <div><p className={muted}>{prep.materials.some(material => material.existing_page) ? '已有页面正文已找到' : '已提供页面 URL，尚无正文素材'}</p><SourceLink url={prep.existing_url} title={prep.existing_url} /></div>}
        {!!prep.related_pages.length && <div>
          <p className={muted}>相近页面 · 可考虑升级或加内链</p>
          <ul className="space-y-1">{prep.related_pages.map(page => <li key={page.url}><SourceLink url={page.url} title={page.title || page.url} /></li>)}</ul>
        </div>}
        {pitch.status !== 'preparing' && (prep.blacklist
          ? prep.blacklist.configured && <p className={muted}>黑名单：禁止项 {prep.blacklist.blocked} 处 · 待确认 {prep.blacklist.pending} 处</p>
          : <p className={muted}>本次没有返回公司事实黑名单检查结果。</p>)}
      </div>
  </Card>;
}
