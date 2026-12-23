import { useState } from 'react';
import { useLocation, useRevalidator, useSearchParams } from 'react-router';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { geoPageKey } from '@aihot/contracts/geo-url';
import { beijingStamp } from '@aihot/contracts/time';
import {
  belongsToSite,
  dimensions,
  type AuditView,
  type Decision,
  type Dimension,
  type GeoPane,
  type Lamp,
  type Overview,
  type Rule,
  type Site,
} from '@aihot/contracts/geo-v4';
import { IntentLink } from '../../components/ui/IntentLink';
import { paneNames, selectedGeoSite, urlFor, workspaceSite, type GeoSelection } from '../../lib/geo';
import { copyText } from '../../lib/clipboard';
import { AdminPage } from './ui';
import { EvidencePanel, ObservationPanel, ProductEvidence, RunPicker } from './geo-insights';
import { GeoDrawer } from './geo-v4-drawer';
import { Channels, CitationRadar, GscPanel, Remediation, RewritePanel } from './geo-v5-panels';
import './geo-v4.css';

const siteNames = { global: '全球站', us: '美国站', eu: '欧洲站' };
const sites = ACTIVE_PACK.slot1Identity.ownedSites.map(({ geoKey, label }) =>
  ({ code: geoKey, name: ACTIVE_PACK.slot1Identity.ownedSites.length === 1 ? label : siteNames[geoKey] }));
