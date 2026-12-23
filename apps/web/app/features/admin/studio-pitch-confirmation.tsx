import { useState } from 'react';
import { copyText } from '../../lib/clipboard';
import { useAdminAction } from './action';
import { Badge, Button, Card, Field, Input, Select, Textarea } from './ui';
import {
  pitchPath, outputLabels, type FinalOutput, outputChoices, isFinalOutput, statusLabels, type Section,
  type Title, type EngineerQuestion, additionLabels, type Addition, type Prep, type PitchRow, type Answer,
  type Engineer, muted, warning
} from './studio-pitch-model';
import { Reprepare } from './studio-pitch-intake';
import { SourceLink } from './material-source';
import { readable, disclosure, changeEntries, changeHeading, Coverage, EditPlan, CandidateMaterials } from './studio-pitch-evidence';

type Choices = Omit<NonNullable<Prep['editorial_choices']>, 'revision'>;

function initialChoices(prep: Prep): Choices {
  if (prep.editorial_choices) {
    const { selected_title, article_ids, outline, additions, note } = prep.editorial_choices;
    return { selected_title, article_ids, outline, additions, note };
  }
  const v2 = prep.v2;
  const cited = new Set([...prep.outline.flatMap(s => s.evidence.map(e => e.article_id)), ...prep.titles.map(t => t.article_id),
    ...(v2?.facts.filter(fact => v2.edit_plan.some(edit => edit.facts?.includes(fact.id))).map(fact => fact.article_id) ?? [])]);
  const article_ids = prep.materials.filter(m => readable(m) && !v2?.weak_material_ids.includes(m.id) && (m.existing_page || cited.has(m.id)))
    .sort((a, b) => Number(!!b.existing_page) - Number(!!a.existing_page)).slice(0, 12).map(m => m.id);
  const outline = v2 ? changeEntries(v2).map(({ edit }, i) => ({
    id: 'change-' + i, heading: (prep.outline[i]?.heading || changeHeading(v2, edit)).slice(0, 200), include: true,
  })) : prep.outline.map(({ id, heading }) => ({ id, heading, include: true }));
  const selected_title = prep.titles.find(t => !t.article_id || article_ids.includes(t.article_id))?.title ?? '';
  return { selected_title, article_ids, outline, additions: [], note: '' };
}

