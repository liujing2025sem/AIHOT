import { packSiteByGeoKey } from '@aihot/site/pack';
import { publicPitchUrl } from '@aihot/contracts/studio-pitch';
import { geo } from '@aihot/industry/taxonomy';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { beijingStamp } from '@aihot/contracts/time';
import { belongsToSite, type GeoPane, type ObservationGroup, type Overview, type Run } from '@aihot/contracts/geo-v4';
import { geoPageKey } from '@aihot/contracts/geo-url';
import type { PMItem, GeoCopilotQuery, GeoCopilotResult } from '@aihot/contracts/geo-v5';
import { useAdminAction } from './action';
import { geoApi, readGeo, reportSite, sources, stages, urlFor, type GeoSelection } from '../../lib/geo';
import { reportModels } from '@aihot/contracts/geo-v5';

const statusNames = { unplanned: '尚未配置', ready: '等待首期', paused: '已暂停', active: '复测中', completed: '已结束' };
const labels = { ...stages, ...sources, ...reportModels };
const tasks = { why: '解释五维', citations: '查引文', risks: '查冲突', next: '建议下一步' };

export function RunPicker({ data, selected, selection }: { data: Overview; selected?: string; selection: GeoSelection }) {
  const [params, set] = useSearchParams();
  const command = useAdminAction();
  const [message, setMessage] = useState('');
  const { site, schedule } = data;
  const [ending, setEnding] = useState(false);
  async function change(status: 'active' | 'paused' | 'completed') {
    const result = await command.run('PUT', geoApi(data.site) + '/monitoring',
      { requestId: crypto.randomUUID(), expectedRevision: schedule.revision, status });
    setEnding(false);
    setMessage(result ? '已更新复测状态' : command.getLastOutcome()?.message ?? '复测状态尚未更新');
  }
  return <section className="geo-section geo-cycle">
    <header className="geo-heading"><h2>{schedule.version ? '监测计划 · 第 ' + schedule.version + ' 版' : '从一个买家问题开始'}</h2>
      <span>{statusNames[schedule.status]}</span></header>
    {selected && <label className="geo-period">查看监测期
      <select value={selection.runId ?? ''} onChange={e => {
        const p = new URLSearchParams(params);
        for (const key of ['audit', 'rule', 'conceptId', 'engineId']) p.delete(key);
        if (e.target.value) p.set('runId', e.target.value); else p.delete('runId');
        set(p);
      }}>
        <option value="">最新一期 · 按当前证据</option>
        {data.runs.map(r => <option key={r.id} value={r.id}>{beijingStamp(r.start)} 至 {beijingStamp(r.end)}{r.id === data.baseline ? ' · 基线' : ''}</option>)}
      </select></label>}
    {schedule.status === 'unplanned' ? <p>先选品牌、问题和模型。已有工作间汇总也可以直接打开查看。</p> :
      <p>{schedule.dueAt ? '下次核对 ' + schedule.dueAt.slice(0,4) + ' 年 ' + beijingStamp(schedule.dueAt)
        : schedule.status === 'paused' ? '恢复复测后可继续导入。' : '历史记录保留，按计划手工复测。'}</p>}
    <div className="geo-actions">
      {schedule.status !== 'paused' && <Link className="geo-primary" to={urlFor(selection, 'visibility', schedule.status === 'unplanned' || schedule.status === 'completed' ? 'config' : 'import')}>
        {schedule.status === 'unplanned' ? '建立问题计划' : schedule.status === 'completed' ? '新建计划版本' : '导入监测'}</Link>}
      {schedule.status === 'unplanned' && site === reportSite && <Link to={urlFor(selection,'visibility','import')}>打开历史汇总</Link>}
      {selected && <Link to={urlFor(selection, 'visibility', 'compare')}>任选两期比较</Link>}
      {['active','ready','paused'].includes(schedule.status) && <>
        <button disabled={command.busy} onClick={() => change(schedule.status === 'paused' ? 'active' : 'paused')}>
          {schedule.status === 'paused' ? '恢复复测' : '暂停复测'}</button>
        <button disabled={command.busy} onClick={() => setEnding(true)}>结束计划</button>
      </>}
    </div>
    {ending && <div className="geo-actions"><p>结束后保留历史记录，再次监测需要新版本。</p>
      <button onClick={() => setEnding(false)}>返回</button><button disabled={command.busy} onClick={() => change('completed')}>确认结束</button></div>}
    {message && <p role="status">{message}</p>}
  </section>;
}

