import { geo } from '@aihot/industry/taxonomy';
import { TenderNoticePanel } from '../../features/admin/tender-notice-panel';
import { SITE } from '@aihot/site';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { CustomerAssets } from '../../features/admin/customer-assets';
import { useState, type ReactNode } from 'react';
import { ArrowUpRight, Cable } from 'lucide-react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import {
  CHIPSHOW_STRATEGIC_LANES, SEO_GEO_RUBRIC, type DraftPreflightSources, type CostBucket, type DraftAudit, type GscRow,
  type OrphanReceiptCategory, type SearchBatch, type SeedCounts, type ScopedSeoGeoBoard, type SeoGeoBoardResponse, type SignalKind,
  type SignalRow, type StrategicLaneKey,
} from '@aihot/contracts/studio-seo-geo';
import { useOperatorMode } from '../../features/admin/operator-mode';
import { OPERATOR_STATUS_COPY } from '../../features/admin/operator-status-copy';
import { WorkflowStepper } from '../../features/admin/workflow-stepper';
import { BuyerPersonaPreflightCard, CommercialKnowledgePanel } from '../../features/admin/geo-persona-ssr-card';
import { GeoConversionKitCard } from '../../features/admin/geo-conversion-kit-card';
import { GeoOutcomesPanel } from '../../features/admin/geo-outcomes-panel';
import { InterlockPreflightPanel } from '../../features/admin/interlock-preflight-panel';
import type { Route } from './+types/studio-seo-geo';
import { geoToolUrl, paneNames, selectedGeoSite } from '../../lib/geo';
import { GeoPanePage, GeoNavigation } from '../../features/admin/geo-v4-views';
import { loadGeoOverview } from '../../lib/geo-v4.server';
import { adminGet } from '../../lib/admin.server';
import { useAdminAction } from '../../features/admin/action';
import { AdminPage, Badge, Button, ButtonLink, Card, CopyActionButton, DataTable, Time } from '../../features/admin/ui';