export function Confirmation({ pitch, prep, onConfirmed }: { pitch: PitchRow & { collectionEnabled: boolean }; prep: Prep; onConfirmed: (taskId: string | null, queued: boolean) => void }) {
  const v2 = prep.v2;
  const tabs = [{ id: 2, label: '方向与大纲' }, { id: 0, label: '核对依据' }, { id: 3, label: '工程确认' }];
  const [panel, setPanel] = useState(2);
  const [editable, setEditable] = useState(() => initialChoices(prep));
  const { selected_title: title, article_ids: selected, outline, additions, note } = editable;
  const [acknowledged, setAcknowledged] = useState(() => ({
    revision: prep.editorial_choices?.revision ?? 0, choices: prep.editorial_choices ? editable : null,
  }));
  const choices = { ...editable, outline: outline.map((section, i) => ({
    ...section, heading: section.heading.trim() || prep.outline[i]?.heading.trim() || '',
  })) };
  const unsavedChoices = JSON.stringify(choices) !== JSON.stringify(acknowledged.choices);
  function edit(patch: Partial<Choices>) {
    setEditable(current => ({ ...current, ...patch }));
  }
  function editSection(index: number, patch: Partial<Choices['outline'][number]>) {
    edit({ outline: outline.map((section, i) => i === index ? { ...section, ...patch } : section) });
  }
  const [output, setOutput] = useState<FinalOutput>(prep.output_type === 'auto' ? (prep.existing_url ? 'update' : 'guide') : prep.output_type);
  const [submitting, setSubmitting] = useState(false);
  const [conservative, setConservative] = useState(true);
  const [name, setName] = useState('');
  const [reply, setReply] = useState('');
  const { run, busy: actionBusy } = useAdminAction();
  const busy = actionBusy || submitting;

  const candidates = prep.titles;
  const titleSupported = (candidate: Title) => !candidate.article_id || selected.includes(candidate.article_id);
  const validTitle = candidates.some(candidate => candidate.title === title && candidate.title.trim() && titleSupported(candidate));
  const selectedExistingPage = prep.materials.some(material => material.existing_page && selected.includes(material.id));
  const enoughEvidence = selected.length >= 2 || selectedExistingPage;
  const conservativeAnswers = prep.engineer_questions.flatMap(question => {
    const option = question.options.find(item => item.conservative);
    return option ? [{ question_id: question.id, choice: option.id, note: '' }] : [];
  });
  const engineerAnswers = !conservative && name.trim() && reply.trim() ? parseEngineerReply(prep.engineer_questions, reply) : null;
  const engineer: Engineer | null = conservative
    ? conservativeAnswers.length === prep.engineer_questions.length ? { mode: 'conservative', name: '', reply: '', answers: conservativeAnswers } : null
    : engineerAnswers ? { mode: 'engineer', name: name.trim(), reply: reply.trim(), answers: engineerAnswers } : null;
  const includedSections = outline.filter(section => section.include);
  const supportedSection = (section: Section) => section.evidence.some(evidence => selected.includes(evidence.article_id))
    || prep.engineer_questions.some(question => question.section_ids.includes(section.id));
  const blocker = !v2 && !enoughEvidence ? '请选至少 2 条素材，或选用已有页面正文。'
    : output === 'update' && !prep.existing_url ? '当前未绑定已有页，可选择新长文，或选系统找到的已有页重新备料。'
    : output === 'update' && !selectedExistingPage && (!v2 || prep.materials.some(material => material.existing_page) || !v2.paragraphs.length) ? '升级稿需要已有页面正文。'
    : selected.length > 12 ? '本次最多采用 12 份原文，请取消不需要的素材。'
    : !validTitle ? '请选择一个有已选素材支撑的方向。'
    : v2 && !includedSections.length ? '请至少纳入一处改写或新增。'
    : !v2 && (!includedSections.length || includedSections.some(section => !section.heading.trim())) ? '大纲至少保留一节，且保留的章节都要有标题。'
    : !v2 && prep.outline.some((section, i) => outline[i].include && !supportedSection(section)) ? '请为保留的章节选用对应素材，或取消保留无证据、无工程确认的章节。'
    : !engineer ? (conservative ? '确认卡缺少保守选项，请重做备料。' : '请填写工程师姓名和完整的实际回复，或改用保守写法。')
    : '';

  async function saveChoices() {
    if (!unsavedChoices) return acknowledged.revision;
    const result = await run<{ choice_revision: number }>('POST', pitchPath(pitch.id) + '/choices', {
      version: pitch.version, choice_revision: acknowledged.revision, ...choices,
    }, { revalidate: false, success: '方向、大纲和补充要求已保存。尚未生成正文。' });
    if (!result) return null;
    setAcknowledged({ revision: result.choice_revision, choices });
    return result.choice_revision;
  }

  async function confirm() {
    if (busy || blocker || !engineer) return;
    setSubmitting(true);
    try {
      const revision = await saveChoices();
      if (revision === null) return;
      const result = await run<{ id: string; status: 'confirmed'; task_id: string | null; reused?: boolean }>('POST', pitchPath(pitch.id) + '/confirm', {
        version: pitch.version, choice_revision: revision, article_ids: choices.article_ids, selected_title: choices.selected_title, output_type: output,
        outline: choices.outline, engineer,
      }, { revalidate: false });
      if (!result) return;
      const generated = result.reused ? null : await run<{ queued: boolean }>('POST', pitchPath(pitch.id) + '/generate', {});
      onConfirmed(result.task_id, generated?.queued === true);
    } finally { setSubmitting(false); }
  }

  return <div className="space-y-4">
    <Card title="这篇回答什么" right={<Badge tone="accent">待选方向</Badge>}>
      <p className="text-sm font-medium leading-6">{prep.question}</p>
      {prep.scope && <div className="mt-3 rounded-control bg-bg-sunk p-3 text-sm leading-6">
        <p>你已选择的回答范围：{prep.scope.question}</p>
        {!!prep.scope.omitted_questions.length && <><p className="mt-2 font-medium">本次暂不回答</p><ul className="list-disc pl-4">{prep.scope.omitted_questions.map((question, i) => <li key={i}>{question}</li>)}</ul></>}
        <details className="mt-2"><summary className={disclosure}>查看原始问题</summary><p>{prep.scope.original_question}</p></details>
      </div>}
      <p className="mt-2 text-sm leading-6 text-ink-3">系统已准备方向与大纲。选中适合的写法，确认后才生成英文全文。</p>
    </Card>
    <Card title="选择方向与大纲" right={<Badge tone="accent">{statusLabels.ready}</Badge>}>
      <nav aria-label="资料与大纲" className="mb-4 grid grid-cols-3 gap-1 rounded-control bg-bg-sunk p-1">
        {tabs.map(({ id, label }) => <Button key={id} size="sm" tone={panel === id ? 'primary' : 'ghost'} aria-pressed={panel === id}
          className="min-w-0 px-1 sm:px-2" onClick={() => setPanel(id)}>{label}</Button>)}
      </nav>
      <div className="flex flex-col gap-4">

      {panel === 0 && <div className="space-y-3">
        {v2 && <Coverage pitch={pitch} v2={v2} run={run} busy={busy} editable={pitch.collectionEnabled} />}
        <p className={muted}>{v2 ? '下方是候选素材。编辑计划会列出每处改动所用的依据。' : '检查命中句和出处，只保留成稿会用到的素材。'}</p>
        <CandidateMaterials prep={prep} selected={selected} busy={busy}
          toggle={id => edit({ article_ids: selected.includes(id) ? selected.filter(item => item !== id) : [...selected, id] })} />
      </div>}

      {panel === 2 && <div className="order-2">{v2 ? <EditPlan v2={v2} inclusion={{ included: outline.map(section => section.include), headings: outline.map(section => section.heading), busy,
        setHeading: (index, heading) => editSection(index, { heading }),
        toggle: index => editSection(index, { include: !outline[index].include }) }} /> : <div className="space-y-3">
        <h3 className="text-sm font-semibold">将生成的大纲</h3>
        <p className={muted}>系统已准备章节。可选择保留范围，章节名可选编辑。</p>
        {prep.outline.map((section, i) => {
          const current = outline[i];
          return <div key={section.id} className="space-y-2 rounded-control bg-bg-sunk p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={current.include} disabled={busy} onChange={e => editSection(i, { include: e.target.checked })} />
              保留第 {i + 1} 节
            </label>
            <Input aria-label={'第 ' + (i + 1) + ' 节标题'} maxLength={200} disabled={busy || !current.include} value={current.heading}
              onChange={e => editSection(i, { heading: e.target.value })} />
            {section.evidence.map(({ article_id, quote }, j) => {
              const material = prep.materials.find(item => item.id === article_id);
              return <blockquote key={j} className="break-words border-l-2 border-line-strong pl-2 text-sm">
                <div>{material ? <SourceLink url={material.url} title={material.title} /> : '素材未返回'}</div>
                {!selected.includes(article_id) && <Badge tone="warn">未选用此素材</Badge>}
                <p>{quote}</p>
              </blockquote>;
            })}
            {(section.gap || !section.evidence.some(evidence => selected.includes(evidence.article_id))) &&
              <p className={warning}>缺证据：{section.gap || '这节没有已选的证据。'}</p>}
            {section.action && <p className={muted}>建议：{section.action}</p>}
          </div>;
        })}
      </div>}</div>}

      {panel === 2 && <div className="order-1 space-y-4">
        {v2 ? <p className={muted}>产出类型：{outputLabels[output]}</p> : <Field label="确认产出类型">
          <Select aria-label="确认产出类型" value={output} disabled={busy} onChange={e => {
            if (isFinalOutput(e.target.value)) { setOutput(e.target.value); edit({ selected_title: '' }); }
          }}>{outputChoices.map(choice => <option key={choice} value={choice} disabled={choice === 'update' && !prep.existing_url}>{outputLabels[choice]}</option>)}</Select>
        </Field>}
        <fieldset disabled={busy} className="min-w-0 space-y-2">
          <legend className="mb-2 text-sm font-medium">推荐方向（选一个）</legend>
          {candidates.length ? candidates.map((candidate, i) => <label key={i} className="flex items-start gap-2 rounded-control bg-bg-sunk p-3 text-sm">
            <input type="radio" name="pitch-title" className="mt-1" disabled={!titleSupported(candidate)} checked={title === candidate.title} onChange={() => edit({ selected_title: candidate.title })} />
            <span className="min-w-0 break-words">{i === 0 && <strong className="mb-1 block text-xs text-accent">系统推荐</strong>}{candidate.anchor || candidate.title}
              <small className="mt-1 block text-ink-3">英文标题：{candidate.title}</small>
              {!titleSupported(candidate) && <small className="mt-1 block text-ink-3">先选用对应素材</small>}
            </span>
          </label>) : <p className={warning}>暂未取得有依据的方向，可返回继续自动查找。</p>}
        </fieldset>
        {prep.output_type !== 'auto' && (output === 'short') !== (prep.output_type === 'short') &&
          <p className={muted}>当前标题仍按上一次的产出类型准备。需要新的标题候选时，请按新类型重新备料。</p>}
        {output !== 'short' && prep.hooks.length > 0 && <details>
          <summary className="cursor-pointer text-sm text-accent">查看社媒钩子参考</summary>
          <ul className="mt-2 space-y-2">{prep.hooks.map((hook, i) => <li key={i} className="break-words text-sm">
            {hook.title}<p className="text-xs text-ink-3">事实锚点：{hook.anchor || '未提供'}</p>
          </li>)}</ul>
        </details>}
      </div>}

      {panel === 3 && <EngineerReview prep={prep} conservative={conservative} setConservative={setConservative}
        name={name} setName={setName} reply={reply} setReply={setReply} busy={busy} />}
      </div>
      <details className="mt-5 border-t border-line pt-2">
        <summary className="min-h-12 cursor-pointer rounded-control py-3 text-sm font-medium text-accent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent">补充写作要求（选填）</summary>
      <fieldset disabled={busy} className="min-w-0 space-y-3 pb-2">
        <legend className="sr-only">补充写作要求</legend>
        <div className="flex flex-wrap gap-3">{(Object.keys(additionLabels) as Addition[]).map(key => <label key={key} className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={additions.includes(key)} onChange={e => edit({ additions: e.target.checked ? [...additions, key] : additions.filter(item => item !== key) })} />{additionLabels[key]}
        </label>)}</div>
        <Field label="写作要求（选填）" hint="用于调整表达；事实依据请放在材料中。">
          <Textarea aria-label="写作要求（选填）" maxLength={2000} rows={2} value={note} onChange={e => edit({ note: e.target.value })} />
        </Field>
      </fieldset>
      </details>
    </Card>

    <Card title="确认将要生成的内容">
      <p className={muted}>已选 {selected.length} 条素材{selectedExistingPage ? '，含已有页面正文' : ''} · {v2 ? '纳入改写或新增 ' + includedSections.length + ' 处' : '保留 ' + includedSections.length + ' 节'} · {outputLabels[output]} · {conservative ? '保守写法' : '工程师回复'}</p>
      <ol className="my-3 list-decimal space-y-1 pl-5 text-sm">{includedSections.map(section => <li key={section.id}>{section.heading}</li>)}</ol>
      {additions.length > 0 && <p className={muted}>呈现要求：{additions.map(key => additionLabels[key]).join('；')}。只使用上述章节的已核依据。</p>}
      <p className="mt-1 break-words text-sm">{blocker || '确认此大纲后，系统才会调用写作模型。不会自动发布。'}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button tone="primary" disabled={busy || !!blocker} onClick={() => void confirm()}>确认大纲并生成全文</Button>
        <Button disabled={busy || !!blocker || !unsavedChoices} onClick={() => void saveChoices()}>保存选择，稍后生成</Button>
      </div>
      <p className={muted}>{unsavedChoices ? '本次选择尚未保存。确认时会一起保存。' : '选择已保存，刷新后可继续。'}</p>
    </Card>
    <Reprepare pitch={pitch} prep={prep} run={run} busy={busy} />
  </div>;
}