function Ratio({ n, d }: { n: number; d: number }) {
  if (!d) return <span className="geo-note">未测</span>;
  return <div className="geo-ratio">
    <span><strong>{(100 * n / d).toFixed(1)}%</strong> {n}/{d}</span>
    <meter min={0} max={d} value={n} aria-label={n + ' / ' + d}/>
  </div>;
}

function GroupRow({ row }: { row: ObservationGroup }) {
  const name = Object.hasOwn(labels, row.label) ? labels[row.label as keyof typeof labels] : row.label;
  return <div className="geo-observation">
    <strong>{name}</strong>
    <div><small>自然提及</small><Ratio n={row.mentions} d={row.nc}/></div>
    <div><small>点名推荐</small><Ratio n={row.recommended} d={row.evaluated}/></div>
    <div><small>{row.group === '引用来源' ? '引用回答' : '实答 / 计划'}</small>{row.group === '引用来源' ? row.observed : row.observed + '/' + row.planned}
      {row.bc > row.evaluated && <p className="geo-note">待判推荐 {row.bc - row.evaluated}</p>}</div>
  </div>;
}

export function ObservationPanel({ data, id, selection }: { data: Overview; id?: string; selection: GeoSelection }) {
  const [group, setGroup] = useState('引擎');
  const [run, setRun] = useState<Run>();
  const [error, setError] = useState('');
  const [params] = useSearchParams();
  const [engine, setEngine] = useState(params.get('engineId') ?? ''), [concept, setConcept] = useState(params.get('conceptId') ?? '');
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (!id) return;
    const c = new AbortController();
    readGeo<{ run: Run }>(data.site, '/runs/' + id, c.signal).then(
      r => { if (!c.signal.aborted) setRun(r.run); },
      () => { if (!c.signal.aborted) setError('原答读取失败，请刷新页面。'); },
    );
    return () => c.abort();
  }, [data.site, id]);
  if (!id) return null;
  const groups = ['引擎','主题','采购阶段','采购角色','需求来源','问题类型','引用来源']
    .filter(key => data.breakdown.some(row => row.group === key));
  const available = data.breakdown.filter(row => row.group === group);
  const answers = run?.input.answers.filter(a => (!engine || engine === a.engineId) && (!concept || concept === a.conceptId)) ?? [];
  const questions = new Map(run?.plan.concepts.map(c => [c.conceptId, c]));
  const query = new URLSearchParams();
  if (selection.runId) query.set('runId', selection.runId);
  if (engine) query.set('engineId', engine);
  if (concept) query.set('conceptId', concept);
  const exportUrl = geoApi(data.site) + '/export?' + query + '&datasets=' + (engine || concept ? 'topics,answers' : 'topics,answers,scores,priorities');
  return <section className="geo-section">
    <header className="geo-heading"><h2>谁在回答买家的问题</h2><span>已收 {data.flow.observed} / {data.flow.planned}</span></header>
    <div className="geo-actions" aria-label="回答分组">{groups.map(label =>
      <button key={label} aria-pressed={group === label} onClick={() => setGroup(label)}>{label}</button>)}</div>
    <div className="geo-observation geo-col-names"><span>{group}</span><span>自然提及</span><span>点名推荐</span><span>{group === '引用来源' ? '引用回答' : '实答 / 计划'}</span></div>
    {available.map(row => <GroupRow key={row.label} row={row}/>)}
    <p className="geo-note">自然提及按未点名的实答计算。点名推荐只计有明确推荐判断的回答。缺答、未判与零分分开记录。</p>
    {group === '引用来源' && <p className="geo-note">这里按引用该来源的回答计数，同一原答只计一次。引用次数和份额见来源雷达。</p>}
    {data.flow.risks.length > 0 && <p role="alert">已确认冲突 · {data.flow.risks.join('、')}</p>}
    {data.flow.pending.length > 0 && <p>待批签 · {data.flow.pending.join('、')}</p>}
    {error && <p role="alert">{error}</p>}
    {run?.report && <details>
      <summary>厂商原始记录 · {run.report.sourceBatchId} · {run.report.failures.length} 个检查位无实答</summary>
      <p>工作间 {run.report.workspaceId} · {run.input.sampling ? `${run.input.sampling.market} 采样 · ${run.input.sampling.language}` : '采样范围待核对'}</p>
      {run.report.scores ? Object.entries(run.report.scores).map(([d, score]) =>
        <p key={d}>{d} · {score ?? '未回传'}</p>) : <p>尚无厂商分数</p>}
      {run.report.audit?.map(a => <p key={a.ruleId}>原厂 {a.ruleId} · {a.title} · {a.result}</p>)}
      {run.report.failures.map(a => <p key={a.engineId + a.conceptId}>{a.engineId} · {a.conceptId} · {a.status === 'FAILED' ? '失败' : '缺失'}</p>)}
    </details>}
    {data.opportunities.length > 0 && <section className="geo-gaps">
      <h3>优先核对的买家问题与目标页</h3>
      <p className="geo-note">按未提及品牌的实答数排序，缺答单列。目标页需先核实。</p>
      {(expanded ? data.opportunities : data.opportunities.slice(0, 3)).map(gap => {
        const visibleUrl = gap.target && publicPitchUrl(gap.target);
        const target = visibleUrl && belongsToSite(visibleUrl, data.site) ? visibleUrl : undefined;
        const page = target && geoPageKey(target);
        const audit = selection.audit && geoPageKey(selection.audit.targetUrl) === page
          ? selection.audit : page ? data.audits.find(a => geoPageKey(a.targetUrl) === page) : undefined;
        return <article className="geo-answer" key={JSON.stringify([gap.conceptId, gap.target])}>
          <strong lang="en">{gap.prompt}</strong>
          <p>自然提及 {gap.mentions}/{gap.observed}{gap.target ? '，目标页出现 ' + gap.quoted + '/' + gap.observed : '，尚无目标页'}
            {gap.missing ? '，缺 ' + gap.missing + ' 份原答' : ''}</p>
          {visibleUrl && <p className="geo-note">{visibleUrl}</p>}
          <div className="geo-actions">
            <button disabled={!run} onClick={() => { setConcept(gap.conceptId); setEngine('');
              const panel = document.getElementById('geo-answers');
              if (panel instanceof HTMLDetailsElement) { panel.open = true; panel.scrollIntoView({ block: 'start' }); }
            }}>核对原答</button>
            <Link to="/admin/studio/pitch" state={{ geoSite: packSiteByGeoKey(data.site)?.ownedDomain, geoTopic: gap.prompt, geoSourceUrl: target }}>
              {target ? '准备升级原页' : '用这个问题备料'}</Link>
            {target && <Link state={{ geoDrawer: true }}
              to={urlFor({ ...selection, audit }, 'audit', 'audit') + (audit ? '' : '&targetUrl=' + encodeURIComponent(target))}>
              {audit ? '复检目标页' : '体检目标页'}</Link>}
          </div>
        </article>;
      })}
      {data.opportunities.length > 3 && <button className="geo-more" onClick={() => setExpanded(!expanded)}>
        {expanded ? '收起其余项' : '查看全部 ' + data.opportunities.length + ' 项'}</button>}
    </section>}
    {run && <>
      <div className="geo-form-grid">
        <label>筛选模型<select value={engine} onChange={e => setEngine(e.target.value)}>
          <option value="">全部模型</option>{run.plan.engines.map(e => <option key={e} value={e}>{e}</option>)}</select></label>
        <label>筛选问题<select value={concept} onChange={e => setConcept(e.target.value)}>
          <option value="">全部问题</option>{run.plan.concepts.map(c => <option key={c.conceptId} value={c.conceptId}>{c.conceptId} · {c.prompt}</option>)}</select></label>
      </div>
      <div className="geo-actions">
        <strong>{engine || concept ? '导出筛选后的问题和原答' : '导出整期问题、原答、评分和全部优先项'}</strong>
        <a href={exportUrl + '&format=xlsx'} download>Excel</a><a href={exportUrl + '&format=csv'} download>CSV</a>
      </div>
      <details id="geo-answers" open={params.has('conceptId') || params.has('engineId')}><summary>展开 {answers.length} 份原答</summary>
        {answers.map(a => <article className="geo-answer" key={a.conceptId + ':' + a.engineId}>
          <strong>{a.engineId} · {a.conceptId} · {questions.get(a.conceptId)?.prompt}</strong>
          <p className="geo-note">{beijingStamp(a.observedAt)} · {a.rank} {a.recommendation === 'YES' ? '推荐' : a.recommendation === 'NO' ? '未推荐' : ''}</p>
          <p>{a.text}</p>
          {a.links?.map((link, i) => <p className="geo-note" key={i}>待核网址 · {link}</p>)}
          {a.citations.map((row, i) => <blockquote key={i}>{row.factId} · {row.quote}<br/>{row.url}</blockquote>)}
          <Link to="/admin/studio/pitch" state={{ geoSite: packSiteByGeoKey(data.site)?.ownedDomain, geoTopic: questions.get(a.conceptId)?.prompt }}>用这个问题备料</Link>
        </article>)}
      </details>
    </>}
  </section>;
}

