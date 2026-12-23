import { useState, type FormEvent } from 'react';
import { ACTIVE_PACK, packSiteByGeoKey } from '@aihot/site/pack';
import { Link, useSearchParams } from 'react-router';
import { runWrite, type Config, type Overview } from '@aihot/contracts/geo-v4';
import { workspaceIdentity as identity, creditJournal, summarizeCredits, type CreditJournal, workspaceSummary, type ReportPreview, type WorkspaceSummary } from '@aihot/contracts/geo-v5';
import { useAdminAction } from './action';
import { geoApi, reportSite, urlFor, workspaceSite, type GeoSelection } from '../../lib/geo';

type Props = { selection: GeoSelection; config: Config; data?: Overview; done: (id: string) => void };
type Preview = { body: object; path: string; report?: ReportPreview; observed: number };
const input = (f: FormData, key: string) => String(f.get(key) ?? '').trim();
const at = (f: FormData, key: string) => new Date(input(f, key)).toISOString();

async function fileBytes(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 16384) text += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return btoa(text);
}

export function ReportImporter({ selection, config, data, done }: Props) {
  const { site } = selection;
  const { plan } = config;
  const engines = plan?.engines ?? [];
  const supported = site === reportSite && engines.every(e => ['google_aio','chatgpt','gemini'].includes(e));
  const [params] = useSearchParams();
  const [kind, setKind] = useState(site === workspaceSite && params.get('source') === 'credits' ? 'credits' :
    site === reportSite && (!plan || params.get('source') === 'summary') ? 'summary' : supported ? 'report' : 'local');
  const [preview, setPreview] = useState<Preview>();
  const [journal, setJournal] = useState<{ receipt: CreditJournal; rows: ReturnType<typeof summarizeCredits> }>();
  const [summary, setSummary] = useState<WorkspaceSummary>();
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const command = useAdminAction();
  const base = geoApi(site);
  const report = preview?.report;
  const ready = plan && plan.concepts.length > 0 && engines.length > 0;
  const busy = reading || command.busy;
  function clear() {
    setPreview(undefined);
    setSummary(undefined);
    setJournal(undefined);
    setError('');
  }
  async function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const f = new FormData(event.currentTarget);
    clear();
    setReading(true);
    try {
      const file = f.get('file');
      if (!(file instanceof File) || !file.size || file.size > 2097152) throw Error('请选择一份不超过 2 MiB 的文件。');
      if (kind === 'credits') {
        const parsed = creditJournal.safeParse(JSON.parse(await file.text()));
        if (!parsed.success) throw Error('请核对工作间、月份、金额、重复编号和流水时间。');
        setJournal({ receipt: parsed.data, rows: summarizeCredits(parsed.data) });
        return;
      }
      if (kind === 'summary') {
        const parsed = workspaceSummary.safeParse(JSON.parse(await file.text()));
        if (!parsed.success) throw Error('请检查汇总文件的工作间、市场、字段和比例。');
        setSummary(parsed.data);
        return;
      }
      if (!plan) throw Error('请先配置监测计划。');
      const versions = Object.fromEntries(engines.map(id => [id, input(f, 'version-' + id)]));
      const withVersions = Object.values(versions).every(Boolean);
      if (!withVersions && (kind === 'report' || Object.values(versions).some(Boolean)))
        throw Error('请补全各模型版本，无法确认的原始观测可通过本地记录单独回看。');
      const payload = {
        requestId: input(f, 'requestId'), planVersion: plan.version, windowStart: at(f, 'start'), windowEnd: at(f, 'end'),
        supersedesRunId: input(f, 'supersedes') || null,
        ...(withVersions && { sampling: { market: input(f, 'market').toUpperCase(), language: input(f, 'language'),
          round: Number(input(f, 'round')), versions } }),
      };
      if (kind === 'report') {
        const format = file.name.split('.').pop()?.toLowerCase();
        const scores = input(f, 'scores');
        const audit = input(f, 'audit');
        const body = { ...payload, file: await fileBytes(file), format, identity, sourceBatchId: input(f, 'batch'), status: input(f, 'status'),
          ...(scores && { scores: JSON.parse(scores) }), ...(audit && { audit: JSON.parse(audit) }) };
        const result = await command.run<ReportPreview>('POST', base + '/reports/preview', body, { revalidate: false });
        if (result) setPreview({ body, path: '/reports/commit', report: result, observed: result.observed });
        else setError(command.getLastOutcome()?.message ?? '预检未完成，请检查文件。');
        return;
      }
      const answers: unknown = JSON.parse(await file.text());
      const reachabilityDay = input(f, 'reachability'), valid = input(f, 'valid'), highIntent = input(f, 'highIntent');
      const parsed = runWrite.safeParse({ ...payload, answers, auditIds: f.getAll('auditId'),
        ...(reachabilityDay && { reachabilityDay }),
        ...(valid && { attributionEvidence: { valid, known: input(f, 'known'), ai: input(f, 'ai'), ...(highIntent && { highIntent }) } }) });
      if (!parsed.success) throw Error('请检查回答、时间、模型和脱敏字段。' + parsed.error.issues[0].path.join(' / '));
      if (!parsed.data.answers.length && !reachabilityDay && !valid) throw Error('空回答需关联已有访问记录或询盘凭证。');
      setPreview({ path: '/runs', body: parsed.data, observed: parsed.data.answers.length });
    } catch (e) {
      setError(e instanceof SyntaxError ? '文件或附加资料的 JSON 格式有误。' : e instanceof Error ? e.message : '无法读取文件');
    } finally {
      setReading(false);
    }
  }
  async function commit() {
    if (!preview) return;
    const result = await command.run<{ id: string }>('POST', base + preview.path, preview.body, { revalidate: false });
    if (result) done(result.id);
    else setError(command.getLastOutcome()?.message ?? '没有保存，请核对预览。');
  }
  const [requestId] = useState(() => crypto.randomUUID());
  return <form onSubmit={inspect} onChange={clear}>
    <fieldset disabled={busy}>
      <label>资料类型<select value={kind} onChange={e => setKind(e.target.value)}>
        {supported && <option value="report">工作间 {identity.workspaceId} · 检测明细</option>}
        {site === reportSite && <option value="summary">工作间 {identity.workspaceId} · 只读汇总</option>}
        {site === workspaceSite && <option value="credits">工作间 {identity.workspaceId} · 核对积分流水</option>}
        <option value="local">本站监测 · 原答 JSON</option>
      </select></label>
      {kind === 'credits' ? <>
        <label>当月积分流水 JSON<input type="file" name="file" accept=".json" required/></label>
        <p>仅在本机核对。冻结和结算分开，同一任务按已结算扣除退款。只有余额时不推算消费。</p>
      </> : kind === 'summary' ? <>
        <p>读取脱敏汇总，不生成原答、不写入监测或修改基线。</p>
        <label>历史汇总 JSON<input type="file" accept=".json" name="file" required/></label>
      </> : ready ? <>
        <p>计划第 {plan.version} 版 · {plan.concepts.length} 道题 × {engines.length} 个模型</p>
        {kind === 'report' ? <>
          <div className="geo-actions">下载本期模板
            {['xlsx','csv','json'].map(format => <a key={format} download href={base + '/reports/template?format=' + format}>{format.toUpperCase()}</a>)}
          </div>
          <p className="geo-note">按模板整理厂商明细，保留题号和题面。已答填 OK、观测时间和原答。失败填 FAILED，缺答保留 MISSING。点名推荐填 YES 或 NO，未判留空。</p>
          <details><summary>如何填引用和产品证据</summary>
            <p>claims、citations、links 使用 JSON 数组。没有引文的链接放在 links，随新报告保存，不计入引用。引文需有 url、factId、quote，产品声明需有 factId、value。只录入脱敏资料。</p>
          </details>
          <label>来源批次编号<input name="batch" required maxLength={128}/></label>
          <label>报告状态<select name="status"><option value="READY">已取得明细</option><option value="SCORING">仍在评分</option></select></label>
          <details><summary>附带原厂五维分和审计结果</summary>
            <label>原厂分数 JSON<textarea name="scores" placeholder='{"FI":null,"LO":null,"OV":null,"WS":null,"SI":null,"total":null}'/></label>
            <label>原厂审计 JSON<textarea name="audit" placeholder='[{"ruleId":"D7","title":"规则名称","result":"原始结论"}]'/></label>
          </details>
        </> : <>
          <a download={`${ACTIVE_PACK.brandName}-local.json`} href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify([{
            conceptId: plan.concepts[0].conceptId, engineId: engines[0], text: '', observedAt: '', rank: 'NONE', claims: [], citations: [],
          }], null, 2))}>下载本站原答模板</a>
          <details><summary>关联访问记录、体检和询盘凭证</summary>
            <label>受控访问归档日期<input name="reachability" type="date"/></label>
            <p>填写本周已批签的事实编号，无法归因时留空。</p>
            <label>有效询盘<input name="valid"/></label><label>来源已识别<input name="known"/></label>
            <label>已核实 AI 来源<input name="ai"/></label><label>高意向商机<input name="highIntent"/></label>
            {data?.audits.map(a => <label className="geo-check" key={a.id}>
              <input type="checkbox" name="auditId" value={a.id}/>{a.targetUrl} · {a.observedAt.slice(0,10)}</label>)}
          </details>
        </>}
        <label>选择脱敏明细<input name="file" type="file" required accept={kind === 'report' ? '.json,.csv,.xlsx' : '.json'}/></label>
        <div className="geo-form-grid">
          <label>开始时间（本机时区）<input type="datetime-local" name="start" required/></label>
          <label>结束时间（本机时区）<input type="datetime-local" name="end" required/></label>
          <label>采样国家代码<input key={kind} name="market" required defaultValue={kind === 'report' ? identity.samplingMarket : site === 'us' ? 'US' : ''} readOnly={kind === 'report'} pattern="[A-Za-z]{2}"/></label>
          <label>语言<input name="language" defaultValue="en" required/></label>
          <label>轮次<input type="number" name="round" min={1} defaultValue={1} required/></label>
          {engines.map(id => <label key={id}>{id} 版本<input name={'version-' + id} required={kind === 'report'}/></label>)}
        </div>
        <details><summary>批次回放与同一时段修订</summary>
          <label>本期唯一编号<input name="requestId" defaultValue={requestId} required/></label>
          <label>替代原期<select name="supersedes"><option value="">作为新一期</option>
            {data?.runs.map(r => <option key={r.id} value={r.id}>{r.start} — {r.end}</option>)}</select></label>
        </details>
      </> : <Link to={urlFor(selection, 'visibility', 'config')}>先建立监测计划</Link>}
      {(ready || kind === 'summary' || kind === 'credits') && <button className="geo-primary" type="submit">{busy ? '核对中…' : '只读预检'}</button>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    {journal && <section className="geo-inspect">
      <h3>{journal.receipt.period} · 积分余额 {journal.receipt.balance ?? '未回传'}</h3>
      <p>{journal.receipt.asOf} · {journal.rows.length} 项任务</p>
      {!journal.rows.length && <p>没有逐笔流水，无法核对单次消耗。</p>}
      {journal.rows.map(row => <article key={row.jobId}>
        <strong>{row.jobId} · {row.business}</strong>
        <p>发放 {row.granted} · 仍冻结 {row.onHold} · 已退 {row.refunded} · 净消耗 {row.net ?? '待核对'}</p>
        {row.unknown && <p>结果未知，请查原始回执，避免重复发起。</p>}
      </article>)}
    </section>}
    {summary && <SummaryView site={site} data={summary}/>}
    {preview && <section className="geo-inspect" aria-label="本期预检">
      <h3>实答 {preview.observed} 条{report && ' / ' + report.planned + ' 个检查位'}</h3>
      {report && <>
        <p>未点名 {report.nc}，点名 {report.bc}，失败 {report.failed}，缺答 {report.missing}。</p>
        <p>附事实编号的引文 {report.linkedCitations} 条，待核实链接 {report.links.length} 条。待核实链接不计入引用。</p>
        <p>整期占用 {Math.ceil(report.bytes / 1024)} / {report.maxBytes / 1024} KiB</p>
        <details><summary>查看抽样、缺答和原始链接</summary>
          {report.sample.map(a => <p key={a.conceptId + ':' + a.engineId}>{a.conceptId} · {a.engineId} · {a.text}</p>)}
          {report.exceptions.map(a => <p key={a.conceptId + ':' + a.engineId}>{a.conceptId} · {a.engineId} · {a.status}</p>)}
          {report.links.map(link => <p key={link}>{link}</p>)}
        </details>
        {report.blocked && <p role="alert">{report.blocked}</p>}
      </>}
      {!report?.blocked && <button type="button" className="geo-primary" disabled={busy} onClick={commit}>
        {report?.replayed ? '查看已导入记录' : '确认导入，保留当前基线'}</button>}
    </section>}
  </form>;
}

function SummaryView({ data, site }: { data: WorkspaceSummary; site: GeoSelection['site'] }) {
  return <section className="geo-inspect">
    <h3>{data.brand} · {data.market} 采样</h3><p>{data.source}</p>
    <p>厂商总分 {data.flows_overall}，未点名提及 {data.nc_mentions}，点名推荐 {data.bc_recommendations}。</p>
    <p className="geo-note">以下为厂商历史汇总，未附逐条原答。选择主题可带到选题页。</p>
    {Object.entries(data.dimensions).map(([name, value]) => <p key={name}>{name.split('_')[0]} · {value}</p>)}
    {data.topics_nc_pct.toSorted((a,b) => a.chipshow_pct - b.chipshow_pct).map(t => <article key={t.id}>
      <strong>{t.topic}</strong>
      <p>自然提及 {t.chipshow_pct}% · 领先品牌 {t.leader}</p>
      <Link to="/admin/studio/pitch" state={{ geoSite: packSiteByGeoKey(site)?.ownedDomain, geoTopic: t.topic }}>带到选题</Link>
    </article>)}
    <h3>原厂体检记录</h3>{data.ws_audit_blockers.map(item => <p key={item}>{item}</p>)}
  </section>;
}
