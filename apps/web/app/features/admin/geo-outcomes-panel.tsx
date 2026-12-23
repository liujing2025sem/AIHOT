import { useState, type FormEvent } from 'react';
import { ACTIVE_PACK, packSiteByGeoKey } from '@aihot/site/pack';
import { inferPackSiteFromUrl, PACK_SITE_CODES, type PackSiteCode } from '@aihot/contracts/chipshow-sites';
import { Link, useSearchParams } from 'react-router';
import { AlertTriangle, ExternalLink, PlusCircle } from 'lucide-react';
import { beijingDate } from '@aihot/contracts/time';
import {
  formatQualifiedInquiries,
  AI_CITATION_PLATFORMS,
  CHIPSHOW_WAREHOUSE_STOCK_SERIES,
  type AiCitationPlatform,
  type AiCitationStatus,
  type DraftOption,
  type GeoOutcomesPanel as GeoOutcomesPanelData,
  type ReconciledGeoOutcome,
} from '@aihot/contracts/studio-seo-geo';
import type { useAdminAction } from './action';
import { useOperatorMode } from './operator-mode';
import { Badge, Button, Card, Field, Input, Select, Stat, Textarea } from './ui';

type Command = Pick<ReturnType<typeof useAdminAction>, 'busy' | 'run'>;
type Props = {
  initialSite: PackSiteCode;
  panel: GeoOutcomesPanelData;
  draftOptions: DraftOption[];
  command: Command;
};

const OUTCOMES_ENDPOINT = '/api/admin/studio/seo-geo/outcomes';
const PLATFORM_LABELS: Record<AiCitationPlatform, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  google_aio: 'Google AIO',
  gemini: 'Gemini',
};
const CITATION_STATUS_META: Record<AiCitationStatus, { label: string; tone: 'ok' | 'accent' | 'bad' | 'muted' }> = {
  cited: { label: '已引用', tone: 'ok' },
  mentioned: { label: '提及', tone: 'accent' },
  absent: { label: '未出现', tone: 'bad' },
  unmeasured: { label: '未测', tone: 'muted' },
};
const matrixDelivery = ACTIVE_PACK.slot5Delivery.deliveryMode === 'wordpress_matrix';
const trackingLabel = matrixDelivery ? 'WhatsApp / CAD 追踪短码' : 'WhatsApp 追踪短码';
const topicExample = ACTIVE_PACK.slot1Identity.topicIdPrefix + '-041';
const hasSeries = CHIPSHOW_WAREHOUSE_STOCK_SERIES.length > 0;
const siteSuffix = { global: '主站', us: '美站', eu: '欧站' };
function siteLabel(code: PackSiteCode) {
  const site = packSiteByGeoKey(code);
  if (!site) throw new Error(`发布记录包含未配置的站点 ${code}`);
  return matrixDelivery ? `${site.ownedDomain}（${siteSuffix[code]}）` : site.label;
}