const { l3ParameterSlots, crmBaseline } = ACTIVE_PACK.slot2Strategy;
const endpoint = '/api/admin/studio/seo-geo', imports = '/api/admin/studio/search-signals';
const planning = '/admin/studio/planning';
const disclosure = 'operator-disclosure mt-3 rounded-control bg-bg-sunk px-3 py-2 text-xs leading-6';
const linkStyle = 'text-accent-ink underline underline-offset-2';
type Command = ReturnType<typeof useAdminAction>;
export const meta = () => [{ title: `SEO 与 GEO 增长作战台 · ${SITE.name}` }];
export async function loader({ request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const tab = params.get('view'), period = params.get('window');
  const view = tab === 'preflight' || tab === 'ops' || tab === 'outcomes' ? tab : 'discover';
  const pane = params.get('pane');
  const site = selectedGeoSite(params);
  if (!site) return {view:'unconfigured'} as const;
  if (pane && Object.hasOwn(paneNames, pane)) {
    return {view:'v4',pane:pane as keyof typeof paneNames,site,first:await loadGeoOverview(request,site,params.get('runId'))} as const;
  }
  const window = period === '7d' || period === 'all' ? period : '30d';
  const query = new URLSearchParams({view, window});
  const draftId = params.get('draftId');
  if (view === 'preflight' && draftId) query.set('draftId', draftId);
  if (view === 'outcomes') {
    for (const key of ['origin','site','canonicalUrl','windowStart','windowEnd']) {
      const value = params.get(key);
      if (value) query.set(key,value);
    }
  }
  const board = await adminGet<ScopedSeoGeoBoard & { draftSources?: DraftPreflightSources | null }>(request, endpoint+'?'+query);
  const {demand, questions, recommendations, drafts, social} = board;
  const funnel = {demand, questions, recommendations, drafts, social};
  if (board.view === 'preflight') {
    const {
      draftAudits, geoPersonas, geoPersonasCustomized, draftOptions, selectedDraftPersonaInput, personaJudgments,
      conversionReadiness, llmsTxtEntry, cadConversionCalloutEn, d6ComplianceSummary,
      projectMaterialCheck, preBidChecklistEn, rfiClarificationBlockEn,
    } = board;
    return {
      view: board.view, funnel, draftAudits, draftSources: board.draftSources ?? null,
      personas: {geoPersonas, geoPersonasCustomized, draftOptions, selectedDraftPersonaInput, personaJudgments},
      conversionKit: {conversionReadiness, llmsTxtEntry, cadConversionCalloutEn, d6ComplianceSummary,
        projectMaterialCheck, preBidChecklistEn, rfiClarificationBlockEn},
      rubric: SEO_GEO_RUBRIC,
    } as const;
  }
  if (board.view === 'outcomes') {
    const outcomesPanel = board.outcomesPanel;
    if (!outcomesPanel || !Array.isArray(outcomesPanel.outcomes)) {
      throw new Response('SEO/GEO outcomes board response is missing outcomesPanel.', { status: 502 });
    }
    const selected = board.draftOptions?.find(d => d.draftId === draftId);
    const version = params.has('draftVersion') ? Number(params.get('draftVersion')) : selected?.version;
    const unpublished = selected && version && Number.isSafeInteger(version) && version > 0 && version <= selected.version
      && !outcomesPanel.outcomes.some(o => o.draftId === draftId && o.draftVersion === version) ? {titleEn:selected.titleEn, version} : null;
    return { view: board.view, funnel, outcomesPanel, draftOptions: board.draftOptions ?? [], unpublished } as const;
  }
  if (board.view === 'ops') {
    const {gscBatches, semrushBatches, connectors, baselineSeedPresent, receiptLedger} = board;
    const occupied = questions.totalQuestions > 0 || recommendations.pendingCount + recommendations.adoptedCount + recommendations.rejectedCount + recommendations.manualTotalCount > 0
      || connectors.some(c => c.importedRows > 0);
    return {view: board.view, funnel, connectors, baselineSeedPresent, occupied, window, gscBatches, semrushBatches, receiptLedger} as const;
  }
  return { view: 'discover' as const, funnel, gscPanel: board.gscPanel, semrushPanel: board.semrushPanel, laneNames: Object.fromEntries(CHIPSHOW_STRATEGIC_LANES.map(l => [l.key,l.shortLabel])) };
}

type PageData = Exclude<Route.ComponentProps['loaderData'], { view: 'unconfigured' }>;
function Funnel({board}: {board: NonNullable<PageData['funnel']>}) {
  const expert = useOperatorMode() === 'expert';
  const {demand, questions, recommendations: r, drafts, social} = board;
  const stages: {title: string; value: string; detail: ReactNode; to: string}[] = [
    {title: '脱敏需求线索', value: `${demand.recordCount} 条提及`, detail: `${demand.roleCount} 类买家角色 · ${demand.groupCount} 组画像`, to: planning+'?tab=profiles'},
    {title: 'GEO 买家问题地图', value: `${questions.activeQuestions} 题启用`, detail: <>已绑旧页 {questions.boundExistingUrlCount} · <span className={questions.geoGapCount ? 'text-hot' : ''}>空白 GEO 缺口 {questions.geoGapCount}</span></>, to: planning+'?tab=questions'},
    {title: '周度选题推荐卡', value: `待处理 ${r.pendingCount}/${r.weeklyLimit ?? '未设(5–15)'}`, detail: `旧页升级机会 ${r.updateOpportunityCount}（完成 ${r.updatesCompletedCount}） · 采纳率 ${r.adoptionRate === null ? 'UNKNOWN' : Math.round(r.adoptionRate*100)+'%'}`, to: planning+'?tab=recommendations'},
    {title: '英文采编稿', value: `${drafts.approvedCount} 篇已批准`, detail: `待编 ${drafts.draftCount} · 待审 ${drafts.inReviewCount} · WP 影子草稿 ${drafts.wordpressShadowDeliveredCount}`, to: '/admin/studio?tab=drafts'},
    {title: '海外社媒派生', value: `${social.totalCount} 条帖文`, detail: `LinkedIn ${social.linkedinCount} · Facebook ${social.facebookCount} · 已批 ${social.approvedCount}`, to: '/admin/studio/social'},
  ];
  return <section aria-label="采编增长漏斗" className="seo-funnel">
    {stages.map(s => <Link to={s.to} key={s.to}><h2>{s.title}</h2><strong>{s.value}</strong><ArrowUpRight aria-hidden="true"/>
      {expert && <small>{s.detail}</small>}
    </Link>)}
  </section>;
}

function Connectors({data, command}: {data: Extract<PageData, {view: 'ops'}>; command: Command}) {
  const [counts, setCounts] = useState<SeedCounts>();
  async function seed() {
    const result = await command.run<SeedCounts>('POST', endpoint+'/seed-baseline');
    if (result) setCounts(result);
  }
  return <section aria-label="数据连接与导入" className="rounded-panel bg-surface px-4 py-3 ring-1 ring-line">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-sm font-semibold">数据连接与导入</h2>
      {geo.baseline && (data.baselineSeedPresent
        ? <Button size="sm" busy={command.busy} onClick={async () => {
          if (await command.run('POST', endpoint+'/withdraw-baseline', undefined, {success:'调研基线样本已撤回'})) setCounts(undefined);
        }}>撤回调研基线样本</Button>
        : <Button tone="primary" size="sm" busy={command.busy} disabled={data.occupied} onClick={seed}
          title={data.occupied ? '已有业务数据时禁用空库演练样本，请直接导入真实 CSV' : undefined}>载入 {ACTIVE_PACK.brandName} 调研基线样本（空库演练）</Button>)}
    </div>
    <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{data.connectors.map(c => <div key={c.id}>
      <p className="mb-1 text-sm">{c.label}</p><Badge tone={c.state === 'pending_auth' ? 'warn' : 'info'}><span className="text-ink">{c.badgeText}</span></Badge>
      {(c.id === 'gsc_api' || c.id === 'semrush_csv') && <p className="mt-1 text-xs text-ink-3">CSV 已导入 {c.importedBatches} 批 · {c.importedRows} 条</p>}
    </div>)}</div>
    {counts && <p role="status" className="studio-status-enter num mt-3 text-sm text-ok-ink">基线载入完成 · 新增询盘 {counts.inquiry}、GSC {counts.gsc}、Semrush {counts.semrush}、问题 {counts.questions}、选题卡 {counts.recommendations} · 复用 {counts.reused} 条</p>}
  </section>;
}

function ImportDrawer({kind, batches, command}: {kind: SignalKind; batches: SearchBatch[]; command: Command}) {
  const [csv, setCsv] = useState('');
  const expert = useOperatorMode() === 'expert';
  const name = kind === 'gsc' ? 'GSC' : 'Semrush';
  return <details open={expert} className={disclosure}><summary className="cursor-pointer font-medium">
    导入 {name} {kind === 'gsc' ? '查询' : '竞争'}快照 CSV / 撤回批次（展开）</summary>
    <div className="mt-3 grid gap-2">
      <a href={imports+'/template/'+kind} download className={linkStyle}>下载 {name} CSV 模板</a>
      <label>读取本地 CSV <input type="file" accept=".csv,text/csv" className="block w-full" onChange={async e => {
        const file = e.currentTarget.files?.[0];
        if (file) setCsv(await file.text());
      }}/></label>
      <label>粘贴或检查 {name} CSV<textarea value={csv} onChange={e => setCsv(e.target.value)} rows={4}
        className="block w-full rounded-control border border-control-border bg-surface p-2 font-mono text-ink"/></label>
      <div><Button size="sm" disabled={!csv.trim() || command.busy} onClick={async () => {
        const result = await command.run('POST', imports+'/import', {kind,csv}, {success: name+' 快照已导入'});
        if (result) setCsv('');
      }}>检查并导入 {name} CSV</Button></div>
    </div>
    {batches.map(b => <div key={b.id} className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2">
      <span className="break-all">{b.id} · {b.row_count} 行 · <Time at={b.created_at}/></span>
      <Button size="sm" disabled={command.busy} onClick={() => command.run('DELETE', imports+'/batches/'+encodeURIComponent(b.id), undefined, {success: '批次已撤回'})}>撤回本批</Button>
    </div>)}
  </details>;
}

function SignalActions({row, kind, command}: {row: SignalRow; kind: SignalKind; command: Command}) {
  const navigate = useNavigate();
  const pitch = (id: string) => '/admin/studio/pitch?'+new URLSearchParams({question_id:id});
  async function promote(goToPitch: boolean) {
    const result = await command.run<{question_id:string}>('POST', endpoint+'/promote-signal', {signal_id: row.id},
      {label: 'promote-'+row.id, success: '买家问题已就绪', revalidate: !goToPitch});
    if (result && goToPitch) navigate(pitch(result.question_id));
  }
  const upgrade = kind === 'gsc' && row.ownership === 'own';
  const expert = useOperatorMode() === 'expert';
  return <div className="min-w-28 space-y-1.5 max-sm:w-full max-sm:min-w-0">
    {row.matchedRecommendationId ? <ButtonLink size="sm" to={planning+'#recommendation-'+row.matchedRecommendationId}>查看选题卡 →</ButtonLink>
      : <Button tone="primary" size="sm" className="max-sm:w-full" disabled={command.busy} onClick={() => command.run('POST', endpoint+'/create-upgrade-card', {signal_id:row.id},
          {label:'card-'+row.id,success:'选题卡已就绪'})}>{upgrade ? '发起旧页升级' : '转成选题'}</Button>}
    <details className="operator-disclosure" open={expert}><summary>其他采编动作</summary>
      <div className="mt-2 grid justify-items-start gap-2">
        {row.matchedQuestionId ? <Link className={linkStyle} to={planning+'?tab=questions'}>已入问题地图 ✓</Link>
          : <Button size="sm" disabled={command.busy} onClick={() => promote(false)}>转入买家问题地图</Button>}
        {row.matchedQuestionId ? <ButtonLink size="sm" to={pitch(row.matchedQuestionId)}>去命题备料</ButtonLink>
          : <Button size="sm" disabled={command.busy} onClick={() => promote(true)}>去命题备料</Button>}
      </div>
    </details>
  </div>;
}
function PageCell({row, gap}: {row: SignalRow; gap?: boolean}) {
  const label = row.ownership === 'own' ? `${ACTIVE_PACK.brandName} 自有页` : row.ownership === 'unknown' ? '归属未知'
    : gap ? '竞品占优缺口 · 仅作线索不评价同行' : '外部页面';
  return <><p>{label}</p><a href={row.page} rel="noreferrer" target="_blank" className={'mt-1 block break-all text-xs '+linkStyle}>{row.page}</a></>;
}
function Filter({active, children, onClick}: {active: boolean; children: ReactNode; onClick: () => void}) {
  return <button type="button" aria-pressed={active} onClick={onClick} className={'touch-manipulation rounded-full px-3 py-1.5 text-xs font-medium transition-transform duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 '+(active ? 'bg-ink text-bg' : 'bg-bg-sunk text-ink-2 hover:bg-bg-muted')}>{children}</button>;
}
const opportunityLabels = {striking_distance:'冲刺进前3机会', low_ctr:'高展示低点击', defend_top3:'守住前3', deep_rank:'跟踪排名'};
function GscPanel({panel, command, laneNames}: {panel: SeoGeoBoardResponse['gscPanel']; command: Command; laneNames: Record<string,string>}) {
  const [params] = useSearchParams();
  const importsUrl = geoToolUrl(params, 'ops');
  const [filter, setFilter] = useState('全部');
  const rows = panel.rows.filter(r => filter === '全部' || (filter === '高展示低点击' ? r.lowCtrHighImpression : r.opportunityKind === 'striking_distance'));
  return <Card title="GSC 实测冲刺词" right={<Badge tone="ok"><span className="text-ok-ink">GSC 实测查询 · 独立口径</span></Badge>}>
    <p className="num text-sm leading-6">实测词条 {panel.totalRows} · 冲刺前3机会 (#4–#20) {panel.strikingDistanceCount} · 高展示低点击 {panel.lowCtrHighImpressionCount} · 最新数据期 {panel.latestPeriod ?? 'UNKNOWN'}</p>
    <div className="my-3 flex flex-wrap gap-2">{['全部','冲刺前3 (#4–#20)','高展示低点击'].map(f =>
      <Filter key={f} active={f === filter} onClick={() => setFilter(f)}>{f}</Filter>)}</div>
    <DataTable<GscRow> mobileStack rows={rows} rowKey={r => r.id} empty={panel.totalRows === 0
      ? <span className="inline-block text-sm leading-6 text-ink-2">{OPERATOR_STATUS_COPY.gscEmptyPrefix}<Link className={'font-medium ' + linkStyle} to={importsUrl}>{OPERATOR_STATUS_COPY.gscEmptyLinkLabel}</Link></span>
      : '当前筛选下没有 GSC 实测查询。'} columns={[
      {key:'query',label:'查询与机会',render:r => <><strong>{r.query}</strong><p className="mt-1"><Badge>{laneNames[r.lane]}</Badge></p>
        <p className="mt-1 text-xs text-accent-ink">{opportunityLabels[r.opportunityKind]}{r.lowCtrHighImpression && r.opportunityKind !== 'low_ctr' && ' · 高展示低点击'}</p></>},
      {key:'page',label:'页面',render:r => <PageCell row={r}/>},
      {key:'metrics',label:'实测指标',render:r => <div className="num min-w-24">排名 #{r.position}<br/>展示 {r.impressions ?? 'UNKNOWN'} · 点击 {r.clicks ?? 'UNKNOWN'}<br/>CTR {r.ctr === null ? 'UNKNOWN' : (r.ctr*100).toFixed(1)+'%'}</div>},
      {key:'period',label:'数据期',render:r => r.period ?? 'UNKNOWN'},
      {key:'actions',label:'采编操作',render:r => <SignalActions row={r} kind="gsc" command={command}/>},
    ]}/>
    {!panel.totalRows && <Link className={'inline-block text-sm '+linkStyle} to={importsUrl}>去导入最新 GSC/Semrush CSV →</Link>}
  </Card>;
}

function SemrushPanel({panel, command, laneNames}: {panel: SeoGeoBoardResponse['semrushPanel']; command: Command; laneNames: Record<string,string>}) {
  const [lane, setLane] = useState<StrategicLaneKey | null>(null);
  return <Card title="Semrush 四赛道竞争缺口" right={<Badge tone="warn"><span className="whitespace-normal text-amber-ink">Semrush 地区快照 · 估算</span></Badge>}>
    <div className="mb-3 flex flex-wrap items-center gap-3 text-sm">
      <Filter active={lane === null} onClick={() => setLane(null)}>全部赛道</Filter>
      <p className="num">快照词条 {panel.totalRows} · 竞争缺口 {panel.competitorGapCount} · 最新数据期 {panel.latestPeriod ?? 'UNKNOWN'}</p>
    </div>
    <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{panel.lanes.map(l =>
      <button key={l.key} type="button" aria-pressed={lane === l.key} onClick={() => setLane(l.key === lane ? null : l.key)}
        className={'studio-interactive-card flex flex-col gap-2 rounded-card border p-3 text-left '+(lane === l.key ? 'border-ink bg-ink text-bg' : 'border-line bg-surface text-ink')}>
        <strong className="text-sm">{l.label}</strong>
        <span className="num text-xs">自有估算词 {l.ownSignalCount} · 竞品占优缺口 {l.competitorGapCount}<br/>问题地图 {l.totalQuestionCount} 题（空白缺口 {l.blankGapQuestionCount}）</span>
        <span className={'text-xs leading-5 '+(lane === l.key ? 'text-bg' : 'text-ink-3')}>{l.strategy}</span>
      </button>)}</div>
    <DataTable mobileStack rows={panel.rows.filter(r => !lane || r.lane === lane)} rowKey={r => r.id} empty="当前赛道没有 Semrush 地区快照。" columns={[
      {key:'query',label:'关键词与赛道',render:r => <><strong>{r.query}</strong><p className="mt-1"><Badge>{laneNames[r.lane]}</Badge></p></>},
      {key:'page',label:'页面与归属',render:r => <PageCell row={r} gap={r.competitorGap}/>},
      {key:'metrics',label:'地区快照估算',render:r => <div className="num">排名 #{r.position}<br/>估算月搜索量 {r.volume ?? 'UNKNOWN'}</div>},
      {key:'period',label:'数据期',render:r => r.period ?? 'UNKNOWN'},
      {key:'actions',label:'采编操作',render:r => <SignalActions row={r} kind="semrush" command={command}/>},
    ]}/>
  </Card>;
}

function Diagnostics({d}: {d: DraftAudit}) {
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'error'; tick: number } | null>(null);
  const expert = useOperatorMode() === 'expert';
  const jsonLdText = d.schemaCopyable ? JSON.stringify(d.jsonLd, null, 2) : '';
  return <div className="min-w-36 max-sm:min-w-0">
    <p>{d.actionItems[0] ?? '五项结构检查均已通过。'}</p>
    <div className="mt-1.5 flex flex-wrap items-center gap-2">
      <CopyActionButton
        text={jsonLdText}
        label="复制本稿 JSON-LD"
        onCopied={() => setFeedback(prev => ({ text: '已复制本稿 JSON-LD ✓', tone: 'ok', tick: (prev?.tick ?? 0) + 1 }))}
        onError={() => setFeedback(prev => ({ text: '复制失败，可展开并手动复制。', tone: 'error', tick: (prev?.tick ?? 0) + 1 }))}
      />
      {feedback && (
        <span
          key={feedback.tick}
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className={`${feedback.tone === 'error' ? 'studio-alert-enter text-hot' : 'studio-status-enter text-ok-ink'} text-xs`}
        >
          {feedback.text}
        </span>
      )}
    </div>
    <details open={expert} className={disclosure}><summary className="cursor-pointer">展开 JSON-LD 与逐项诊断</summary>
      <p className="num">首段 {d.leadWordCount} 个英文词</p>
      <ul className="list-inside list-disc">{d.actionItems.map(item => <li key={item}>{item}</li>)}</ul>
      {d.schemaCopyable ? <pre className="mt-2 max-w-prose whitespace-pre-wrap break-all">{jsonLdText}</pre>
        : <p role="alert" className="studio-alert-enter text-hot">清理中文字符或跨品牌字样后即可复制 JSON-LD。</p>}
    </details>
  </div>;
}
function AuditTable({rows, selected, rubric, evidenceGap}: {rows: DraftAudit[]; selected?: DraftAudit; evidenceGap?: string; rubric: typeof SEO_GEO_RUBRIC}) {
  const current = selected ?? rows[0];
  const other = rows.filter(row => row !== current);
  const table = (audits: DraftAudit[]) => <DataTable mobileStack rows={audits} rowKey={d => d.draftId} empty="暂无待预检的英文稿。" columns={[
      {key:'draft',label:'英文稿与版本',render:d => <><strong lang="en">{d.titleEn}</strong><p>{d.titleZh}</p>
        <Badge>{{draft:'待编辑',in_review:'待审稿',approved:'已批准'}[d.status]}</Badge> <span className="num">v{d.version}</span> · <Time at={d.updatedAt}/>
        <Link className={'block '+linkStyle} to={'/admin/studio/drafts/'+encodeURIComponent(d.draftId)}>打开审稿台修复 →</Link></>},
      {key:'score',label:'总分',render:d => <Badge tone={d.total >= 80 ? 'ok' : d.total >= 60 ? 'warn' : 'bad'}><span className="num text-ink">{d.total}/100</span></Badge>},
      {key:'breakdown',label:'分项得分',render:d => <div className="flex flex-wrap gap-1">{rubric.map(r => <Badge key={r.key}><span className="num">{r.shortLabel} {d[r.key]}/{r.max}</span></Badge>)}</div>},
      {key:'fix',label:'修复与导出',render:d => <Diagnostics key={d.draftId+'-'+d.version} d={d}/>},
    ]}/>;
  return <Card title="结构就绪度（0–100）" className="seo-audits">
    {current ? <div className="draft-readiness">
      <div className="draft-readiness-score num"><strong>{current.total}</strong><span>/100</span></div>
      <div className="min-w-0">
        <p className="font-semibold">{current.titleZh || current.titleEn}</p>
        <p className="text-xs text-ink-3"><span lang="en">{current.titleEn}</span> · 第 {current.version} 版 · {{draft:'待编辑',in_review:'待审稿',approved:'已批准'}[current.status]} · <Time at={current.updatedAt}/></p>
        <div className="mt-2 flex flex-wrap gap-1">{rubric.map(r => <Badge key={r.key}><span className="num">{r.shortLabel} {current[r.key]}/{r.max}</span></Badge>)}</div>
      </div>
      <div className="min-w-0 text-sm">
        {evidenceGap && <p className="mb-1 font-medium text-amber-ink">优先补证 · {evidenceGap}</p>}
        <Diagnostics key={current.draftId + '-' + current.version} d={current}/>
        <Link className={linkStyle} to={'/admin/studio/drafts/' + encodeURIComponent(current.draftId)}>打开审稿台核对 →</Link>
      </div>
    </div> : <p>暂无待预检的英文稿。</p>}
    <div className="draft-audit-details">
    {other.length > 0 && <details className={disclosure}><summary>查看其余 {other.length} 篇稿件</summary>{table(other)}</details>}
    <details className={disclosure}><summary className="cursor-pointer">查看 100 分制结构评分细则（25+25+20+20+10）</summary>
      <dl className="mt-2 space-y-2">{rubric.map(r => <div key={r.key}><dt className="num font-semibold">{r.label} · {r.max} 分</dt><dd>{r.rule}</dd></div>)}</dl>
    </details>
    </div>
  </Card>;
}

const categories: Record<OrphanReceiptCategory,string> = {zero_draft_task:'零稿件任务', blocked_task:'已拦截任务', unlinked_pitch:'未建任务备料', unlinked_other:'其他未挂接'};
const costLabels = {none:'无调用', actual_only:'实计金额', includes_estimate:'含估算金额', unspecified_basis:'含未注明依据金额', unverified:'待核实'};
function CostLines({bucket}: {bucket: CostBucket}) {
  return <div className="num space-y-1 break-words text-xs leading-5 text-ink-2">
    <p>{bucket.attemptCount} 次调用 · {costLabels[bucket.status]}</p>
    {Object.entries(bucket.byCurrency).map(([currency, a]) => <p key={currency}><strong>{currency}</strong> · 实计 {a.actual} · 含估算 {a.estimated} · 未注明 {a.unspecified} · 合计 {a.total}</p>)}
    {bucket.unverifiedAttempts > 0 && <p className="text-hot">待核实（{bucket.unverifiedAttempts} 次调用未回金额）</p>}
  </div>;
}
function ReceiptLedger({ledger, window}: {ledger: SeoGeoBoardResponse['receiptLedger']; window: string}) {
  const [params] = useSearchParams();
  const expert = useOperatorMode() === 'expert';
  const {allStudio, draftLinkedStudio, orphanStudio, nonStudioPipeline} = ledger;
  const summaries: [string,CostBucket][] = [['Studio 全量计费回执',allStudio],['已挂接稿件回执',draftLinkedStudio],
    ['Studio 孤儿回执（未入任何单稿账本）',orphanStudio],['非 Studio 共用流水线回执',nonStudioPipeline]];
  return <Card title="全站费用与孤儿回执台账">
    <nav aria-label="回执时间范围" className="operator-tabs">{([['7d','7天'], ['30d','30天'], ['all','全部']] as const).map(([value,label]) =>
      <Link key={value} to={geoToolUrl(params, 'ops', {window:value})} preventScrollReset aria-current={window === value ? 'page' : undefined}>{label}</Link>)}</nav>
    {allStudio.status === 'none' && <p className="studio-status-enter mb-3 text-sm font-semibold text-amber-ink">所选时段内无计费调用 · 离线 Agent 费用未入本账本（待核实）</p>}
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{summaries.map(([name,b]) =>
      <div key={name} className="min-w-0 rounded-card border border-line p-3"><h3 className="mb-2 text-sm font-semibold">{name}</h3><CostLines bucket={b}/>
        {b === orphanStudio && <ul className="num mt-2 text-xs text-ink-3">{Object.entries(categories).map(([k,label]) =>
          <li key={k}>{label} · {orphanStudio.byCategory[k as OrphanReceiptCategory].attemptCount}</li>)}</ul>}
      </div>)}</div>
    <details className={disclosure} open={expert}><summary className="cursor-pointer">展开孤儿回执明细（零稿件任务 / 拦截任务 / 未建任务选题备料）</summary>
      {orphanStudio.orphanItems.length ? <ul>{orphanStudio.orphanItems.map(i =>
        <li key={JSON.stringify([i.category,i.subject,i.purpose])} className="mt-2 break-all border-t border-line pt-2">
          {categories[i.category]} · {i.subject} · {i.purpose}<CostLines bucket={i}/></li>)}</ul> : <p>暂无孤儿回执。</p>}
    </details>
    <details className={disclosure} open={expert}><summary className="cursor-pointer">展开非 Studio 流水线按用途（purpose）明细</summary>
      {nonStudioPipeline.attemptCount ? Object.entries(nonStudioPipeline.byPurpose).map(([p,b]) => <div key={p} className="mt-2 break-all"><strong>{p}</strong><CostLines bucket={b}/></div>) : <p>暂无非 Studio 回执。</p>}
    </details>
  </Card>;
}

const views = [
  ['discover', '今天写什么'], ['preflight', '上线前把关'], ['outcomes', '发布后回流'], ['ops', '导入数据与费用复盘'],
] as const;

export default function SeoGeoBoard({loaderData: data}: Route.ComponentProps) {
  const command = useAdminAction();
  const [params] = useSearchParams();
  const currentSite = selectedGeoSite(params);
  if (data.view === 'unconfigured') return <AdminPage title="SEO 与 GEO 增长作战台">
    <GeoNavigation />
    <div className="geo-actions"><Link to="/admin/studio/pitch">整理买家问题</Link><Link to="/admin/workbench">返回工作台</Link></div>
  </AdminPage>;
  if (data.view==='v4')return <GeoPanePage key={data.site+data.pane+(data.first.runId ?? '')} site={data.site} pane={data.pane} first={data.first}/>;
  const selectedAudit = data.view === 'preflight'
    ? data.draftAudits.find(a => a.draftId === data.personas.selectedDraftPersonaInput?.draftId)
    : undefined;
  return <AdminPage title="SEO 与 GEO 增长作战台" actions={<><span className="seo-connector-status"><Cable aria-hidden="true"/>GSC 使用 CSV 快照 · GA4、Bing 未接入</span></>}>
    <div className="seo-geo-board">
      <GeoNavigation />
      <WorkflowStepper active={data.view === 'outcomes' ? 4 : data.view === 'preflight' ? 3 : 1}/>
      <Funnel board={data.funnel}/>
      <nav className="operator-tabs" aria-label="SEO 与 GEO 视图">{views.map(([view, label]) =>
        <Link key={view} to={geoToolUrl(params, view)} aria-current={view === data.view ? 'page' : undefined} preventScrollReset>{label}</Link>)}</nav>
      <div key={data.view} className="studio-view-enter grid min-w-0 grid-cols-1 gap-4">
        {data.view === 'discover' && <>
          <CommercialKnowledgePanel/>
          <GscPanel panel={data.gscPanel} command={command} laneNames={data.laneNames}/>
          <SemrushPanel panel={data.semrushPanel} command={command} laneNames={data.laneNames}/>
        </>}
        {data.view === 'preflight' && <>
          <AuditTable rows={data.draftAudits} selected={selectedAudit} rubric={data.rubric}
            evidenceGap={crmBaseline ? data.conversionKit.conversionReadiness?.checks.find(c => c.applicable && !c.passed)?.labelZh : undefined}/>
          {geo.graphics.length > 0 && <InterlockPreflightPanel key={data.personas.selectedDraftPersonaInput?.draftId+'@'+data.personas.selectedDraftPersonaInput?.version}
            draft={data.personas.selectedDraftPersonaInput} sources={data.draftSources} command={command}/>}
          {crmBaseline ? <GeoConversionKitCard {...data.conversionKit} selectedDraft={data.personas.selectedDraftPersonaInput} selectedAudit={selectedAudit}/> :
            <Card title="询盘入口与交付条件">
              <ul className="list-inside list-disc">{l3ParameterSlots.conversionHooks.map(hook => <li key={hook}>{hook}</li>)}</ul>
              <p className="mt-2 text-sm text-ink-3">{ACTIVE_PACK.slot2Strategy.l0BrandSoul.proofBoundary}</p>
            </Card>}
          <BuyerPersonaPreflightCard board={data.personas} command={command}/>
          <CustomerAssets/>
          <TenderNoticePanel key={selectedAudit?.taskId} taskId={selectedAudit?.taskId} versions={data.conversionKit.projectMaterialCheck?.tenderNoticeVersions}/>
          <CommercialKnowledgePanel linked={data.conversionKit.projectMaterialCheck??undefined} pending={id=>command.isPending('知识卡 '+id)} onBind={selectedAudit ? (card,remove)=>{
            void command.run('POST',endpoint+'/commercial-kb/bind',{taskId:selectedAudit.taskId,kind:card.kind,id:card.id,...(remove?{remove:true}:{})},
              {label:'知识卡 '+card.id,success:remove?'已解除关联。':'已关联为内部参考，可在项目资料体检中回读。'});
          } : undefined}/>
        </>}
        {data.view === 'outcomes' && currentSite && <>
          {data.unpublished && <p className="rounded-panel bg-surface p-4 text-sm">{data.unpublished.titleEn} · v{data.unpublished.version} · 本版未登记发布 · AI 引用未测 · 有效询盘未测</p>}
          <GeoOutcomesPanel key={currentSite} initialSite={currentSite} panel={data.outcomesPanel} draftOptions={data.draftOptions} command={command}/>
        </>}
        {data.view === 'ops' && <>
          <Connectors data={data} command={command}/>
          <Card title="导入快照与撤回批次">
            <ImportDrawer kind="gsc" batches={data.gscBatches} command={command}/>
            <ImportDrawer kind="semrush" batches={data.semrushBatches} command={command}/>
          </Card>
          <ReceiptLedger ledger={data.receiptLedger} window={data.window}/>
        </>}
      </div>
    </div>
  </AdminPage>;
}