const dimensionNames: Record<Dimension, string> = {
  FI: '自然提及',
  LO: '选型推荐',
  OV: '引用质量',
  WS: '官网就绪',
  SI: '发布成果',
};
const statuses = { PASS: '通过', FAIL: '待修', PENDING_PM: '待批签', GRAY: '未判', NA: '不适用' };
export function GeoNavigation({ active, selection }: { active?: GeoPane; selection?: GeoSelection }) {
  const [params] = useSearchParams();
  const site = selection?.site ?? selectedGeoSite(params);
  if (!site) return <p role="status">站点待配置。绑定本站域名后可使用官网体检、监测和发布登记。</p>;
  return <nav aria-label="GEO 运营流程" className="geo-switch">
    {(Object.keys(paneNames) as GeoPane[]).map(key =>
      <IntentLink key={key} to={urlFor(selection ?? site, key)} aria-current={key === active ? 'page' : undefined}>{paneNames[key]}</IntentLink>)}
    {active && <details className="geo-other"><summary>更多工具</summary>
      <div>
        <IntentLink to={'?view=discover&site=' + site}>搜索与采编</IntentLink>
        <IntentLink to={'?view=preflight&site=' + site}>稿件预检</IntentLink>
        <IntentLink to={'?view=ops&site=' + site}>数据与费用</IntentLink>
        <IntentLink to={'?view=outcomes&site=' + site}>发布登记</IntentLink>
      </div>
    </details>}
  </nav>;
}
type FirstRead = { data?: Overview; runId?: string; error?: string };
function ReadState({ error, reload }: { error?: string; reload: () => void }) {
  return (
    <div className="geo-read" role="status">
      {error ? (
        <>
          <strong>{error}</strong>
          <button type="button" onClick={reload}>
            重新读取
          </button>
        </>
      ) : (
        <span>正在读取检查证据…</span>
      )}
    </div>
  );
}
const lampLabel = { GREEN: '正常', YELLOW: '关注', RED: '处置', GRAY: '未判' };
function Mark({ state }: { state: Lamp['state'] }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" className={'geo-mark ' + state}>
      {state === 'YELLOW' ? (
        <path d="m8 1 7 13H1Z" fill="currentColor" />
      ) : state === 'RED' ? (
        <rect x="2" y="2" width="12" height="12" fill="currentColor" />
      ) : (
        <circle
          cx="8"
          cy="8"
          r="5.8"
          fill={state === 'GRAY' ? 'none' : 'currentColor'}
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={state === 'GRAY' ? '2 2' : undefined}
        />
      )}
    </svg>
  );
}
function MoneyLine({ data, selection }: { data: Overview; selection?: GeoSelection }) {
  const m = data.money;
  return (
    <IntentLink to={urlFor(selection ?? data.site, 'impact')} className="geo-money" aria-label="查看本周询盘回报">
      <span>
        本周有效询盘<strong>{m.valid ?? <><small>待核对</small> —</>}</strong>
      </span>
      <span>
        高意向商机<strong>{m.highIntent ?? <><small>商机阶段待接入</small> —</>}</strong>
      </span>
      <span>
        已核实人工智能来源<strong>{m.ai === null ? <><small>{m.display}</small> —</> : m.display}</strong>
      </span>
    </IntentLink>
  );
}
function decisionLink(card: Decision, site: Site) {
  return card.drawer === 'registration'
    ? '/admin/studio/seo-geo?view=outcomes&site=' + site
    : urlFor(site, card.pane, card.drawer);
}
export function WorkbenchGeo({ first, site }: { first: FirstRead; site: Site }) {
  const { data, error } = first;
  const { revalidate: reload } = useRevalidator();
  return (
    <section className="geo-surface geo-l0" aria-labelledby="geo-pulse-title">
      <header className="geo-heading">
        <h2 id="geo-pulse-title">获客运行状态</h2>
        <nav aria-label="工作台站点">
          {sites.map(({ code: s, name }) => (
            <IntentLink key={s} aria-current={s === site ? 'page' : undefined} to={'?site=' + s}>
              {name}
            </IntentLink>
          ))}
        </nav>
      </header>
      {!data ? (
        <ReadState error={error} reload={reload} />
      ) : data.newer ? (
        <p>数据版本较新，请更新工作台后再核对。</p>
      ) : (
        <>
          <div className="geo-lamps">
            {data.lamps.map((l) => (
              <IntentLink key={l.id} to={urlFor(site, l.pane)}>
                <span className="geo-lamp-head">
                  <Mark state={l.state} />
                  <span className={'geo-status ' + l.state}>{lampLabel[l.state]}</span> {l.name}
                </span>
                <strong>{l.value}</strong>
                <small>{l.reason}</small>
              </IntentLink>
            ))}
          </div>
          {data.decisions.length ? (
            <div className="geo-decisions">
              {data.decisions.map((c) => (
                <article key={c.title}>
                  <h3>{c.title}</h3>
                  <p>{c.evidence}</p>
                  <IntentLink to={decisionLink(c, site)} state={{ geoDrawer: !!c.drawer }}>
                    {c.action} <span aria-hidden="true">↗</span>
                  </IntentLink>
                </article>
              ))}
            </div>
          ) : (
            <p>今日无需拍板 · {beijingStamp(data.asOf)} 核对</p>
          )}
          {data.remaining > 0 && <IntentLink to={urlFor(site, 'workshop')}>另有 {data.remaining} 项</IntentLink>}
          <MoneyLine data={data} />
        </>
      )}
    </section>
  );
}
function FlowBars({ data }: { data: Overview }) {
  const f = data.flow,
    diff = data.diff;
  return (
    <section aria-label="五维表现" className="geo-section">
      <header className="geo-heading">
        <h2>本地五维表现</h2>
        <span>
          {f.total === null
            ? '待五维齐全（缺' +
              dimensions
                .filter((d) => f.scores[d].score === null)
                .map((d) => dimensionNames[d])
                .join('、') +
              '）'
            : f.total.toFixed(1) + ' 分'}
        </span>
      </header>
      {dimensions.map((d) => {
        const m = f.scores[d];
        return (
          <div className="geo-bar" key={d}>
            <span>{dimensionNames[d]}</span>
            <div className={'geo-track' + (m.score === null ? ' missing' : '')} aria-hidden="true">
              {m.score !== null && <i style={{ width: m.score + '%' }} />}
            </div>
            <span className="geo-bar-value">
              {m.score === null ? '未判 · ' + m.reason : m.score.toFixed(1)}
              {m.score !== null && <small className="geo-fraction">{Number(m.numerator?.toFixed(3))} / {m.denominator}</small>}
            </span>
          </div>
        );
      })}
      <p className="geo-note">
        已观测 {f.observed}/{f.planned} 个回答位置 · 无品牌问题 {f.nc} 个 · 含品牌问题 {f.bc} 个
      </p>
      {diff && <details>
        <summary>两期共同样本变化 · {diff.comparable ? diff.paired + ' 份配对回答' : diff.reason}</summary>
        {diff.comparable && <>
          <p>按两期各自结束日计算，整期得分见上方。</p>
          {dimensions.map(d => <p key={d}>{dimensionNames[d]} · {diff.changes[d]
            ? diff.before[d].score!.toFixed(1) + ' → ' + diff.after[d].score!.toFixed(1) + '（' + diff.changes[d] + '）'
            : '样本或证据不足'}</p>)}
        </>}
      </details>}
      {f.scores.FI.reason === '计划样本不足' && (
        <p className="geo-note">
          请配置至少 10 个无品牌问题、5 个含品牌问题和 2 个引擎。无品牌问题中至少 5 个用于选型。
        </p>
      )}
    </section>
  );
}
const markdownOrder = (r: Rule) =>
  r.order
    ? [
        '## ' + r.title,
        '### 现象',
        r.order.symptom,
        '### 证据',
        r.order.evidence,
        '### 改法',
        r.order.repair,
        '### 验收',
        r.order.acceptance,
      ].join('\n\n')
    : '';