function CitationRecordForm({ outcome, command }: { outcome: ReconciledGeoOutcome; command: Command }) {
  const expert = useOperatorMode() === 'expert';
  const [platform, setPlatform] = useState<AiCitationPlatform>('chatgpt');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'cited' | 'mentioned' | 'absent'>('cited');
  const [citedUrl, setCitedUrl] = useState('');
  const [sampleCount, setSampleCount] = useState('1');
  const [competitorCited, setCompetitorCited] = useState('');
  const [notes, setNotes] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedQuery = query.trim();
    if (trimmedQuery.length < 2) return;

    const payload: Record<string, unknown> = {
      platform,
      query: trimmedQuery,
      status,
      sampleCount:Number(sampleCount),
      checkedAt: beijingDate(new Date()),
    };
    if (competitorCited.trim()) payload.competitorCited = competitorCited.trim();
    if (notes.trim()) payload.notes = notes.trim();
    if (status === 'cited') payload.citedUrl = citedUrl.trim();
    const saved = await command.run(
      'POST',
      `${OUTCOMES_ENDPOINT}/${encodeURIComponent(outcome.id)}/citation`,
      payload,
      { label: `citation-${outcome.id}`, success: '已记录 AI 引用核查' },
    );
    if (saved) {
      setQuery('');
      setCompetitorCited('');
      setNotes('');
    }
  }

  return (
    <details className="operator-disclosure mt-3 rounded-control bg-bg-sunk px-3 py-2" open={expert}>
      <summary className="cursor-pointer font-medium">记录 AI 引用核查</summary>
      <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={e => void handleSubmit(e)}>
        <Field label="AI 平台">
          <Select aria-label="AI 平台" value={platform} onChange={e => setPlatform(e.target.value as AiCitationPlatform)}>
            {AI_CITATION_PLATFORMS.map(p => (
              <option key={p} value={p}>{PLATFORM_LABELS[p]}</option>
            ))}
          </Select>
        </Field>
        <Field label="引用结果">
          <Select aria-label="引用结果" value={status} onChange={e => setStatus(e.target.value as 'cited' | 'mentioned' | 'absent')}>
            <option value="cited">已引用（附带我方链接/出处）</option>
            <option value="mentioned">提及（提到品牌但未附链接）</option>
            <option value="absent">未出现</option>
          </Select>
        </Field>
        <div className="sm:col-span-2">
          <Field label="实测买家提问（英文或中英原问）">
            <Input
              aria-label="实测买家提问"
              required
              minLength={2}
              maxLength={240}
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder={ACTIVE_PACK.slot2Strategy.l1BuyerPainMap.topBuyerQuestions[0]}
            />
          </Field>
        </div>
        {status === 'cited' && <Field label="引用证据 URL">
          <Input aria-label="引用证据 URL" type="url" required value={citedUrl} onChange={e => setCitedUrl(e.target.value)} />
        </Field>}
        <Field label="抽样次数">
          <Input aria-label="抽样次数" type="number" min={1} required value={sampleCount} onChange={e => setSampleCount(e.target.value)} />
        </Field>
        <Field label="同问被引用竞品（选填）">
          <Input
            aria-label="同问被引用竞品"
            maxLength={160}
            value={competitorCited}
            onChange={e => setCompetitorCited(e.target.value)}
            placeholder="选填域名或品牌"
          />
        </Field>
        <div className="sm:col-span-2">
          <Field label="核查备注（选填）">
            <Textarea
              aria-label="核查备注"
              rows={2}
              maxLength={400}
              value={notes}
              onChange={e => setNotes(e.target.value)}
              placeholder="填写引用位置或需要核对的问题"
            />
          </Field>
        </div>
        <div className="sm:col-span-2">
          <Button type="submit" size="sm" tone="primary" busy={command.busy} disabled={query.trim().length < 2}>
            保存本次引用核查
          </Button>
        </div>
      </form>
    </details>
  );
}

const publicationLabel = {published_verified:'已核验发布', draft_unreleased:'草稿未发布', unverified_registration:'登记待核验'};
type OutcomeProps = {item:ReconciledGeoOutcome; command:Command; window:GeoOutcomesPanelData['window']};