export function ProductEvidence({ site }: Pick<Overview, 'site'>) {
  const [facts, setFacts] = useState<PMItem[]>();
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    setError('');
    setFacts(undefined);
    readGeo<PMItem[]>(site, '/brand-knowledge/facts', c.signal).then(
      value => { if (!c.signal.aborted) setFacts(value); },
      e => { if (!c.signal.aborted) setError(e.message); });
    return () => c.abort();
  }, [open, site]);
  return <details onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>核对 {geo.productChecks.length} 项产品依据</summary>
    {error && <p role="alert">{error}</p>}
    {open && !facts && !error && <p role="status">正在读取当前站点的批签记录…</p>}
    {facts?.map(row => <article key={row.id} className="geo-answer">
      <strong>{row.id} · {row.label} · {{ approved: '可引用', pending: '待签', unbound: '未关联', conflict: '需更正' }[row.state]}</strong>
      <p>{row.detail}</p>{row.source && <p className="geo-note">{row.source}</p>}
    </article>)}
  </details>;
}

export function EvidencePanel({ data, pane, selection }: { data: Overview; pane: GeoPane; selection: GeoSelection }) {
  const [params] = useSearchParams();
  const [answer, setAnswer] = useState<GeoCopilotResult>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const audit = pane === 'audit' && !params.has('audit') ? data.audits[0] : selection.audit;
  async function explain(intent: GeoCopilotQuery['intent']) {
    const query = new URLSearchParams({ pane, intent });
    if (selection.runId) query.set('runId', selection.runId);
    if (pane === 'audit' && audit && intent === 'next') query.set('auditId', audit.id);
    const draftId = params.get('draftId'), draftVersion = params.get('draftVersion');
    if (pane === 'workshop' && draftId && draftVersion && intent === 'next') {
      query.set('draftId', draftId);
      query.set('draftVersion', draftVersion);
    }
    setLoading(true);
    setError('');
    setAnswer(undefined);
    try {
      setAnswer(await readGeo<GeoCopilotResult>(data.site, '/copilot?' + query));
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法读取当前证据。');
    } finally {
      setLoading(false);
    }
  }
  function target(card: GeoCopilotResult['cards'][number]) {
    if (card.action === 'registration') return '?view=outcomes&site=' + data.site;
    if (card.action.startsWith('rule:') && audit) return urlFor({ ...selection, audit }, 'audit') + '&rule=' + card.action.slice(5);
    if (card.action.startsWith('draft:')) return '/admin/studio/drafts/' + encodeURIComponent(card.action.slice(6));
    if (card.action.startsWith('answer:')) {
      const [conceptId, engineId] = card.action.slice(7).split('/');
      const q = new URLSearchParams({ conceptId, engineId });
      const period = answer?.runId && answer.runId !== selection.runId ? { site: data.site, runId: answer.runId } : selection;
      return urlFor(period, 'visibility') + '&' + q + '#geo-answers';
    }
    const drawer = ['audit','import','compare','config'].includes(card.action) ? card.action : undefined;
    return urlFor(selection, card.pane, drawer);
  }
  return <section className="geo-section geo-evidence">
    <header className="geo-heading"><h2>证据助手</h2><small>仅查询已存资料</small></header>
    <div className="geo-actions">{(Object.keys(tasks) as (keyof typeof tasks)[]).map(key =>
      <button disabled={loading} key={key} onClick={() => explain(key)}>{tasks[key]}</button>)}</div>
    {loading && <p role="status">正在核对所选记录…</p>}
    {error && <p role="alert">{error}</p>}
    {answer && <><p role="status">{answer.answer}</p>{answer.cards.map((c,i) =>
      <article className="geo-answer" key={i}><Link to={target(c)}>{c.title}</Link><p>{c.conclusion}</p>
        <p className="geo-note">{c.evidence} · {beijingStamp(c.observedAt)}</p></article>)}</>}
  </section>;
}