function Repair({ r }: { r: Rule }) {
  const [copied, setCopied] = useState('');
  if (!r.order) return null;
  return (
    <div className="geo-order">
      {(
        [
          ['现象', r.order.symptom],
          ['证据', r.order.evidence],
          ['改法', r.order.repair],
          ['验收', r.order.acceptance],
        ] as const
      ).map(([label, content]) => (
        <div key={label}>
          <strong>{label}</strong>
          {content.split('\n').length > 6 ? (
            <details>
              <summary>展开代码</summary>
              <pre>{content}</pre>
            </details>
          ) : (
            <p>{content}</p>
          )}
        </div>
      ))}
      <button
        className="geo-primary"
        onClick={() =>
          void copyText(markdownOrder(r)).then(
            () => setCopied('已复制'),
            () => setCopied('复制失败，请重新复制'),
          )
        }
      >
        复制工单（Markdown）
      </button>
      <span role="status">{copied}</span>
    </div>
  );
}
function AuditRules({ audit }: { audit: AuditView }) {
  const [params, set] = useSearchParams(),
    only = params.get('filter') === 'repair',
    open = params.get('rule');
  const change = (key: string, val: string | null) => {
    const p = new URLSearchParams(params);
    if (val) p.set(key, val);
    else p.delete(key);
    set(p, { preventScrollReset: true });
  };
  return (
    <section className="geo-section">
      <header className="geo-heading">
        <div>
          <h2>官网体检 · 18 项</h2>
          <p className="geo-note">
            {audit.targetUrl} · {beijingStamp(audit.observedAt)}
          </p>
        </div>
        <button aria-pressed={only} onClick={() => change('filter', only ? null : 'repair')}>
          只看待修
        </button>
      </header>
      {audit.groups.map(({ prefix, counts }, i) => {
        const group = audit.rules.filter((r) => r.id.startsWith(prefix));
        return (
          <details className="geo-group" key={prefix} open={counts.FAIL > 0 || group.some((r) => r.id === open)}>
            <summary>
              {['可发现性', '可理解性', '可信任性'][i]}{' '}
              <small>
                {(['FAIL', 'PASS', 'PENDING_PM', 'GRAY', 'NA'] as const)
                  .map((s) => statuses[s] + ' ' + counts[s])
                  .join(' · ')}
              </small>
            </summary>
            {group
              .filter((r) => !only || r.state === 'FAIL')
              .map((r) => (
                <div key={r.id}>
                  <button
                    className="geo-rule"
                    aria-expanded={open === r.id}
                    onClick={() => change('rule', open === r.id ? null : r.id)}
                  >
                    <span>
                      {r.id}　{r.title}
                    </span>
                    <span>{statuses[r.state]}</span>
                  </button>
                  {open === r.id && (r.order ? <Repair r={r} /> : <p className="geo-note">{r.evidence}</p>)}
                </div>
              ))}
          </details>
        );
      })}
    </section>
  );
}
function AuditHistory({ data, current, selection }: { data: Overview; current: AuditView; selection: GeoSelection }) {
  const [, set] = useSearchParams();
  const [previous, choose] = useState('');
  const options = data.audits.filter(a => a.id !== current.id && a.pageKind === current.pageKind &&
    geoPageKey(a.targetUrl) === geoPageKey(current.targetUrl) && Date.parse(a.observedAt) < Date.parse(current.observedAt));
  const prior = options.find(a => a.id === previous) ?? options[0];
  return <section className="geo-section">
    <div className="geo-form-grid">
      <label>选择体检快照<select value={current.id} onChange={e => set(p => {
        p.set('audit', e.target.value); p.delete('rule'); return p;
      })}>
        {data.audits.map(a => <option key={a.id} value={a.id}>{beijingStamp(a.observedAt)} · {a.targetUrl}</option>)}</select></label>
      {prior && <label>选择同页旧版<select value={prior.id} onChange={e => choose(e.target.value)}>
        {options.map(a => <option key={a.id} value={a.id}>{beijingStamp(a.observedAt)} · {a.contentHash.slice(0, 8)}</option>)}</select></label>}
    </div>
    {prior && <details open><summary>复检变化 · {prior.contentHash === current.contentHash ? '页面内容相同' : '页面已有修订'}</summary>
      {current.rules.every(r => r.state === prior.rules.find(p => p.id === r.id)?.state) && <p>各项状态与旧版相同。</p>}
      {current.rules.map(rule => {
        const old = prior.rules.find(r => r.id === rule.id);
        return old && old.state !== rule.state && <p key={rule.id}>{rule.id} · {rule.title} · {statuses[old.state]} → {statuses[rule.state]}</p>;
      })}
    </details>}
    <IntentLink to={urlFor({ ...selection, audit: current }, 'audit', 'audit')} state={{ geoDrawer: true }}>用同一网址复检</IntentLink>
  </section>;
}

