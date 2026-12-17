import { useEffect, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { beijingStamp } from '@aihot/contracts/time';
import {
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
import { copyText } from '../../lib/clipboard';
import { AdminPage } from './ui';
import { GeoDrawer } from './geo-v4-drawer';
import { Channels, CitationRadar, GscPanel, Remediation, RewritePanel } from './geo-v5-panels';
import './geo-v4.css';

export const panes = { discover: 'visibility', preflight: 'audit', ops: 'workshop', outcomes: 'impact' } as const;
const viewNames = { discover: '找机会', preflight: '上线前把关', ops: '运营维护', outcomes: '成效回流' };
const viewFor = { visibility: 'discover', audit: 'preflight', workshop: 'ops', impact: 'outcomes' } as const;
export const paneNames = { visibility: '可见度洞察', audit: '官网体检', workshop: '内容工坊', impact: '回报观察' };
export const siteNames = { global: '全球站', us: '美国站', eu: '欧洲站' };
const dimensionNames: Record<Dimension, string> = {
  FI: '自然提及',
  LO: '选型推荐',
  OV: '引用质量',
  WS: '官网就绪',
  SI: '发布成果',
};
export const statuses = { PASS: '通过', FAIL: '待修', PENDING_PM: '待批签', GRAY: '未判', NA: '不适用' };
export const urlFor = (site: Site, pane: GeoPane, drawer?: string) =>
  '/admin/studio/seo-geo?' + new URLSearchParams({ view: viewFor[pane], pane, site, ...(drawer ? { drawer } : {}) });
const quickLinks = [
  { label: '体检一页', pane: 'audit', drawer: 'audit' },
  { label: '导入监测', pane: 'visibility', drawer: 'import' },
  { label: '生成 llms.txt', pane: 'workshop', drawer: 'llms' },
  { label: '对比上期', pane: 'visibility', drawer: 'compare' },
] as const;
export function PaneSwitch({
  view,
  site,
  active = false,
}: {
  view: keyof typeof panes;
  site?: Site;
  active?: boolean;
}) {
  const [current] = useSearchParams(),
    requested = current.get('site');
  site ??= requested === 'us' || requested === 'eu' ? requested : 'global';
  const pane = panes[view];
  return (
    <nav aria-label="工作视图切换" className="geo-switch">
      <IntentLink to={'?view=' + view + '&site=' + site} aria-current={!active ? 'page' : undefined}>
        {viewNames[view]}
      </IntentLink>
      <IntentLink to={urlFor(site, pane)} aria-current={active ? 'page' : undefined}>
        {paneNames[pane]}
      </IntentLink>
    </nav>
  );
}
export async function readGeo<T>(site: Site, path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch('/api/admin/studio/seo-geo/v4/' + site + path, {
    credentials: 'same-origin',
    headers: { accept: 'application/json' },
    signal,
  });
  if (!r.ok) throw Error('证据读取失败，请重试');
  return r.json();
}
type FirstRead = { data?: Overview; error?: string };
function useOverview(site: Site, first: FirstRead) {
  const [version, setVersion] = useState(0),
    [value, setValue] = useState<{ site: Site; data?: Overview; error?: string }>();
  useEffect(() => {
    if (!version) return;
    const c = new AbortController();
    setValue(undefined);
    readGeo<Overview>(site, '/overview', c.signal).then(
      (data) => {
        if (!c.signal.aborted) setValue({ site, data });
      },
      () => {
        if (!c.signal.aborted) setValue({ site, error: '证据读取失败' });
      },
    );
    return () => c.abort();
  }, [site, version]);
  const result = version && value?.site === site ? value : first;
  return { data: result.data, error: result.error, reload: () => setVersion((v) => v + 1) };
}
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
function MoneyLine({ data }: { data: Overview }) {
  const m = data.money;
  return (
    <IntentLink to={urlFor(data.site, 'impact')} className="geo-money" aria-label="查看本周询盘回报">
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
export function WorkbenchGeo({ first }: { first: FirstRead }) {
  const [params] = useSearchParams(),
    site = params.get('site') === 'eu' ? 'eu' : params.get('site') === 'us' ? 'us' : 'global';
  const { data, error, reload } = useOverview(site, first);
  return (
    <section className="geo-surface geo-l0" aria-labelledby="geo-pulse-title">
      <header className="geo-heading">
        <h2 id="geo-pulse-title">获客运行状态</h2>
        <nav aria-label="工作台站点">
          {Object.entries(siteNames).map(([s, label]) => (
            <IntentLink key={s} aria-current={s === site ? 'page' : undefined} to={'?site=' + s}>
              {label}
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
        <h2>五维表现</h2>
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
        const m = f.scores[d],
          base = diff?.before[d].score,
          delta = diff?.changes[d];
        return (
          <div className="geo-bar" key={d}>
            <span>{dimensionNames[d]}</span>
            <div className={'geo-track' + (m.score === null ? ' missing' : '')} aria-hidden="true">
              {m.score !== null && <i style={{ width: m.score + '%' }} />}
              {base != null && <b style={{ left: base + '%' }} />}
            </div>
            <span className="geo-bar-value">
              {m.score === null ? '未判 · ' + m.reason : m.score.toFixed(1) + (delta ? ' · ' + delta : '')}
            </span>
          </div>
        );
      })}
      <p className="geo-note">
        已观测 {f.observed}/{f.planned} 个回答位置 · 无品牌问题 {f.nc} 个 · 含品牌问题 {f.bc} 个
      </p>
      {f.scores.FI.reason === '计划样本不足' && (
        <p className="geo-note">
          请配置至少 10 个无品牌问题、5 个含品牌问题和 2 个引擎。无品牌问题中至少 5 个用于选型。
        </p>
      )}
    </section>
  );
}
export const markdownOrder = (r: Rule) =>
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
function Results({ pane, data }: { pane: GeoPane; data: Overview }) {
  const site = data.site,
    [params] = useSearchParams(),
    audit = data.audits.find((a) => a.id === params.get('audit')) ?? data.audits[0];
  const group = params.get('by') ?? '引擎';
  if (pane === 'visibility')
    return (
      <>
        <FlowBars data={data} />
        <CitationRadar data={data} />
        <section className="geo-section">
          <header className="geo-heading">
            <h2>回答与引用</h2>
            <nav aria-label="回答分组">
              {['引擎', '主题', '引用来源', '问题类型'].map((g) => (
                <IntentLink
                  key={g}
                  to={urlFor(site, pane) + '&by=' + encodeURIComponent(g)}
                  aria-current={group === g ? 'page' : undefined}
                >
                  {g}
                </IntentLink>
              ))}
            </nav>
          </header>
          {data.breakdown.some((r) => r.group === group) ? (
            <table>
              <caption>{group}观测明细</caption>
              <thead>
                <tr>
                  <th>名称</th>
                  <th>已观测</th>
                  <th>提及</th>
                </tr>
              </thead>
              <tbody>
                {data.breakdown
                  .filter((r) => r.group === group)
                  .slice(0, 5)
                  .map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td>{r.observed}</td>
                      <td>{r.mentions}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          ) : (
            <p>导入含原始回答的监测记录后，可查看{group}明细。</p>
          )}
          {data.flow.risks.length > 0 && <p>已确认冲突 · {data.flow.risks.join('、')}</p>}
          {data.flow.pending.length > 0 && <p>待批签 · {data.flow.pending.join('、')}</p>}
          <IntentLink to={urlFor(site, pane, 'compare')} state={{ geoDrawer: true }}>
            查看两期对比
          </IntentLink>
        </section>
      </>
    );
  if (pane === 'audit')
    return (
      <>
        <GscPanel key={'gsc-' + audit?.id} site={site} url={audit?.targetUrl} />
        <Remediation key={audit?.id} site={site} id={audit?.id} />
        {audit ? (
          <AuditRules audit={audit} />
        ) : (
          <section className="geo-section">
            <h2>检查一页官网源代码</h2>
            <p>粘贴首页或产品页后，可查看 18 项检查与逐项修复工单。</p>
            <IntentLink to={urlFor(site, pane, 'audit')} state={{ geoDrawer: true }}>
              体检一页
            </IntentLink>
          </section>
        )}
        <section className="geo-section">
          <h2>内容与工业视觉</h2>
          <p>核对型号、参数、真实素材来源与使用授权。</p>
          <IntentLink to={urlFor(site, pane, 'rewrite')} state={{ geoDrawer: true }}>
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
              ['rewrite', '改写对照'],
            ].map(([d, l]) => (
              <IntentLink key={d} to={urlFor(site, pane, d)} state={{ geoDrawer: true }}>
                {l} ↗
              </IntentLink>
            ))}
          </div>
          <p className="geo-note">
            已读取 {data.facts.available} 条商业记录，其中 {data.facts.approved} 条具备本站公开批签。
          </p>
        </section>
        <RewritePanel site={site} />
        <section className="geo-section">
          <h2>待修工单</h2>
          {audit?.rules.some((r) => r.state === 'FAIL' || r.state === 'PENDING_PM') ? (
            audit.rules
              .filter((r) => r.state === 'FAIL' || r.state === 'PENDING_PM')
              .map((r) => (
                <IntentLink
                  className="geo-row"
                  key={r.id}
                  to={urlFor(site, 'audit') + '&audit=' + audit.id + '&rule=' + r.id}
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
        <MoneyLine data={data} />
      </section>
    </>
  );
}
export function GeoPanePage({ site, pane, first }: { site: Site; pane: GeoPane; first: FirstRead }) {
  const [params] = useSearchParams(),
    location = useLocation(),
    { data, error, reload } = useOverview(site, first),
    drawer = params.get('drawer');
  return (
    <AdminPage title={paneNames[pane]} actions={<PaneSwitch view={viewFor[pane]} site={site} active />}>
      <div className="geo-surface geo-page">
        <div className="geo-toolbar">
          <nav aria-label="查看站点">
            {(Object.keys(siteNames) as Site[]).map((s) => (
              <IntentLink key={s} to={urlFor(s, pane)} aria-current={site === s ? 'page' : undefined}>
                {siteNames[s]}
              </IntentLink>
            ))}
          </nav>
          <IntentLink to={urlFor(site, pane, 'config')} state={{ geoDrawer: true }}>
            站点 GEO 配置
          </IntentLink>
        </div>
        <nav className="geo-quick" aria-label="快捷操作">
          {quickLinks.map((q) => (
            <IntentLink key={q.label} to={urlFor(site, q.pane, q.drawer)} state={{ geoDrawer: true }}>
              {q.label}
            </IntentLink>
          ))}
        </nav>
        {data ? (
          data.newer ? (
            <p role="status">数据版本较新，请更新工作台后再核对。</p>
          ) : (
            <Results key={site} pane={pane} data={data} />
          )
        ) : (
          <ReadState error={error} reload={reload} />
        )}
        {drawer && (
          <GeoDrawer
            key={site + ':' + drawer}
            drawer={drawer}
            pane={pane}
            site={site}
            data={data}
            reload={reload}
            fromLink={!!location.state?.geoDrawer}
          />
        )}
      </div>
    </AdminPage>
  );
}