function PageClicksForm({item, command, window}: OutcomeProps) {
  const owner = packSiteByGeoKey(item.site);
  if (!owner) throw new Error(`点击记录包含未配置的站点 ${item.site}`);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const impressions = data.get('impressions');
    await command.run('POST', OUTCOMES_ENDPOINT + '/gsc-clicks', {
      site:item.site, origin:item.origin, canonicalUrl:item.publishedUrl, sourceSystem:'gsc', granularity:'page_total',
      windowStart:data.get('windowStart'), windowEnd:data.get('windowEnd'), property:data.get('property'),
      clicks:Number(data.get('clicks')), ...(impressions && { impressions:Number(impressions) }),
      sourceBatch:data.get('sourceBatch'), timezone:data.get('timezone'), observedAt:data.get('observedAt'),
    }, { label:'gsc-page-' + item.id, success:'已核对本页点击记录，请按采样日期查看最新批次。' });
  }
  return <details className="mt-3 text-sm">
    <summary>登记 Google 搜索点击</summary>
    <p className="mt-2 text-xs text-ink-2">使用搜索控制台页面总计。不同关键词的点击数不在此叠加。</p>
    <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={submit}>
      <Field label="起始日期"><Input name="windowStart" type="date" required defaultValue={window?.windowStart}/></Field>
      <Field label="截止日期"><Input name="windowEnd" type="date" required defaultValue={window?.windowEnd}/></Field>
      <Field label="GSC 资源"><Input name="property" required defaultValue={'sc-domain:' + owner.ownedDomain}/></Field>
      <Field label="报表时区"><Input name="timezone" required defaultValue={item.clickObservation?.timezone} placeholder="例如 America/Los_Angeles"/></Field>
      <Field label="整页点击次数"><Input name="clicks" type="number" min="0" required/></Field>
      <Field label="整页展示次数"><Input name="impressions" type="number" min="0"/></Field>
      <Field label="脱敏批次编号"><Input name="sourceBatch" maxLength={200} required/></Field>
      <Field label="取数日期"><Input name="observedAt" type="date" required/></Field>
      <Button type="submit" size="sm" tone="primary" busy={command.busy}>保存本页点击</Button>
    </form>
  </details>;
}

function InquiryForm({item,command,window}: OutcomeProps) {
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await command.run('POST', OUTCOMES_ENDPOINT + '/' + encodeURIComponent(item.id) + '/inquiry-confirmation', {
      channelEventType:'sales_confirmed_crm_qualified', inquiryCoverage:'covered', confirmationId:data.get('confirmationId'),
      windowStart:data.get('windowStart'), windowEnd:data.get('windowEnd'), count:Number(data.get('count')),
    }, {label:'inquiry-' + item.id,success:'已记录销售核查'});
  }
  return <details className="mt-3 text-sm"><summary>记录销售核准询盘</summary>
    <form className="mt-2 grid gap-2 sm:grid-cols-2" onSubmit={submit}>
      <Field label="窗口开始"><Input type="date" name="windowStart" required defaultValue={window?.windowStart}/></Field>
      <Field label="窗口结束"><Input type="date" name="windowEnd" required defaultValue={window?.windowEnd}/></Field>
      <Field label="脱敏确认编号"><Input name="confirmationId" required maxLength={120}/></Field>
      <Field label="本批销售核准条数"><Input name="count" type="number" min={0} step={1} required/></Field>
      <Button type="submit" busy={command.busy}>保存销售核查</Button>
    </form>
  </details>;
}

