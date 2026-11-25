import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AlertTriangle, ExternalLink, PlusCircle } from 'lucide-react';
import { beijingDate } from '@aihot/contracts/time';
import {
  AI_CITATION_PLATFORMS,
  CHIPSHOW_SITE_CODES,
  CHIPSHOW_WAREHOUSE_STOCK_SERIES,
  type AiCitationPlatform,
  type AiCitationStatus,
  type ChipshowSiteCode,
  type DraftOption,
  type GeoOutcomesPanel as GeoOutcomesPanelData,
  type PublishedGeoOutcomeView,
} from '@aihot/contracts/studio-seo-geo';
import type { useAdminAction } from './action';
import { useOperatorMode } from './operator-mode';
import { Badge, Button, Card, Field, Input, Select, Stat, Textarea } from './ui';

type Command = ReturnType<typeof useAdminAction>;
type Props = {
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
  unmeasured: { label: '未核查', tone: 'muted' },
};
const SITE_LABELS: Record<ChipshowSiteCode, string> = {
  global: 'chipshow.com（主站）',
  us: 'chipshowledusa.com（美站）',
  eu: 'chipshow.eu（欧站）',
};

function inferSiteFromUrl(value: string): ChipshowSiteCode {
  const lower = value.toLowerCase();
  if (lower.includes('chipshowledusa.com')) return 'us';
  if (lower.includes('chipshow.eu')) return 'eu';
  return 'global';
}

