import { Link, useSearchParams } from 'react-router';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { useEffect, useState, type FormEvent } from 'react';
import type { Site } from '@aihot/contracts/geo-v4';
import {
  auditRemediationResponse, channel, channelRegistryResponse, citationRadarResponse, gscPreflightResponse,
  draftContext, rewritePreviewResponse, type CitationRadarResponse,
} from '@aihot/contracts/geo-v5';
import { copyText } from '../../lib/clipboard';
import { useAdminAction } from './action';
import { geoApi, readGeo, urlFor } from '../../lib/geo';

function Unknown() {
  return <span className="geo-unknown">UNKNOWN</span>;
}

function Copy({ text, label }: { text: string; label: string }) {
  const [status, setStatus] = useState('');
  return <div className="geo-actions">
    <button type="button" onClick={() => void copyText(text).then(
      () => setStatus('已复制'), () => setStatus('复制失败，请手动复制'),
    )}>{label}</button>
    <span role="status">{status}</span>
  </div>;
}

function usePanel<T>(site: Site, schema: { safeParse: (value: unknown) => { success: true; data: T } | { success: false } },
  path?: string) {
  const action = useAdminAction();
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  function receive(value: unknown) {
    const result = schema.safeParse(value);
    if (result.success) setData(result.data);
    else setError('响应格式不符，请重新读取。');
  }
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    readGeo(site, path, controller.signal).then(
      value => { if (!controller.signal.aborted) receive(value); },
      () => { if (!controller.signal.aborted) setError('证据读取失败，请刷新后重试。'); },
    );
    return () => controller.abort();
  }, [site, path]);
  async function post(endpoint: string, payload: unknown) {
    setError('');
    const value = await action.run('POST', geoApi(site) + endpoint, payload, { revalidate: false });
    if (value !== null) receive(value);
    else setError(action.getLastOutcome()?.message || '未确认操作结果，请重新读取。');
  }
  const notice = error ? <p role="alert"><Unknown /> {error}</p> :
    path && !data ? <p role="status">正在读取…</p> : null;
  return { data, post, busy: action.busy, notice, clear: () => setData(undefined) };
}

const buckets = [
  ['firstPartyChipshow', '自有官网'], ['competitor', '竞品'],
  ['brandSeededOffsite', '品牌站外自投'], ['unverifiedOffsite', '其他站外来源（待核实）'],
] as const;
const percent = (n: number | null) => n === null ? <Unknown /> : (n * 100).toFixed(1) + '%';
const file = (type: string, text: string) => 'data:' + type + ';charset=utf-8,' + encodeURIComponent(text);

const answerHref = (radar: CitationRadarResponse, q: { conceptId: string; engineId: string }) =>
  urlFor({ site: radar.site, runId: radar.runId }, 'visibility') + '&' +
  new URLSearchParams({ conceptId: q.conceptId, engineId: q.engineId }) + '#geo-answers';