function parseEngineerReply(questions: EngineerQuestion[], reply: string): Answer[] | null {
  const input = reply.trim();
  const tokens = [...input.matchAll(/(?:^|[\s,;，；])(\d+)\s*([A-D])(?=$|[\s,;，；])/gi)];
  if (tokens.length !== questions.length || tokens[0]?.index !== 0) return null;
  const seen = new Set<number>();
  const answers: Answer[] = [];
  for (const [i, token] of tokens.entries()) {
    const n = Number(token[1]) - 1;
    const question = questions[n];
    const option = question?.options.find(item => item.id === token[2].toUpperCase());
    const tail = input.slice(token.index + token[0].length, tokens[i + 1]?.index).replace(/[\s,;，；]+$/u, '').trim();
    if (!question || !option || seen.has(n)) return null;
    const note = tail.replace(/^[:：]\s*/u, '');
    if ((!option.conservative && !note) || note.length > 1000) return null;
    seen.add(n);
    answers.push({ question_id: question.id, choice: option.id, note });
  }
  return answers;
}

function EngineerReview({ prep, conservative, setConservative, name, setName, reply, setReply, busy }: {
  prep: Prep; conservative: boolean; setConservative: (value: boolean) => void; name: string; setName: (value: string) => void;
  reply: string; setReply: (value: string) => void; busy: boolean;
}) {
  const [copyStatus, setCopyStatus] = useState('');
  const questions = prep.engineer_questions;
  if (!questions.length) return <p className={muted}>这次没有工程确认题。成稿不会标为工程已审。</p>;
  const cardText = ['工程确认卡', prep.question, ...questions.flatMap((q, i) => [
    (i + 1) + '. ' + q.question,
    ...q.options.map(o => o.id + '：' + o.label + (o.instruction ? ' — ' + o.instruction : '')),
  ]), '请回复题号和选项。选择非保守项时，请在选项后空一格写明依据，例如：1A；2B 依据是……'].join('\n');

  async function copyCard() {
    try {
      await copyText(cardText);
      setCopyStatus('已复制，可以发给工程师。');
    } catch { setCopyStatus('未能复制，请展开下方卡片并手动复制。'); }
  }

  return <div className="space-y-4">
    <p className={muted}>请把确认卡发给工程师。保守写法会略去待确认的数字，不标为工程已审。</p>
    <ol className="space-y-3">
      {questions.map((question, i) => <li key={question.id} className="break-words rounded-control bg-bg-sunk p-3 text-sm">
        <h3 className="font-medium">{i + 1}. {question.question}</h3>
        <ul className="mt-2 space-y-1">
          {question.options.map(option => <li key={option.id}>{option.id}. {option.label}{option.conservative && '（保守写法）'}{option.instruction && <span className="text-ink-3"> · {option.instruction}</span>}</li>)}
        </ul>
        {!!question.section_ids.length && <p className="mt-2 text-xs text-ink-3">涉及：{question.section_ids.map(id => prep.outline.find(section => section.id === id)?.heading ?? id).join('、')}</p>}
        {!!question.withheld_numbers.length && <p className="mt-1 text-xs text-ink-3">保守写法省略：{question.withheld_numbers.join('、')}</p>}
      </li>)}
    </ol>
    <div className="flex flex-wrap items-center gap-2"><Button disabled={busy} onClick={() => void copyCard()}>复制工程确认卡</Button><p role="status" className={muted}>{copyStatus}</p></div>
    <details>
      <summary className="cursor-pointer text-sm text-accent">查看可复制的文字</summary>
      <pre className="mt-2 whitespace-pre-wrap break-words rounded-control bg-bg-sunk p-3 text-xs">{cardText}</pre>
    </details>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <legend className="mb-2 text-sm font-medium">怎么处理工程确认？</legend>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <label className="flex items-center gap-2"><input type="radio" name="engineering-mode" checked={conservative} onChange={() => setConservative(true)} />用保守写法</label>
        <label className="flex items-center gap-2"><input type="radio" name="engineering-mode" checked={!conservative} onChange={() => setConservative(false)} />录入工程师回复</label>
      </div>
      {!conservative && <>
        <Field label="工程师姓名" hint="姓名仅供内部追溯，不对外公开。"><Input aria-label="工程师姓名" maxLength={100} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label="工程师原回复" hint="粘贴实际收到的回复。非保守选项须附依据，例如：1A；2B 依据是……">
          <Textarea aria-label="工程师原回复" maxLength={2000} rows={2} value={reply} onChange={e => setReply(e.target.value)} />
        </Field>
      </>}
    </fieldset>
  </div>;
}