function CitationRecordForm({ outcome, command }: { outcome: PublishedGeoOutcomeView; command: Command }) {
  const expert = useOperatorMode() === 'expert';
  const [platform, setPlatform] = useState<AiCitationPlatform>('chatgpt');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<'cited' | 'mentioned' | 'absent'>('cited');
  const [inquiries, setInquiries] = useState(
    outcome.qualifiedInquiriesCount === null ? '' : String(outcome.qualifiedInquiriesCount),
  );
  const [competitorCited, setCompetitorCited] = useState('');
  const [notes, setNotes] = useState('');

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedQuery = query.trim();
    if (trimmedQuery.length < 2) return;
    const trimmedInquiries = inquiries.trim();
    const payload: Record<string, unknown> = {
      platform,
      query: trimmedQuery,
      status,
      checkedAt: beijingDate(new Date()),
    };
    if (competitorCited.trim()) payload.competitorCited = competitorCited.trim();
    if (notes.trim()) payload.notes = notes.trim();
    if (trimmedInquiries !== '') payload.qualifiedInquiriesCount = Number(trimmedInquiries);
    const saved = await command.run(
      'POST',
      `${OUTCOMES_ENDPOINT}/${encodeURIComponent(outcome.id)}/citation`,
      payload,
      { label: `citation-${outcome.id}`, success: 'AI 引用核查与询盘回流已记录' },
    );
    if (saved) {
      setQuery('');
      setCompetitorCited('');
      setNotes('');
    }
  }

  return (
    <details className="operator-disclosure mt-3 rounded-control bg-bg-sunk px-3 py-2" open={expert}>
      <summary className="cursor-pointer font-medium">记录 AI 引用核查与有效询盘</summary>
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
              placeholder="例如：6x3m outdoor LED billboard cabinet weight vs steel load"
            />
          </Field>
        </div>
        <Field label="有效询盘数（留空保持未回流）" hint="仅填实测核验数；未知请留空，系统绝不伪造 0。">
          <Input
            aria-label="有效询盘数"
            type="number"
            min={0}
            step={1}
            value={inquiries}
            onChange={e => setInquiries(e.target.value)}
            placeholder="留空 = 未回流"
          />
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
              placeholder="例如：Perplexity 引用了 6×3m 荷载表"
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

export function GeoOutcomesPanel({ panel, draftOptions, command }: Props) {
  const expert = useOperatorMode() === 'expert';
  const defaultDraft = draftOptions.find(d => d.status === 'approved') ?? draftOptions[0];
  const [draftId, setDraftId] = useState(defaultDraft?.draftId ?? '');
  const [draftVersion, setDraftVersion] = useState(String(defaultDraft?.version ?? 1));
  const [publishedUrl, setPublishedUrl] = useState('');
  const [site, setSite] = useState<ChipshowSiteCode>('global');
  const [publishedAt, setPublishedAt] = useState(() => beijingDate(new Date()));
  const [whatsappShortcode, setWhatsappShortcode] = useState('');
  const [cadHookEnabled, setCadHookEnabled] = useState(true);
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
    setSite(inferSiteFromUrl(nextUrl));
  }

  function toggleSeries(series: string) {
    setLinkedSeries(current => (current.includes(series) ? current.filter(item => item !== series) : [...current, series]));
  }

  async function handleRegister(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedUrl = publishedUrl.trim();
    if (!draftId || !trimmedUrl) return;
    const payload: Record<string, unknown> = {
      draftId,
      draftVersion: Number(draftVersion),
      publishedUrl: trimmedUrl,
      site,
      publishedAt,
      cadHookEnabled,
      linkedSeries,
    };
    if (whatsappShortcode.trim()) payload.whatsappShortcode = whatsappShortcode.trim();
    if (targetGeoTopicId.trim()) payload.targetGeoTopicId = targetGeoTopicId.trim();

    const saved = await command.run('POST', OUTCOMES_ENDPOINT, payload, {
      label: 'register-outcome',
      success: '已登记官网发布页，系统将自动跟踪版本漂移与 AI 引用回流',
    });
    if (saved) {
      setPublishedUrl('');
      setWhatsappShortcode('');
      setTargetGeoTopicId('');
      setLinkedSeries([]);
    }
  }

  const citationValue = summary.totalCitationChecks === 0
    ? '未核查'
    : `引 ${summary.citationDistribution.cited} / 提 ${summary.citationDistribution.mentioned} / 缺 ${summary.citationDistribution.absent}`;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="已登记官网文章" value={`${summary.registeredCount} 篇`} hint="覆盖主站、欧站与美站" />
        <Stat
          label="稿件升版待同步"
          value={`${summary.versionDriftCount} 篇`}
          tone={summary.versionDriftCount > 0 ? 'warn' : 'ok'}
          hint={summary.versionDriftCount > 0 ? '官网旧版落后于最新已批准正文' : '全部与当前批准版一致'}
        />
        <Stat
          label="AI 引用分布（4 平台）"
          value={citationValue}
          hint={summary.totalCitationChecks === 0 ? '0 次实测核查（不伪造引用率）' : `累计 ${summary.totalCitationChecks} 次实测核查`}
        />
        <Stat
          label="有效询盘回流"
          value={summary.qualifiedInquiriesTotal === null ? '未回流' : `${summary.qualifiedInquiriesTotal} 条`}
          hint={`已记录 ${summary.measuredInquiryPages} 篇 · 未回流 ${summary.unmeasuredInquiryPages} 篇`}
        />
      </div>

      <section aria-label="CRM 赢单对照参考" className="num rounded-panel border border-line bg-surface-2 px-4 py-3 text-xs leading-6 text-ink-2">
        <strong className="text-ink">历史赢单对照参考（{crmBaseline.evidenceIdentity} · 截至 {crmBaseline.asOf}）：</strong>
        {crmBaseline.wonDealsTotal.toLocaleString()} 赢单中 {crmBaseline.smbSweetSpotSharePct}% 为 &le;{crmBaseline.smbSweetSpotMaxSqm}㎡ 中小工程，
        {crmBaseline.cadAndSizingShareOfSupportedWonPct}% 经由 CAD 排布/选型支持促成，{crmBaseline.localStockSharePct}% 调拨美/荷本地仓现货。
      </section>

      <Card title="登记官网已发布文章（绑定稿件版本与追踪短码）">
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
          <div className="grid grid-cols-2 gap-3">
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
            <Field label="官网实际发布 URL（chipshow.com / chipshow.eu / chipshowledusa.com）">
              <Input
                aria-label="官网实际发布 URL"
                type="url"
                required
                value={publishedUrl}
                onChange={e => onUrlChange(e.target.value)}
                placeholder="https://www.chipshow.com/guides/outdoor-led-billboard-size-guide/"
              />
            </Field>
          </div>
          <Field label="所属站点">
            <Select aria-label="所属站点" value={site} onChange={e => setSite(e.target.value as ChipshowSiteCode)}>
              {CHIPSHOW_SITE_CODES.map(code => (
                <option key={code} value={code}>{SITE_LABELS[code]}</option>
              ))}
            </Select>
          </Field>
          <Field label="WhatsApp / CAD 追踪短码（选填）">
            <Input
              aria-label="WhatsApp / CAD 追踪短码"
              maxLength={64}
              value={whatsappShortcode}
              onChange={e => setWhatsappShortcode(e.target.value)}
              placeholder="例如：CS-WA-BB6098-CAD01"
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink-2 sm:col-span-2">
            <input
              type="checkbox"
              className="size-4 accent-accent"
              checked={cadHookEnabled}
              onChange={e => setCadHookEnabled(e.target.checked)}
            />
            页面已放好英文 CAD 排布与荷载咨询入口
          </label>
          <details open={expert} className="operator-disclosure rounded-control bg-bg-sunk px-3 py-2 text-xs sm:col-span-2">
            <summary className="cursor-pointer font-medium">关联现货系列与 GEO 主题编号（选填）</summary>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <fieldset>
                <legend className="mb-1.5 font-medium text-ink-2">美/荷仓现货系列</legend>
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
              <Field label="D5 GEO 主题编号（如 CS-GEO-041）">
                <Input
                  aria-label="D5 GEO 主题编号"
                  value={targetGeoTopicId}
                  onChange={e => setTargetGeoTopicId(e.target.value)}
                  placeholder="CS-GEO-041"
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

      <Card title={<span className="num">已登记发布页与 AI 引用回流（{outcomes.length}）</span>}>
        {!outcomes.length ? (
          <p className="py-4 text-sm leading-6 text-ink-3">
            还没有已登记的官网上线文章。文章发布到官网后，在上方粘贴页面链接与对应正文版本，系统会自动提醒后续升版同步，并记录各 AI 平台引用与真实询盘（未回流如实标注，绝不虚构）。
          </p>
        ) : (
          <div className="space-y-4">
            {outcomes.map(item => (
              <article key={item.id} className="min-w-0 rounded-card border border-line bg-surface-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="break-words text-sm font-semibold text-ink">
                        {item.draftTitleZh || item.draftTitleEn || item.draftId}
                      </h3>
                      <Badge tone="info"><span className="num">已发布 v{item.draftVersion}</span></Badge>
                      {item.needsRepublishSync && (
                        <Badge tone="warn">
                          <AlertTriangle className="size-3.5" aria-hidden="true" />稿件已升版待同步
                        </Badge>
                      )}
                      {item.cadHookEnabled && <Badge tone="ok">已含 CAD 转化入口</Badge>}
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
                      {SITE_LABELS[item.site]} · 发布日期 {item.publishedAt}
                      {item.whatsappShortcode ? ` · 短码 ${item.whatsappShortcode}` : ''}
                      {item.targetGeoTopicId ? ` · ${item.targetGeoTopicId}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <Badge tone={item.qualifiedInquiriesCount === null ? 'muted' : 'ok'}>
                      <span className="num">有效询盘：{item.qualifiedInquiriesCount === null ? '未回流' : `${item.qualifiedInquiriesCount} 条`}</span>
                    </Badge>
                  </div>
                </div>

                {item.needsRepublishSync && (
                  <p role="status" className="studio-status-enter num mt-3 rounded-control border border-amber/30 bg-amber-soft px-3 py-2 text-xs leading-6 text-amber-ink">
                    当前官网版本（v{item.draftVersion}）落后于最新已批准正文（v{item.latestApprovedDraftVersion}），请下载新版交付包同步更新官网页面。
                    <Link
                      to={`/admin/studio/drafts/${encodeURIComponent(item.draftId)}?stage=delivery`}
                      className="ml-2 font-semibold text-accent-ink underline underline-offset-2"
                    >
                      去下载新版交付包 →
                    </Link>
                  </p>
                )}

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="四平台 AI 引用状态">
                  {AI_CITATION_PLATFORMS.map(platform => {
                    const st = item.platformStatus[platform];
                    const meta = CITATION_STATUS_META[st];
                    return (
                      <div key={platform} className="flex items-center justify-between gap-2 rounded-control border border-line bg-surface px-2.5 py-2 text-xs">
                        <span className="font-medium text-ink-2">{PLATFORM_LABELS[platform]}</span>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                    );
                  })}
                </div>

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
                            <span className="text-ink-4">{snap.checkedAt}</span>
                          </div>
                          <p className="mt-1 break-words text-ink-2">提问：{snap.query}</p>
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
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