function RadarResults({ radar }: { radar: CitationRadarResponse }) {
  const unverifiedSiteLinks = radar.unverifiedSiteLinks ?? [];
  const onlyUnverifiedLinks = radar.ncAnswers > 0 && unverifiedSiteLinks.length > 0 &&
    (radar.brandCoverage?.mentions ?? 0) === 0 && (radar.brandCoverage?.linkOnly.length ?? 0) === 0;
  const importHref = urlFor({ site: radar.site, runId: radar.runId }, 'visibility', 'import');
  return <>
    <p>{radar.awaitingAnswers ? '等待原答' : '无品牌原答 ' + radar.ncAnswers + ' 条 · 引用 ' + radar.totalCitations + ' 次'}</p>
    {!radar.historicalClassification && <p className="geo-note">该期没有保存竞品档案，未分类来源暂不生成站外选题。</p>}
    <div className="geo-v5-grid">
      {buckets.map(([key, label]) => <div key={key}>
        {label}<strong>{percent(radar.sourceBreakdown[key])}</strong>
      </div>)}
    </div>
    {radar.totalCitations > 0 && ACTIVE_PACK.slot1Identity.ownedSites.length > 0 &&
      <p className="geo-note">官网引用 · {ACTIVE_PACK.slot1Identity.ownedSites.map(s => `${s.label} ${radar.firstPartyBySite[s.geoKey]}`).join('　')}</p>}
    {radar.brandCoverage && radar.ncAnswers > 0 && <>
      <p>品牌自然提及 {radar.brandCoverage.mentions}/{radar.ncAnswers}（{percent(radar.brandCoverage.mentions / radar.ncAnswers)}）。未写品牌名的结构化引文单列，待核网址不计入引用或提名。</p>
      {radar.brandCoverage.linkOnly.length > 0 && <details>
        <summary>引了本站、没写品牌名的回答 · {radar.brandCoverage.linkOnly.length} 条</summary>
        {radar.brandCoverage.linkOnly.map(q => <p key={q.engineId + ':' + q.conceptId}>
          {q.engineId} · {q.prompt}　<Link to={answerHref(radar, q)}>核对原答</Link>
        </p>)}
      </details>}
    </>}
    {radar.ncAnswers > 0 && unverifiedSiteLinks.length > 0 && <details open={onlyUnverifiedLinks}>
      <summary>仅有本站待核网址、未提品牌的回答 · {unverifiedSiteLinks.length} 条（待核实，未计入引用）</summary>
      <p className="geo-note">这些网址暂不计入引用、提名或简报选题。先对照原答和网页正文，再通过监测导入补齐事实编号与原文摘录。</p>
      {unverifiedSiteLinks.map(q => <article key={q.engineId + ':' + q.conceptId}>
        <p>{q.engineId} · {q.prompt}</p>
        {q.urls.map(href => <p key={href}><code>{href}</code></p>)}
        <div className="geo-actions">
          <Link to={answerHref(radar, q)}>核对原答与待核网址</Link>
          <Link to={importHref}>打开监测导入补录引文</Link>
        </div>
      </article>)}
    </details>}
    {radar.engineBreakdown.map(e => <details key={e.engineId}>
      <summary>{e.engineId} · 未点名实答 {e.ncObserved}/{e.ncPlanned} · 全部缺答 {e.missingSlots} · 引用 {e.ncObserved ? e.totalCitations : <Unknown />}</summary>
      {e.domains.map(d => <div key={d.domain}>
        <strong>{d.domain} · {d.count} 次 · {percent(d.share)}</strong>
        {d.evidence.map(c => <article key={c.conceptId + ':' + c.position}>
          <small>{{ owned: '自有官网', competitor: '竞品', seeded: '品牌站外自投', unverified: '站外来源待核实' }[c.attribution]} · 第 {c.position} 条</small>
          <p>{c.prompt}</p><blockquote>{c.answerExcerpt}</blockquote><code>{c.url}</code>
          {c.quote && <p>{c.factId} · {c.quote}</p>}
        </article>)}
      </div>)}
    </details>)}
    {radar.competitorCitations.map(r => <details key={r.name}>
      <summary>{r.name} · 竞品引用 {r.count} 次</summary><pre>{r.urls.join('\n')}</pre>
    </details>)}
    <h3>按模型筛选站外选题</h3>
    {radar.seedingTargets.length ? radar.seedingTargets.map(t =>
      <p key={t.engines.join() + ':' + t.rank}>{t.engines.join()} · 第 {t.day} 天 · <strong>{t.domain}</strong>　{t.action}</p>) : <p><Unknown /> 暂无站外引用目标</p>}
    <div className="geo-actions"><Copy text={radar.markdownBrief} label="复制 Markdown 简报" />
      <a download={`${ACTIVE_PACK.packId}-brief.md`} href={file('text/markdown', radar.markdownBrief)}>下载简报</a></div>
  </>;
}

function RunRadar({ site, id }: { site: Site; id: string }) {
  const panel = usePanel(site, citationRadarResponse, '/runs/' + id + '/citation-radar');
  return <>{panel.notice}{panel.data && <RadarResults radar={panel.data} />}</>;
}

export function CitationRadar({ site, id }: { site: Site; id?: string }) {
  return <section className="geo-section geo-v5">
    <header className="geo-heading"><h2>引用来源雷达与站外铺设</h2></header>
    {id ? <RunRadar key={id} site={site} id={id} /> : <p><Unknown /> 等待原答 · 请先导入监测记录</p>}
  </section>;
}