function OutcomeCard({item,command,window}: OutcomeProps) {
  const expert = useOperatorMode() === 'expert';
  return (
  <article key={item.id} className="min-w-0 [overflow-wrap:anywhere] rounded-card border border-line bg-surface-2 p-4">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="break-words text-sm font-semibold text-ink">
            {item.draftTitleZh || item.draftTitleEn || item.draftId}
          </h3>
          <Badge tone="info"><span className="num">{publicationLabel[item.publicationState]} · v{item.draftVersion}</span></Badge>
          {item.origin === 'isolated_fixture' && <Badge tone="warn">隔离样例 fixture</Badge>}
          {item.needsRepublishSync && (
            <Badge tone="warn">
              <AlertTriangle className="size-3.5" aria-hidden="true" />稿件已升版待同步
            </Badge>
          )}
          {matrixDelivery && item.cadHookEnabled && <Badge tone="ok">已含 CAD 转化入口</Badge>}
        </div>
        <a
          href={item.publishedUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-flex items-center gap-1 break-all text-xs text-accent-ink underline underline-offset-2"
        >
          {item.publishedUrl}<ExternalLink className="size-3 shrink-0" aria-hidden="true" />
        </a>
        <p className="num mt-1 text-xs text-ink-3">
          {item.publicationState === 'published_verified' && <>上线回执 {item.publishReceiptId} · </>}{siteLabel(item.site)} · 登记日期 {item.publishedAt}
          {item.whatsappShortcode ? ` · 短码 ${item.whatsappShortcode}` : ''}
          {item.targetGeoTopicId ? ` · ${item.targetGeoTopicId}` : ''}
        </p>
      </div>
      <div className="text-right">
        <Badge tone={item.qualifiedInquiriesCount === null ? 'muted' : 'ok'}>
          <span className="num">销售核准有效询盘：{formatQualifiedInquiries(item.qualifiedInquiriesCount)}</span>
        </Badge>
      </div>
    </div>

    {item.needsRepublishSync && (
      <p role="status" className="studio-status-enter num mt-3 rounded-control border border-amber/30 bg-amber-soft px-3 py-2 text-xs leading-6 text-amber-ink">
        当前登记版本（v{item.draftVersion}）落后于最新已批准正文（v{item.latestApprovedDraftVersion}），请下载新版交付包同步更新官网页面。
        <Link
          to={`/admin/studio/drafts/${encodeURIComponent(item.draftId)}?stage=delivery`}
          className="ml-2 font-semibold text-accent-ink underline underline-offset-2"
        >
          去下载新版交付包 →
        </Link>
      </p>
    )}

    <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label="四平台 AI 引用状态">
      {AI_CITATION_PLATFORMS.map(platform => {
        const st = item.platformStatus[platform];
        const meta = CITATION_STATUS_META[st];
        const checks = item.citations.filter(c => c.platform === platform && c.status !== 'unmeasured');
        return (
          <div key={platform} className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface px-2.5 py-2 text-xs">
            <span className="font-medium text-ink-2">{PLATFORM_LABELS[platform]}
              {checks.length > 0 && <small className="block">{checks.length} 条记录 · {checks.reduce((n,c) => n+c.sampleCount,0)} 次抽样</small>}</span>
            <Badge tone={meta.tone}>{meta.label}</Badge>
          </div>
        );
      })}
    </div>

    <p className="mt-3 text-sm">Google 页面点击（GSC 页级去重） <strong>{item.clickConflict ? 'GSC 资源或时区不一致，请核对来源' : item.googleOrganicClicks ?? '未测'}</strong></p>
    {item.clickObservation && <p className="text-xs text-ink-2">{item.clickObservation.windowStart} 至 {item.clickObservation.windowEnd}
      {' · '}{item.clickObservation.timezone} · {item.clickObservation.property} · {item.clickObservation.sourceBatch}
      {' · '}<Badge tone="info">{item.versionAttribution === 'mixed_versions' ? '跨版本 · 页级' : '单版本'} / {item.versionAttribution}</Badge>
    </p>}
    <Link className="mr-3 text-accent-ink underline" to={'?'+new URLSearchParams({view:'outcomes',origin:item.origin,site:item.site,
      canonicalUrl:item.publishedUrl,...window})}>查看此页汇总</Link>
    <Link className="text-accent-ink underline" to={`/admin/studio/drafts/${encodeURIComponent(item.draftId)}?stage=review`}>查看稿件</Link>
    {item.confirmationIds.length > 0 && <p className="text-xs">销售核查编号 {item.confirmationIds.join('、')}</p>}
    <PageClicksForm item={item} command={command} window={window} />
    <InquiryForm item={item} command={command} window={window} />
    <CitationRecordForm outcome={item} command={command} />

    {item.citations.length > 0 && (
      <details className="operator-disclosure mt-2 rounded-control bg-bg-sunk px-3 py-2 text-xs" open={expert}>
        <summary className="cursor-pointer font-medium">查看实测引用记录（{item.citations.length} 条）</summary>
        <ul className="mt-2 divide-y divide-line">
          {item.citations.map((snap, idx) => (
            <li key={snap.id ?? `${snap.platform}-${snap.checkedAt}-${idx}`} className="py-2 leading-5">
              <div className="flex flex-wrap items-center gap-2">
                <strong>{PLATFORM_LABELS[snap.platform]}</strong>
                <Badge tone={CITATION_STATUS_META[snap.status].tone}>{CITATION_STATUS_META[snap.status].label}</Badge>
                <span className="text-ink-4">{snap.checkedAt} · {snap.sampleCount} 次抽样</span>
              </div>
              <p className="mt-1 break-words text-ink-2">提问：{snap.query}</p>
              {snap.status === 'cited' && snap.citedUrl && <a className="break-all underline" href={snap.citedUrl}>{snap.citedUrl}</a>}
              {snap.competitorCited && <p className="text-ink-3">同问竞品：{snap.competitorCited}</p>}
              {snap.notes && <p className="text-ink-3">备注：{snap.notes}</p>}
            </li>
          ))}
        </ul>
      </details>
    )}
    {expert && (
      <div className="mt-3 flex justify-end border-t border-line pt-2">
        <Button
          size="sm"
          tone="ghost"
          disabled={command.busy}
          onClick={() => void command.run('DELETE', `${OUTCOMES_ENDPOINT}/${encodeURIComponent(item.id)}`, undefined, {
            label: `delete-outcome-${item.id}`,
            success: '已移除该条发布回流登记',
          })}
        >
          移除此登记
        </Button>
      </div>
    )}
  </article>
  );
}

function SeriesPicker({linkedSeries,toggleSeries}: {linkedSeries:string[]; toggleSeries:(series:string) => void}) {
  return (
  <fieldset>
    <legend className="mb-1.5 font-medium text-ink-2">{matrixDelivery ? '美/荷仓现货系列' : '现货系列'}</legend>
    <div className="flex flex-wrap gap-2">
      {CHIPSHOW_WAREHOUSE_STOCK_SERIES.map(series => (
        <label key={series} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs">
          <input
            type="checkbox"
            checked={linkedSeries.includes(series)}
            onChange={() => toggleSeries(series)}
          />
          {series}
        </label>
      ))}
    </div>
  </fieldset>
  );
}

export function GeoOutcomesPanel({ initialSite, panel, draftOptions, command }: Props) {
  const expert = useOperatorMode() === 'expert';
  const [search] = useSearchParams();
  function resultsUrl(values:Record<string,string>) {
    const next = new URLSearchParams(search);
    next.set('view','outcomes');
    for (const [key,value] of Object.entries(values)) next.set(key,value);
    return '?' + next;
  }
  const defaultDraft = draftOptions.find(d => d.status === 'approved') ?? draftOptions[0];
  const [draftId, setDraftId] = useState(defaultDraft?.draftId ?? '');
  const [draftVersion, setDraftVersion] = useState(String(defaultDraft?.version ?? 1));
  const [publishedUrl, setPublishedUrl] = useState('');
  const [site, setSite] = useState(initialSite);
  const [publishedAt, setPublishedAt] = useState(() => panel.origin === 'isolated_fixture' && panel.window ? panel.window.windowEnd : beijingDate(new Date()));
  const [receiptId, setReceiptId] = useState('');
  const [whatsappShortcode, setWhatsappShortcode] = useState('');
  const [cadHookEnabled, setCadHookEnabled] = useState(matrixDelivery);
  const [linkedSeries, setLinkedSeries] = useState<string[]>([]);
  const [targetGeoTopicId, setTargetGeoTopicId] = useState('');

  const { summary, outcomes, crmBaseline } = panel;

  function onDraftChange(nextDraftId: string) {
    setDraftId(nextDraftId);
    const match = draftOptions.find(d => d.draftId === nextDraftId);
    if (match) setDraftVersion(String(match.version));
  }

  function onUrlChange(nextUrl: string) {
    setPublishedUrl(nextUrl);
    const inferred = inferPackSiteFromUrl(nextUrl);
    if (inferred) setSite(inferred);
  }

  function toggleSeries(series: string) {
    setLinkedSeries(current => (current.includes(series) ? current.filter(item => item !== series) : [...current, series]));
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = publishedUrl.trim();
    if (!draftId || !trimmedUrl) return;
    const payload: Record<string, unknown> = {
      origin:panel.origin,
      draftId,
      draftVersion: Number(draftVersion),
      publishedUrl: trimmedUrl,
      site,
      publishedAt,
      cadHookEnabled,
      linkedSeries,
    };
    if (receiptId.trim()) payload.publishReceiptId = receiptId.trim();
    if (whatsappShortcode.trim()) payload.whatsappShortcode = whatsappShortcode.trim();
    if (targetGeoTopicId.trim()) payload.targetGeoTopicId = targetGeoTopicId.trim();

    const saved = await command.run('POST', OUTCOMES_ENDPOINT, payload, {
      label: 'register-outcome',
      success: '已登记页面与稿件版本',
    });
    if (saved) {
      setReceiptId('');
      setPublishedUrl('');
      setWhatsappShortcode('');
      setTargetGeoTopicId('');
      setLinkedSeries([]);
    }
  }

  const checks = summary.citationChecksByStatus;
  const citationValue = checks && summary.totalCitationChecks > 0
    ? `已引用 ${checks.cited} · 提及 ${checks.mentioned} · 未出现 ${checks.absent}` : '未测';

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
      <nav className="flex flex-wrap gap-3 text-sm" aria-label="成果来源">
        <Link to={resultsUrl({origin:'production_measured'})}>生产实测</Link>
        <Link to={resultsUrl({origin:'isolated_fixture'})}>隔离样例 fixture</Link>
        <strong>{panel.origin === 'isolated_fixture' ? '当前为隔离样例' : '当前为生产实测'}</strong>
      </nav>
      <div className="flex flex-wrap gap-3 text-sm">{panel.availableWindows?.map(w =>
        <Link key={w.windowStart+w.windowEnd} aria-current={panel.window?.windowStart === w.windowStart && panel.window.windowEnd === w.windowEnd ? 'date' : undefined}
          to={resultsUrl(w)}>{w.windowStart} 至 {w.windowEnd}</Link>)}</div>
      <details className="text-sm"><summary>选择日期窗口</summary>
        <form method="get" className="mt-2 grid gap-2 sm:grid-cols-3">
          <input type="hidden" name="view" value="outcomes"/>
          <input type="hidden" name="origin" value={panel.origin ?? 'production_measured'}/>
          {['site','canonicalUrl','draftId','draftVersion'].filter(k => search.has(k)).map(k =>
            <input type="hidden" key={k} name={k} value={search.get(k) ?? ''}/>)}
          <Field label="观测起日"><Input type="date" name="windowStart" required defaultValue={panel.window?.windowStart}/></Field>
          <Field label="观测止日"><Input type="date" name="windowEnd" required defaultValue={panel.window?.windowEnd}/></Field>
          <Button type="submit">查看窗口</Button>
        </form>
      </details>
      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label="Google 页面点击（GSC 页级去重）" value={summary.clickConflict ? '核对来源' : summary.googleOrganicClicksTotal ?? '未测'}
          hint={summary.clickConflict ? '统计资源或时区不一致，请分开查看各页。' : panel.window ? panel.window.windowStart + ' 至 ' + panel.window.windowEnd : '尚无观测窗口'} />
        <Stat
          label="AI 搜索引用（4 平台）"
          value={citationValue}
          hint={`${summary.totalCitationChecks} 条核查 · ${summary.citationSampleCount ?? 0} 次抽样 · ${summary.citationDistribution.unmeasured} 项未测`}
        />
        <Stat
          label="销售核准有效询盘"
          value={formatQualifiedInquiries(summary.qualifiedInquiriesTotal)}
          hint={`已记录 ${summary.measuredInquiryPages} 篇 · 未测 ${summary.unmeasuredInquiryPages} 篇`}
        />
      </div>

      {crmBaseline && <section aria-label="CRM 赢单对照参考" className="num rounded-panel border border-line bg-surface-2 px-4 py-3 text-xs leading-6 text-ink-2">
        <strong className="text-ink">历史赢单对照参考（{crmBaseline.evidenceIdentity} · 截至 {crmBaseline.asOf}）：</strong>
        {crmBaseline.denominators.map(row => <span key={row.id} className="mr-3 inline-block">
          {row.labelZh} · {row.summaryZh}
        </span>)}
      </section>}

      <details className="operator-disclosure rounded-panel border border-line bg-surface p-3">
        <summary className="cursor-pointer font-medium">登记页面与稿件版本</summary>
        <Card title="页面登记">
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={e => void handleRegister(e)}>
          <Field label="对应采编稿件">
            <Select aria-label="对应采编稿件" required value={draftId} onChange={e => onDraftChange(e.target.value)}>
              {!draftOptions.length && <option value="">暂无稿件</option>}
              {draftOptions.map(d => (
                <option key={d.draftId} value={d.draftId}>
                  {d.titleZh || d.titleEn}（v{d.version} · {{ draft: '待编辑', in_review: '待审稿', approved: '已批准' }[d.status]}）
                </option>
              ))}
            </Select>
          </Field>
          <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <Field label="已发布正文版本号">
              <Input
                aria-label="发布正文版本"
                type="number"
                required
                min={1}
                step={1}
                value={draftVersion}
                onChange={e => setDraftVersion(e.target.value)}
              />
            </Field>
            <Field label="发布日期">
              <Input
                aria-label="发布日期"
                type="date"
                required
                value={publishedAt}
                onChange={e => setPublishedAt(e.target.value)}
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Field label={`官网实际发布 URL（${ACTIVE_PACK.slot1Identity.ownedSites.map(s => siteLabel(s.geoKey)).join(' / ')}）`}>
              <Input
                aria-label="官网实际发布 URL"
                type="url"
                required
                value={publishedUrl}
                onChange={e => onUrlChange(e.target.value)}
                placeholder={matrixDelivery ? ACTIVE_PACK.slot1Identity.defaultPlaceholderGuideUrl : '已验证的正式页面地址'}
              />
            </Field>
          </div>
          <Field label="上线回执编号（选填）">
            <Input value={receiptId} onChange={e => setReceiptId(e.target.value)} maxLength={120} />
          </Field>
          <Field label="所属站点">
            <Select aria-label="所属站点" value={site} onChange={e => setSite(PACK_SITE_CODES[e.target.selectedIndex])}>
              {PACK_SITE_CODES.map(code => (
                <option key={code} value={code}>{siteLabel(code)}</option>
              ))}
            </Select>
          </Field>
          <Field label={trackingLabel + '（选填）'}>
            <Input
              aria-label={trackingLabel}
              maxLength={64}
              value={whatsappShortcode}
              onChange={e => setWhatsappShortcode(e.target.value)}
            />
          </Field>
          {matrixDelivery && <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={cadHookEnabled}
              onChange={e => setCadHookEnabled(e.target.checked)}
            />
            页面已放好英文 CAD 排布与荷载咨询入口
          </label>}
          <details open={expert} className="operator-disclosure rounded-control bg-bg-sunk px-3 py-2 text-xs sm:col-span-2">
            <summary className="cursor-pointer font-medium">{hasSeries ? '关联现货系列与 GEO 主题编号' : '关联 GEO 主题编号'}（选填）</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              {hasSeries && <SeriesPicker linkedSeries={linkedSeries} toggleSeries={toggleSeries} />}
              <Field label={`D5 GEO 主题编号（如 ${topicExample}）`}>
                <Input
                  aria-label="D5 GEO 主题编号"
                  value={targetGeoTopicId}
                  onChange={e => setTargetGeoTopicId(e.target.value)}
                  placeholder={topicExample}
                />
              </Field>
            </div>
          </details>
          <div className="sm:col-span-2">
            <Button type="submit" tone="primary" size="sm" busy={command.busy} disabled={!draftId || !publishedUrl.trim()}>
              <PlusCircle className="size-4" aria-hidden="true" />登记官网发布回流
            </Button>
          </div>
        </form>
      </Card>

      </details>
      <Card title={<span className="num">已登记页面与结果（{outcomes.length}）</span>}>
        {!outcomes.length ? (
          <p className="py-4 text-sm leading-6 text-ink-3">
            此来源暂无页面登记。
          </p>
        ) : (
          <div className="space-y-4">
            {outcomes.map(item => (
              <OutcomeCard key={item.id} item={item} command={command} window={panel.window} />
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