function Results({ pane, data, selection }: { pane: GeoPane; data: Overview; selection: GeoSelection }) {
  const site = data.site,
    [params] = useSearchParams(),
    audit = params.has('audit') ? selection.audit : data.audits[0];
  const selected = selection.runId ?? data.runs[0]?.id;
  if ((pane === 'audit' || pane === 'workshop') && params.has('audit') && !audit)
    return <p role="alert">找不到所选快照，请核对站点或<IntentLink to={urlFor(selection, 'audit')}>返回体检列表</IntentLink>。</p>;
  if (pane === 'visibility')
    return (
      <>
        <RunPicker data={data} selected={selected} selection={selection} />
        <ObservationPanel key={[selected,params.get('conceptId'),params.get('engineId')].join('/')} data={data} id={selected} selection={selection} />
        <FlowBars data={data} />
        <CitationRadar site={site} id={selected} />
      </>
    );
  if (pane === 'audit')
    return (
      <>
        {audit ? <>
          <AuditHistory data={data} current={audit} selection={selection}/>
          <AuditRules audit={audit} />
        </> : <section className="geo-section">
          <h2>检查一页官网源代码</h2>
          <p>选择「体检一页」，粘贴首页或产品页后即可查看 18 项检查和修复建议。</p>
        </section>}
        <Remediation key={audit?.id} site={site} id={audit?.id} />
        <GscPanel key={'gsc-' + audit?.id} site={site} url={audit?.targetUrl} />
        <section className="geo-section">
          <h2>内容与工业视觉</h2>
          <p>核对型号、参数、真实素材来源与使用授权。</p>
          <IntentLink to={urlFor({ ...selection, audit }, 'workshop')}>
            打开证据自检
          </IntentLink>
        </section>
      </>
    );
  if (pane === 'workshop')
    return (
      <>
        <section className="geo-section">
          <h2>准备网站草案</h2>
          <div className="geo-worklinks">
            {[
              ['schema', '结构化数据'],
              ['faq', '采购问答'],
              ['llms', '机器可读导航'],
            ].map(([d, l]) => (
              <IntentLink key={d} to={urlFor(selection, pane, d)} state={{ geoDrawer: true }}>
                {l} ↗
              </IntentLink>
            ))}
          </div>
          <p className="geo-note">
            已读取 {data.facts.available} 条商业记录，其中 {data.facts.approved} 条具备本站公开批签。
          </p>
          <ProductEvidence site={site}/>
        </section>
        <RewritePanel key={params.get('draftId') + ':' + params.get('draftVersion')} site={site} />
        <section className="geo-section">
          <h2>待修工单</h2>
          {audit?.rules.some((r) => r.state === 'FAIL' || r.state === 'PENDING_PM') ? (
            audit.rules
              .filter((r) => r.state === 'FAIL' || r.state === 'PENDING_PM')
              .map((r) => (
                <IntentLink
                  className="geo-row"
                  key={r.id}
                  to={urlFor({ ...selection, audit }, 'audit') + '&rule=' + r.id}
                >
                  {r.id}　{r.title} <span>{statuses[r.state]}</span>
                </IntentLink>
              ))
          ) : (
            <p>{audit ? '最近的体检尚无确认待修项。' : '先完成一页体检，已确认的问题会列在这里。'}</p>
          )}
        </section>
      </>
    );
  return (
    <>
      <section className="geo-section">
        <header className="geo-heading">
          <h2>发布成果观察</h2>
          <strong>成熟 {data.flow.mature}/5 页</strong>
        </header>
        <p>
          {data.flow.expectedAt
            ? '预计 ' + beijingStamp(data.flow.expectedAt) + ' 满足观察期。'
            : '已核实、关联监测概念的页面，满 28 天后计入。'}
        </p>
        {data.pages.length > 0 && (
          <ul>
            {data.pages.map((p) => (
              <li key={p.url + p.publishedAt}>
                {p.url} · {p.publishedAt} · {p.verified ? '发布已核实' : '待核实登记'}
              </li>
            ))}
          </ul>
        )}
        <IntentLink to={'?view=outcomes&site=' + site}>打开发布登记</IntentLink>
      </section>
      <Channels site={site} />
      <section className="geo-section">
        <h2>本周询盘</h2>
        <p className="geo-note">
          {data.money.windowStart} 至 {data.money.windowEnd} · 北京时间
        </p>
        <MoneyLine data={data} selection={selection} />
      </section>
      <section className="geo-section">
        <h2>费用核对</h2>
        <div className="geo-actions">
          <IntentLink to={'?view=ops&site=' + site}>核对工作台调用与费用</IntentLink>
          {site === workspaceSite && <IntentLink to={urlFor(selection, pane, 'import') + '&source=credits'}>核对厂商积分</IntentLink>}
        </div>
      </section>
    </>
  );
}
export function GeoPanePage({ site, pane, first }: { site: Site; pane: GeoPane; first: FirstRead }) {
  const [params] = useSearchParams(),
    location = useLocation(),
    { data, error } = first,
    { revalidate: reload } = useRevalidator(),
    drawer = params.get('drawer');
  const audit = data?.audits.find(a => a.id === params.get('audit') && belongsToSite(a.targetUrl, site));
  const selection = { site, runId: first.runId, audit };
  return (
    <AdminPage title={paneNames[pane]}>
      <GeoNavigation active={pane} selection={selection} />
      <div className="geo-surface geo-page">
        <div className="geo-toolbar">
          <nav aria-label="查看站点">
            {sites.map(({ code: s, name }) => (
              <IntentLink key={s} to={urlFor(site === s ? selection : s, pane)} aria-current={site === s ? 'page' : undefined}>
                {name}
              </IntentLink>
            ))}
          </nav>
          {pane === 'audit' ? <IntentLink to={urlFor({ ...selection, audit: undefined }, pane, 'audit')} state={{ geoDrawer: true }}>体检一页</IntentLink>
            : <IntentLink to={urlFor(selection, pane, 'config')} state={{ geoDrawer: true }}>品牌与计划</IntentLink>}
        </div>
        {data ? (
          data.newer ? (
            <p role="status">数据版本较新，请更新工作台后再核对。</p>
          ) : (
            <>
              {selection.runId && pane !== 'visibility' && <p className="geo-note">监测期截止 {beijingStamp(data.asOf)} · <IntentLink to={urlFor({ site, audit: selection.audit }, pane)}>查看当前证据</IntentLink></p>}
              {selection.audit && pane !== 'audit' && <p className="geo-note">所选体检页 · <IntentLink to={urlFor(selection, 'audit')}>{selection.audit.targetUrl}</IntentLink></p>}
              <Results key={site} pane={pane} data={data} selection={selection} />
              <EvidencePanel key={params.toString()} data={data} pane={pane} selection={selection}/>
            </>
          )
        ) : (
          <ReadState error={error} reload={reload} />
        )}
        {drawer && (
          <GeoDrawer
            key={[site, drawer, selection.audit?.id, params.get('targetUrl')].join(':')}
            drawer={drawer}
            selection={selection}
            data={data}
            reload={reload}
            fromLink={!!location.state?.geoDrawer}
          />
        )}
      </div>
    </AdminPage>
  );
}