export function Remediation({ site, id }: { site: Site; id?: string }) {
  const path = id ? '/audits/' + id + '/remediation' : undefined;
  const { data, post, busy, notice } = usePanel(site, auditRemediationResponse, path);
  return <section className="geo-section geo-v5">
    <header className="geo-heading"><h2>四段修复方案</h2>{data && <div className="geo-actions"><Copy text={data.markdown} label="复制 Markdown" />
      <a download="site-repairs.md" href={file('text/markdown', data.markdown)}>下载修复方案</a></div>}</header>
    {!id && <p><Unknown /> 等待本站体检记录</p>}{notice}
    {data && path && <>
      <p>{data.targetUrl} · {data.packets.length} 项待核对</p>
      {data.packets.map(p => <details key={p.ruleId}>
        <summary>{p.priority} · {p.ruleId} · {p.techKeyPoints[0]} {p.decision === 'adopt' ? '已采纳' : p.decision === 'ignore' && '已忽略'}</summary>
        <h3>技术要点</h3><p>{p.techKeyPoints.join(' ')}</p>
        <h3>当前状态</h3><p>{p.currentState}</p>
        <h3>修复片段</h3><pre>{p.fixCodeSnippet}</pre>
        <h3>部署验证</h3><ol>{p.deploymentVerification.map(step => <li key={step}>{step}</li>)}</ol>
        <div className="geo-actions">{(['adopt', 'ignore'] as const).map(decision =>
          <button key={decision} type="button" aria-pressed={decision === p.decision} disabled={busy}
            onClick={() => void post(path, { ruleId: p.ruleId, contentHash: data.contentHash, decision })}>
            {decision === 'adopt' ? '采纳' : '忽略'}
          </button>)}</div>
      </details>)}
    </>}
  </section>;
}

function fields(e: FormEvent<HTMLFormElement>) {
  e.preventDefault();
  const form = new FormData(e.currentTarget);
  return (name: string) => String(form.get(name) ?? '');
}

export function GscPanel({ site, url }: { site: Site; url?: string }) {
  const { data, post, busy, notice, clear } = usePanel(site, gscPreflightResponse);
  function submit(e: FormEvent<HTMLFormElement>) {
    const get = fields(e);
    void post('/preflight/gsc', { targetUrl: get('url'), html: get('html'), locale: get('locale'),
      isVmsTopic: !!get('vms'), baselineBodyHtml: get('baseline') || undefined });
  }
  return <section className="geo-section geo-v5">
    <h2>GSC 结构化数据与抓取预检门禁</h2>
    <p className="geo-note">仅检查粘贴的源代码，不访问网址。</p>
    <form onSubmit={submit} onChange={clear}>
      <div className="geo-v5-grid">
        <label>本站网址<input name="url" type="url" defaultValue={url} required /></label>
        <label>页面语言<input name="locale" defaultValue="en" required /></label>
      </div>
      <label>页面 HTML<textarea name="html" rows={5} required /></label>
      <details><summary>原页正文对照</summary>
        <label>原 body 内部 HTML<textarea name="baseline" /></label>
        {ACTIVE_PACK.slot5Delivery.deliveryMode === 'wordpress_matrix' && <label><input type="checkbox" name="vms" /> 道路信息标志专题</label>}
      </details>
      <button className="geo-primary" disabled={busy}>运行离线预检</button>
    </form>
    {notice}
    {data && <div role="status">
      <strong className={'geo-status ' + (data.status === 'PASS' ? 'GREEN' : 'RED')}>{data.status === 'PASS' ? 'PASS' : 'P0 FAIL'}</strong>
      {data.blockers.map(b => <article key={b.code}>
        <h3>{b.ruleId} · {b.symptom}</h3><code>{b.code}</code>
        <pre>{b.evidence}</pre><p>修复 · {b.repair}</p><p>验收 · {b.acceptance}</p>
      </article>)}
    </div>}
  </section>;
}

