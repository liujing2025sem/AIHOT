import { useRef, useState } from 'react';
import { ACTIVE_PACK, packSiteByGeoKey } from '@aihot/site/pack';
import { Link } from 'react-router';
import { geoPageKey } from '@aihot/contracts/geo-url';
import { configWrite, geoPlan, planPackage, PLAN_TARGET_LIMIT, type Config, type Plan } from '@aihot/contracts/geo-v4';
import { brandKnowledgeSyncWrite, workspaceIdentity as identity, reportModels as modelNames, type BrandKnowledgeSyncWrite } from '@aihot/contracts/geo-v5';
import { useAdminAction } from './action';
import { geoApi, sources, stages, urlFor, workspaceSite, type GeoSelection } from '../../lib/geo';

type Question = Plan['concepts'][number];
type Buyer = NonNullable<Question['buyer']>;
const steps = ['品牌与产品', '买家问题', '模型与频次', '确认计划'];
const prompt = ACTIVE_PACK.slot2Strategy.l1BuyerPainMap.topBuyerQuestions[0]?.trim();
const template: Question[] = prompt ? [{
  conceptId: 'Q1', topic: ACTIVE_PACK.industryLabelEn, track: 'NC', prompt, rankEligible: true, factIds: [],
}] : [];
const split = (value: string) => value.split(/[,，\n]/).map(v => v.trim()).filter(Boolean);
const replace = <T,>(rows: T[], index: number, row: T) => rows.map((original, i) => i === index ? row : original);
const without = <T,>(rows: T[], index: number) => rows.filter((_, i) => i !== index);
export function PlanEditor({ config, selection, saved }: { config: Config; selection: GeoSelection; saved: (config: Config) => void }) {
  const { site } = selection;
  const [step, setStep] = useState(0);
  const [plan, updatePlan] = useState<Plan>(() => config.plan ?? {
    version: 1, concepts: [], targets: [], engines: Object.keys(modelNames), cadenceDays: 7,
  });
  const [brand, setBrand] = useState(config.brand);
  const [lockedRows, setLockedRows] = useState(() => config.brand.narratives.map(n => n.locked));
  const [aliases, setAliases] = useState(brand.aliases.join('\n'));
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [selected, setSelected] = useState(0);
  const [error, setError] = useState('');
  const [importedPlan, setImportedPlan] = useState('');
  const [batch, setBatch] = useState<BrandKnowledgeSyncWrite>();
  const attempt = useRef<{ body: string; requestId: string } | null>(null);
  const command = useAdminAction();
  const base = geoApi(site);
  const owner = packSiteByGeoKey(site);
  if (!owner) throw new Error(`未配置监测站点 ${site}`);
  const { concepts, engines, targets } = plan;
  const current = concepts[selected];
  const cleanPlan = { ...plan, targets: targets.filter(t => t.url.trim()).map(t => ({ ...t, url: t.url.trim() })) };
  function setPlan(next: Plan) {
    setError('');
    updatePlan(next);
  }
  const nc = concepts.filter(q => q.track === 'NC').length;
  const newVersion = config.plan && (config.monitoring === 'completed' ||
    JSON.stringify(config.plan) !== JSON.stringify(cleanPlan) ||
    JSON.stringify(config.brand.competitors) !== JSON.stringify(brand.competitors) ||
    JSON.stringify(config.brand.aliases) !== JSON.stringify(split(aliases)));
  const version = (config.plan?.version ?? 1) + (newVersion ? 1 : 0);
  const unlocks = Object.entries(reasons).map(([entityId, reason]) => ({ entityId, reason }));
  function change(patch: Partial<Question>) {
    const next = { ...current, ...patch };
    setPlan({ ...plan, concepts: replace(concepts, selected, next),
      targets: targets.map(t => t.conceptId === current.conceptId ? { ...t, conceptId: next.conceptId } : t) });
  }
  function addQuestion() {
    let index = concepts.length + 1;
    while (concepts.some(c => c.conceptId === 'Q' + index)) index++;
    setPlan({ ...plan, concepts: [...concepts, {
      conceptId: 'Q' + index, track: 'NC', rankEligible: true, topic: current?.topic ?? '', prompt: '', factIds: [],
    }] });
    setSelected(concepts.length);
  }
  async function loadQuestions(file: File, complete = false) {
    if (file.size > 131072) return setError('题库超过 128 KiB，请先核对导入范围。');
    try {
      const raw: unknown = JSON.parse(await file.text());
      if (complete) {
        const parsed = planPackage.safeParse(raw);
        if (!parsed.success || parsed.data.site !== site) return setError('计划文件的格式或站点不正确，请选择本站的题库。');
        setPlan({ ...parsed.data.plan, version: config.plan?.version ?? 1 });
        setImportedPlan(parsed.data.source);
        setSelected(0);
        return;
      }
      const incoming = geoPlan.shape.concepts.safeParse(raw);
      if (!incoming.success) return setError('题库格式不符，请使用问题模板并检查第 ' + (Number(incoming.error.issues[0]?.path[0]) + 1) + ' 行。');
      const all = [...concepts, ...incoming.data];
      if (!geoPlan.safeParse({ ...cleanPlan, concepts: all }).success) return setError('请检查重复题号、重复问法、空白问题或题数上限。');
      setPlan({ ...cleanPlan, concepts: all });
      setSelected(concepts.length);
    } catch (e) {
      if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
      setError('文件读取失败，请检查 JSON 格式。');
    }
  }
  async function save() {
    const draft = { expectedRevision: config.revision, brand: { ...brand, aliases: split(aliases) },
      plan: { ...cleanPlan, version }, unlocks };
    const body = JSON.stringify(draft);
    if (attempt.current?.body !== body) attempt.current = { body, requestId: crypto.randomUUID() };
    const parsed = configWrite.safeParse({ ...draft, requestId: attempt.current.requestId });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return setError('请核对 ' + issue.path.join(' / ') + '，' + issue.message);
    }
    if (!concepts.length || !engines.length) return setError('请至少填写一个问题并选择一个模型。');
    const next = await command.run<Config>('PUT', base + '/config', parsed.data, { revalidate: false });
    if (next) saved(next);
    else setError(command.getLastOutcome()?.message ?? '未保存，请核对计划。');
  }
  async function readKnowledge(file: File) {
    setBatch(undefined);
    if (file.size > 131072) return setError('资料过大，请核对导出范围。');
    try {
      const raw: unknown = JSON.parse(await file.text());
      const imported = brandKnowledgeSyncWrite.omit({ expectedRevision: true, requestId: true }).safeParse(raw);
      if (!imported.success) return setError(`品牌档案不符合工作间 ${identity.workspaceId} 的身份或产品格式。`);
      setBatch({ ...imported.data, expectedRevision: config.revision, requestId: crypto.randomUUID() });
      setError('');
    } catch (e) {
      if (!(e instanceof SyntaxError || e instanceof DOMException)) throw e;
      setError('请检查品牌档案 JSON。');
    }
  }
  async function sync() {
    const result = await command.run<{ config: Config }>('POST', base + '/brand-knowledge/sync', batch, { revalidate: false });
    if (result) saved(result.config);
    else setError(command.getLastOutcome()?.message ?? '未同步，请核对当前版本。');
  }
  const selectedTargets = targets.filter(t => t.conceptId === current?.conceptId);
  const download = (object: unknown) => 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(object, null, 2));
  const edited = JSON.stringify(brand) !== JSON.stringify(config.brand) || aliases !== config.brand.aliases.join('\n') || !!newVersion ||
    (!config.plan && concepts.length > 0);
  return <section className="geo-plan" onChange={() => setError('')}>
    <nav className="geo-steps" aria-label="编辑计划">{steps.map((label, i) =>
      <button key={label} aria-current={step === i ? 'step' : undefined} onClick={() => setStep(i)}>{i + 1} {label}</button>)}</nav>
    {step === 0 && <>
      <p><strong>{ACTIVE_PACK.brandName}</strong> · {owner.ownedDomain}</p>
      {site === workspaceSite && <p>工作间 {identity.workspaceId} · 采样范围 {identity.samplingMarket} · {owner.label}</p>}
      <label>品牌别名，每行一个<textarea value={aliases} onChange={e => setAliases(e.target.value)} rows={2}/></label>
      <h3>品线表达</h3>
      <p className="geo-note">手工修改后自动锁定。解锁须先说明原因并单独保存。产品参数仍以工程批签为准。</p>
      {brand.narratives.map((row, i) => {
        const locked = lockedRows[i];
        const edit = (patch: Partial<typeof row>) => setBrand({ ...brand, narratives: replace(brand.narratives, i, { ...row, ...patch }) });
        return <fieldset key={i}>
          <label>产品编号<input disabled={locked} value={row.entityId} onChange={e => edit({ entityId: e.target.value })}/></label>
          <label>定位、场景与受众<textarea disabled={locked} value={row.expression} onChange={e => edit({ expression: e.target.value })}/></label>
          {locked ? <label>已锁定，填写原因申请解锁<input value={reasons[row.entityId] ?? ''} onChange={e => {
            const changed = { ...reasons };
            if (e.target.value.trim()) changed[row.entityId] = e.target.value;
            else delete changed[row.entityId];
            setReasons(changed);
            edit({ locked: !e.target.value.trim() });
          }}/></label> : <button onClick={() => {
            setBrand({ ...brand, narratives: without(brand.narratives, i) });
            setLockedRows(without(lockedRows, i));
          }}>移除这条表达</button>}
        </fieldset>;
      })}
      <button onClick={() => {
        setBrand({ ...brand, narratives: [...brand.narratives, { entityId: '', expression: '', locked: true }] });
        setLockedRows([...lockedRows, false]);
      }}>添加品线表达</button>
      <h3>已确认的竞品</h3>
      {brand.competitors.map((row, i) => {
        const edit = (patch: Partial<typeof row>) => setBrand({ ...brand, competitors: replace(brand.competitors, i, { ...row, ...patch }) });
        return <fieldset key={i}>
          <label>竞品名称<input value={row.name} onChange={e => edit({ name: e.target.value })}/></label>
          <label>别名，用逗号分隔<input defaultValue={row.aliases.join(', ')} onChange={e => edit({ aliases: split(e.target.value) })}/></label>
          <label>已核域名，用逗号分隔<input defaultValue={row.domains.join(', ')} onChange={e => edit({ domains: split(e.target.value) })}/></label>
          <button onClick={() => setBrand({ ...brand, competitors: without(brand.competitors, i) })}>移除竞品</button>
        </fieldset>;
      })}
      <button onClick={() => setBrand({ ...brand, competitors: [...brand.competitors, { name: '', aliases: [], domains: [] }] })}>添加竞品</button>
      {site === workspaceSite && <details><summary>同步品牌档案</summary>
        <a download={`${ACTIVE_PACK.brandName}-brand.json`} href={download({ identity, sourceBatchId: `batch-${identity.workspaceId}`, narratives: config.brand.narratives })}>下载档案模板</a>
        <label>预览品牌资料<input type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; if (f) void readKnowledge(f); }}/></label>
        {batch && <>
          <p>来源批次 {batch.sourceBatchId}。未列出的产品保留原值。</p>
          {batch.narratives.map(row => {
            const prev = config.brand.narratives.find(n => n.entityId === row.entityId);
            return <article key={row.entityId}><strong>{row.entityId} · {prev?.locked ? '保留人工锁定' : prev ? '更新表达' : '新增表达'}</strong>
              <p>当前 {prev?.expression ?? '未收录'}</p><p>候选 {row.expression}</p></article>;
          })}
          {edited ? <p>请先保存手工编辑，再同步档案。</p> : <button disabled={command.busy || !batch.narratives.length} onClick={sync}>仅同步未锁定项</button>}
        </>}
      </details>}
    </>}
    {step === 1 && <>
      <div className="geo-actions"><button onClick={addQuestion} disabled={concepts.length >= 100}>新增买家问题</button>
        {concepts.length || template.length
          ? <a href={download(concepts.length ? concepts : template)} download={`${ACTIVE_PACK.brandName}-questions.json`}>下载问题{concepts.length ? '清单' : '模板'}</a>
          : <span role="status">买家问题模板待配置</span>}</div>
      <details><summary>载入整套计划与目标页</summary>
        <p>替换表单中的问题和模型。确认保存后才会生效，已有历史保留。</p>
        <label>计划文件（JSON）<input type="file" accept=".json" onChange={e => {
          const file = e.target.files?.[0];
          if (file) void loadQuestions(file, true);
        }}/></label>
        {concepts.length > 0 && <a download={`${ACTIVE_PACK.brandName}-plan-${site}.json`}
          href={download({ site, source: importedPlan || 'Studio', plan: cleanPlan })}>下载整套计划</a>}
      </details>
      {importedPlan && <p role="status">已载入 {importedPlan} · {new Set(targets.filter(t => URL.canParse(t.url)).map(t => geoPageKey(t.url))).size} 个目标页，等待核对。</p>}
      <label>追加题库（JSON）<input type="file" accept=".json" onChange={e => { const f = e.target.files?.[0]; if (f) void loadQuestions(f); }}/></label>
      {current && <fieldset key={selected}>
        <label>切换问题<select value={selected} onChange={e => setSelected(Number(e.target.value))}>
          {concepts.map((q, i) => <option key={i} value={i}>{q.conceptId} · {q.topic} · {q.track}</option>)}
        </select></label>
        <label>问题编号<input value={current.conceptId} onChange={e => change({ conceptId: e.target.value })}/></label>
        <label>采购主题<input value={current.topic} onChange={e => change({ topic: e.target.value })}/></label>
        <label>提问方式<select value={current.track} onChange={e => change({ track: e.target.value === 'BC' ? 'BC' : 'NC' })}>
          <option value="NC">未点名品牌 · 测自然提及</option><option value="BC">点名 {ACTIVE_PACK.brandName} · 测推荐</option></select></label>
        <label>实际问法<textarea value={current.prompt} onChange={e => change({ prompt: e.target.value })}/></label>
        <label className="geo-check"><input type="checkbox" checked={current.rankEligible} onChange={e => change({ rankEligible: e.target.checked })}/>选型题，检查推荐次序</label>
        <label>关联批签事实编号<input defaultValue={current.factIds.join(', ')} onChange={e => change({ factIds: split(e.target.value) })}/></label>
        {selectedTargets.map((target, i) => <div key={i}>
          <label>本站目标页面 {i + 1}<input type="url" value={target.url} onChange={e => setPlan({
            ...plan, targets: targets.map(t => t === target ? { ...t, url: e.target.value } : t),
          })}/></label>
          <button type="button" onClick={() => setPlan({ ...plan, targets: targets.filter(t => t !== target) })}>
            移除目标页面 {i + 1}
          </button>
        </div>)}
        <button type="button" disabled={targets.length >= PLAN_TARGET_LIMIT} onClick={() => setPlan({
          ...plan, targets: [...targets, { conceptId: current.conceptId, url: '' }],
        })}>添加目标页面</button>
        <label className="geo-check"><input type="checkbox" checked={!!current.buyer} onChange={e => change({ buyer: e.target.checked ?
          { stage: 'interest', role: '', scenario: '', source: 'editor' } : undefined })}/>补充采购角色和场景</label>
        {current.buyer && <BuyerFields buyer={current.buyer} update={buyer => change({ buyer })}/>}
        <button onClick={() => {
          setPlan({ ...plan, concepts: without(concepts, selected), targets: targets.filter(t => t.conceptId !== current.conceptId) });
          setSelected(Math.max(0, selected - 1));
        }}>移除当前问题</button>
      </fieldset>}
    </>}
    {step === 2 && <>
      <h3>选择观测模型</h3>
      {Object.entries(modelNames).map(([id, name]) => <label className="geo-check" key={id}>
        <input type="checkbox" checked={engines.includes(id)} onChange={e => setPlan({ ...plan,
          engines: e.target.checked ? [...engines, id] : engines.filter(v => v !== id) })}/>{name}</label>)}
      <label>其他模型编号，用逗号分隔<input defaultValue={engines.filter(e => !Object.hasOwn(modelNames, e)).join(', ')}
        onChange={e => setPlan({ ...plan, engines: [...engines.filter(v => Object.hasOwn(modelNames, v)), ...split(e.target.value)] })}/></label>
      <label>复测间隔（天）<input type="number" min="1" max="90" value={plan.cadenceDays}
        onChange={e => setPlan({ ...plan, cadenceDays: Number(e.target.value) })}/></label>
      <p>按到期日提醒手工复测。保存后不发起模型请求或扣费。</p>
    </>}
    <p className="geo-subtotal">第 {version} 版 · {nc} 道未点名，{concepts.length - nc} 道点名，{engines.length} 个模型，共 {concepts.length * engines.length} 个检查位</p>
    {step === 3 && <>
      <p>每 {plan.cadenceDays} 天复测一次。确认后保留旧期数据，新观测使用本计划。</p>
      {unlocks.map(u => <p key={u.entityId}>将解锁 {u.entityId}，原因是{u.reason}</p>)}
      <details><summary>核对全部题面</summary>{concepts.map((q, i) => <p key={i}>{q.conceptId} · {q.track} · {q.prompt}</p>)}</details>
    </>}
    {error && <p role="alert">{error}</p>}
    <div className="geo-actions">
      {step > 0 && <button onClick={() => setStep(step - 1)}>上一步</button>}
      {step < 3 ? <button className="geo-primary" onClick={() => setStep(step + 1)}>下一步 · {steps[step + 1]}</button> :
        <button className="geo-primary" onClick={save} disabled={command.busy}>确认保存计划</button>}
      {config.plan && !edited && <Link to={urlFor(selection, 'visibility', 'import')}>导入已保存计划的观测</Link>}
    </div>
  </section>;
}

function BuyerFields({ buyer, update }: { buyer: Buyer; update: (b: Buyer) => void }) {
  return <>
    <label>采购阶段<select value={buyer.stage} onChange={e => update({ ...buyer, stage: e.target.value as Buyer['stage'] })}>
      {Object.entries(stages).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>
    <label>采购角色<input value={buyer.role} onChange={e => update({ ...buyer, role: e.target.value })}/></label>
    <label>使用场景<input value={buyer.scenario} onChange={e => update({ ...buyer, scenario: e.target.value })}/></label>
    <label>需求来源<select value={buyer.source} onChange={e => update({ ...buyer, source: e.target.value as Buyer['source'], reference: undefined })}>
      {Object.entries(sources).map(([key, value]) => <option value={key} key={key}>{value}</option>)}</select></label>
    {buyer.source !== 'editor' && <label>脱敏出处或批次编号<input value={buyer.reference ?? ''} onChange={e => update({ ...buyer, reference: e.target.value })}/></label>}
  </>;
}