export function RewritePanel({ site }: { site: Site }) {
  const { data, post, busy, notice, clear } = usePanel(site, rewritePreviewResponse);
  const [translate, setTranslate] = useState(false);
  const [params] = useSearchParams();
  const draftId = params.get('draftId'), draftVersion = params.get('draftVersion');
  const original = usePanel(site, draftContext, draftId && draftVersion ?
    '/workshop/draft?' + new URLSearchParams({ draftId, draftVersion }) : undefined);
  const draft = original.data;
  const [originalText, setOriginal] = useState('');
  const [candidate, setCandidate] = useState('');
  const source = draft ? draft.body : originalText;
  const [paragraph, setParagraph] = useState(0);
  const paragraphs = source.split(/\r?\n\s*\r?\n/);
  const propose = () => {
    const parts = [...paragraphs];
    const [lead] = parts.splice(paragraph, 1);
    if (!lead) return;
    parts.splice(parts[0]?.startsWith('# ') ? 1 : 0, 0, lead);
    setCandidate(parts.join('\n\n'));
    clear();
  };
  const transferable = data && data.original && data.mode === 'BRAND_RESTRUCTURE' &&
    /^en(?:-|$)/i.test(data.locale) && !data.policy.issues.length && !data.policy.pending.length &&
    !data.eeat.issues.some(i => i.code !== 'MISSING_FACT_IDS') && data.candidate !== source.trim();
  function submit(e: FormEvent<HTMLFormElement>) {
    const get = fields(e);
    const canonicalUrl = get('canonicalUrl');
    const hreflang = get('alternates').split(/\r?\n/).filter(Boolean).map(row => {
      const [lang, url] = row.trim().split(/\s+/);
      return { lang, url };
    });
    void post('/workshop/rewrite-preview', {
      mode: get('mode'), source, candidate, locale: get('locale'),
      ...(draft && { title: draft.title, original: { draftId: draft.draftId, draftVersion: draft.draftVersion } }),
      factIds: get('facts').split(/[\s,，]+/).filter(Boolean), canonicalUrl: canonicalUrl || undefined, hreflang,
      sourceLocale: get('sourceLocale') || undefined, query: get('query') || undefined,
      impressions: get('impressions') ? Number(get('impressions')) : undefined,
      clicks: get('clicks') ? Number(get('clicks')) : undefined,
    });
  }
  return <section className="geo-section geo-v5">
    <h2>双模式改写与逐段证据对照</h2>
    {original.notice}
    {draft ? <p>{draft.title} · 第 {draft.draftVersion} 版 · <Link to={'/admin/studio/drafts/' + draft.draftId}>返回审稿</Link></p> :
      <p>可粘贴原文做对照，或从<Link to="/admin/studio?tab=drafts">已有稿件</Link>进入本页，绑定版本后可带回审稿。</p>}
    <form onSubmit={submit} onChange={clear}>
      <div className="geo-v5-grid">
        <label>核对模式<select name="mode" onChange={e => setTranslate(e.target.value === 'FAITHFUL_TRANSLATION')}>
          <option value="BRAND_RESTRUCTURE">品牌重构</option>
          <option value="FAITHFUL_TRANSLATION">忠实翻译</option>
        </select></label>
        <label>目标语言<input name="locale" defaultValue="en" required /></label>
      </div>
      <div className="geo-v5-grid">
        <label>原稿<textarea name="source" rows={7} value={source} readOnly={!!draft} onChange={e => setOriginal(e.target.value)} required /></label>
        <label>候选稿<textarea name="candidate" rows={7} value={candidate} onChange={e => setCandidate(e.target.value)} required /></label>
      </div>
      {translate ? <p>粘贴目标语言版本逐段核对，译稿交给 CSM。</p> : <div className="geo-actions">
        <label>选择先回答的段落<select value={paragraph} onChange={e => setParagraph(Number(e.target.value))}>
          {paragraphs.map((text, i) => <option key={i} value={i}>{i + 1} · {text.slice(0, 68)}</option>)}</select></label>
        <button type="button" disabled={!source || busy} onClick={propose}>用原文生成候选顺序</button>
      </div>}
      <label>补充事实编号 · 自动核对已批签参数<textarea name="facts" rows={2} /></label>
      <details><summary>规范页与改写计划</summary>
        <label>规范网址<input type="url" name="canonicalUrl" key={draft?.draftId} defaultValue={draft?.canonical ?? ''} /></label>
        {translate ? <label>原文语言<input name="sourceLocale" defaultValue="en" /></label> : <>
          <label>搜索词<input name="query" /></label>
          <div className="geo-v5-grid">
            <label>展示次数<input type="number" min="1" name="impressions" /></label>
            <label>点击次数<input type="number" min="0" name="clicks" /></label>
          </div></>}
        <label>hreflang · 每行填写语言和网址，以空格分开<textarea name="alternates" /></label>
      </details>
      <button className="geo-primary" disabled={busy || (!!draftId && !draft)}>比较并生成预览</button>
    </form>
    {notice}
    {data && <>
      <h3>证据核对 · {data.policy.status}</h3>
      {data.policy.checks.map(c => <p key={c.title}>{c.title} · {c.state === 'GRAY' ? <Unknown /> : c.state}　{c.detail}</p>)}
      {data.policy.issues.filter(issue => !data.policy.checks.some(c => c.detail === issue)).map(issue => <p key={issue}>{issue}</p>)}
      {data.policy.pending.length > 0 && <p>待批签 · {data.policy.pending.join('、')}</p>}
      <h3>E-E-A-T · {data.eeat.passed ? '通过' : '待修复'}</h3>
      {data.eeat.issues.map(i => <p key={i.code + i.detail}>{i.code} · {i.detail}</p>)}
      {data.plan && <ol>{data.plan.steps.map(s => <li key={s}>{s}</li>)}</ol>}
      {data.paragraphs.map(row => <article key={row.index}>
        <strong>第 {row.index + 1} 段 · {row.status}</strong>　{row.boundFactIds.join('、')}
        <div className="geo-v5-grid"><pre>{row.sourceText}</pre><pre>{row.candidateText}</pre></div>
      </article>)}
      {transferable && data.original && <Link className="geo-primary"
        to={'/admin/studio/drafts/' + data.original.draftId + '?stage=review'}
        state={{ rewrite: { ...data.original, candidate: data.candidate } }}>带回原稿核对并保存</Link>}
      <p>请先在审稿台确认候选稿。正式文件从已批准的英文版本下载。</p>
      {draft?.status === 'approved' && <div className="geo-actions">下载已批准的原稿 v{draft.draftVersion}
        {['md','html','docx'].map(format => <a download key={format}
          href={'/api/admin/studio/drafts/' + draft.draftId + '/export?version=' + draft.draftVersion + '&format=' + format}>
          {format.toUpperCase()}</a>)}</div>}
    </>}
  </section>;
}

export function Channels({ site }: { site: Site }) {
  const { data, post, busy, notice } = usePanel(site, channelRegistryResponse, '/channels');
  function submit(e: FormEvent<HTMLFormElement>) {
    const get = fields(e);
    const canonicalUrl = get('canonicalUrl');
    void post('/channels', {
      draftId: get('draftId'), draftVersion: Number(get('draftVersion')), canonicalUrl,
      entries: [{ channel: get('channel'), url: get('url'), publishedAt: get('publishedAt'),
        backlink: get('backlink') || canonicalUrl, source: get('channel') }],
    });
  }
  return <section className="geo-section geo-v5">
    <h2>一稿多投渠道回执与版本状态</h2>
    <p className="geo-note">登记站外链接和回链归属。官网发布成果单独核实。</p>
    {notice}
    {data && <>
      {!data.entries.length && <p><Unknown /> 尚无渠道回执</p>}
      {data.entries.map(r => <article key={r.entryId}>
        <header className="geo-heading">
          <strong>{r.channel} · {r.draftId} v{r.draftVersion}</strong>
          {r.stale ? <span className="geo-status YELLOW">父稿已升版·待复审 · STALE_PARENT_REVISION</span> : r.status}
        </header>
        <p>{r.publishedAt} · {r.url}</p>
        <p>最新父稿 v{r.latestParentVersion} · 渠道引用 {r.citations ?? <Unknown />}</p>
        {r.status !== 'WITHDRAWN' && <div className="geo-actions"><button type="button" disabled={busy}
          onClick={() => void post('/channels/' + r.entryId + '/withdraw', {})}>撤回登记</button></div>}
      </article>)}
      <details><summary>登记渠道回执</summary>
        <form onSubmit={submit}>
          <div className="geo-v5-grid">
            <label>父稿 ID<input name="draftId" required /></label>
            <label>版本<input type="number" min="1" name="draftVersion" required /></label>
            <label>渠道<select name="channel">{channel.options.map(c => <option key={c}>{c}</option>)}</select></label>
            <label>发布日期<input type="date" name="publishedAt" required /></label>
          </div>
          <label>官网规范网址<input type="url" name="canonicalUrl" required /></label>
          <label>渠道文章网址<input type="url" name="url" required /></label>
          <label>带 UTM 的回链 · 留空使用规范网址并记录渠道来源<input type="url" name="backlink" /></label>
          <button className="geo-primary" disabled={busy}>保存回执</button>
        </form>
      </details>
    </>}
  </section>;
}
