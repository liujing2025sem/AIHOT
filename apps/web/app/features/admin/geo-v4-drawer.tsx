import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import type { Config, Diff, Generated, GeoPane, Overview, PolicyResult, Site } from '@aihot/contracts/geo-v4';
import { IntentLink } from '../../components/ui/IntentLink';
import { copyText } from '../../lib/clipboard';
import { useAdminAction } from './action';
import { readGeo, urlFor } from './geo-v4-views';

const names: Record<string, string> = {
  audit: '体检一页',
  config: '站点 GEO 配置',
  import: '导入监测',
  compare: '对比上期',
  llms: '生成 llms.txt',
  faq: '生成采购问答',
  schema: '生成结构化数据',
  rewrite: '改写对照与证据自检',
};
const template = [
  {
    example: true,
    conceptId: 'example-concept-1',
    engineId: 'example-engine',
    observedAt: '2026-12-01T00:00:00Z',
    text: 'example · 用实际观测回答替换。',
    rank: 'NONE',
    claims: [],
    citations: [],
  },
  {
    example: true,
    conceptId: 'example-concept-2',
    engineId: 'example-engine',
    observedAt: '2026-12-01T00:00:00Z',
    text: 'example · 填入真实引用或保留空列表。',
    rank: 'NONE',
    claims: [],
    citations: [],
  },
];
const templateHref = 'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(template, null, 2));
const cell = (form: FormData, name: string) => String(form.get(name) ?? '').trim();
const lines = (form: FormData, name: string) => cell(form, name).split(/\r?\n/).filter(Boolean);
function Field({
  label,
  name,
  value,
  area = false,
  required = false,
  hint,
}: {
  label: string;
  name: string;
  value?: string;
  area?: boolean;
  required?: boolean;
  hint?: string;
}) {
  return (
    <label>
      {label}
      {hint && <small>{hint}</small>}
      {area ? (
        <textarea name={name} defaultValue={value} required={required} rows={4} />
      ) : (
        <input name={name} defaultValue={value} required={required} />
      )}
    </label>
  );
}
function ConfigFields({ config }: { config: Config }) {
  const plan = config.plan;
  return (
    <>
      <Field name="version" label="计划版本" value={String((plan?.version ?? 0) + 1)} required />
      <Field name="cadence" label="两期相隔天数" value={String(plan?.cadenceDays ?? 14)} required />
      <Field name="engines" label="监测引擎" area value={plan?.engines.join('\n')} hint="每行一个固定引擎标识。" />
      <Field
        name="concepts"
        label="固定监测问题"
        area
        value={plan?.concepts
          .map((c) =>
            [
              c.conceptId,
              c.track === 'NC' ? '无品牌' : '含品牌',
              c.rankEligible ? '选型' : '问答',
              c.topic,
              c.prompt,
              c.factIds.join(','),
            ].join(' | '),
          )
          .join('\n')}
        hint="每行依次填写概念编号、无品牌或含品牌、选型或问答、主题、问题、批签事实编号。各栏用 | 隔开。"
      />
      <Field
        name="targets"
        label="重点页面"
        area
        value={plan?.targets.map((t) => t.conceptId + ' | ' + t.url).join('\n')}
        hint="每行填写概念编号 | 本站网址。"
      />
      <Field name="aliases" label="品牌名称与别名" area value={config.brand.aliases.join('\n')} hint="每行一个名称。" />
      <Field
        name="narratives"
        label="品牌表达"
        area
        value={config.brand.narratives
          .map((n) => [n.entityId, n.locked ? '锁定' : '开放', n.expression].join(' | '))
          .join('\n')}
        hint="每行填写产品编号 | 锁定或开放 | 表达文案。"
      />
      <Field
        name="competitors"
        label="竞品档案"
        area
        value={config.brand.competitors
          .map((c) => [c.name, c.aliases.join(','), c.domains.join(',')].join(' | '))
          .join('\n')}
        hint="每行填写竞品名称 | 别名 | 域名。"
      />
    </>
  );
}
const parts = (s: string) => s.split('|').map((v) => v.trim());
const multi = (s?: string) =>
  s
    ? s
        .split(/[,，]/)
        .map((v) => v.trim())
        .filter(Boolean)
    : [];
function configBody(f: FormData, c: Config, requestId: string) {
  const concepts = lines(f, 'concepts').map((row) => {
    const [conceptId, track, rank, topic, prompt, ids] = parts(row);
    if (!['无品牌', '含品牌'].includes(track ?? '') || !['问答', '选型'].includes(rank ?? ''))
      throw Error('请核对问题的品牌分组与选型标记');
    return {
      conceptId,
      track: track === '无品牌' ? 'NC' : 'BC',
      rankEligible: rank === '选型',
      topic,
      prompt,
      factIds: multi(ids),
    };
  });
  return {
    requestId,
    expectedRevision: c.revision,
    plan: {
      version: Number(cell(f, 'version')),
      cadenceDays: Number(cell(f, 'cadence')),
      engines: lines(f, 'engines'),
      concepts,
      targets: lines(f, 'targets').map((row) => {
        const [conceptId, url] = parts(row);
        return { conceptId, url };
      }),
    },
    brand: {
      aliases: lines(f, 'aliases'),
      narratives: lines(f, 'narratives').map((row) => {
        const [entityId, lock, expression] = parts(row);
        if (!['锁定', '开放'].includes(lock ?? '')) throw Error('请核对品牌表达的锁定状态');
        return { entityId, locked: lock === '锁定', expression };
      }),
      competitors: lines(f, 'competitors').map((row) => {
        const [name, aliases, domains] = parts(row);
        return { name, aliases: multi(aliases), domains: multi(domains) };
      }),
    },
  };
}
export function GeoDrawer({
  drawer,
  pane,
  site,
  data,
  reload,
  fromLink,
}: {
  drawer: string;
  pane: GeoPane;
  site: Site;
  data?: Overview;
  reload: () => void;
  fromLink: boolean;
}) {
  const navigate = useNavigate(),
    [params] = useSearchParams(),
    dialog = useRef<HTMLDialogElement>(null),
    confirmation = useRef<HTMLDialogElement>(null),
    command = useAdminAction();
  const [confirm, setConfirm] = useState<{ label: string; detail: string; act: () => Promise<void> } | null>(null);
  const [cfg, setCfg] = useState<Config>(),
    [retry, setRetry] = useState(0),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [source, setSource] = useState('PASTED_HTML');
  const [answerText, setAnswerText] = useState(''),
    [generated, setGenerated] = useState<Generated>(),
    [checked, setChecked] = useState<PolicyResult>(),
    [comparison, setComparison] = useState<{
      diff: Diff | null;
      run: { input: { answers: { conceptId: string; engineId: string; text: string }[] } };
    }>();
  const [selected, setSelected] = useState(''),
    [compare, setCompare] = useState<'prev' | 'baseline'>('prev');
  const stableRequest = useRef({ payload: '', id: '' }),
    base = '/api/admin/studio/seo-geo/v4/' + site;
  function close() {
    if (fromLink) {
      void navigate(-1);
      return;
    }
    const p = new URLSearchParams(params);
    p.delete('drawer');
    void navigate('?' + p, { replace: true, preventScrollReset: true });
  }
  useEffect(() => {
    const el = dialog.current!,
      focus = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      if (focus instanceof HTMLElement && focus.isConnected) focus.focus();
    };
  }, []);
  useEffect(() => {
    if (confirm) confirmation.current?.showModal();
  }, [confirm]);
  useEffect(() => {
    if (drawer !== 'config' && drawer !== 'import') return;
    const c = new AbortController();
    readGeo<Config>(site, '/config', c.signal).then(
      (v) => {
        if (!c.signal.aborted) {
          setCfg(v);
          setError('');
        }
      },
      () => {
        if (!c.signal.aborted) setError('配置读取失败，请重新读取。');
      },
    );
    return () => c.abort();
  }, [site, drawer, retry]);
  const runId = selected || data?.runs[0]?.id || '';
  useEffect(() => {
    if (drawer !== 'compare' || !runId) return;
    const c = new AbortController();
    setComparison(undefined);
    readGeo<NonNullable<typeof comparison>>(
      site,
      '/runs/' + encodeURIComponent(runId) + '?compare=' + compare,
      c.signal,
    ).then(
      (v) => {
        if (!c.signal.aborted) setComparison(v);
      },
      () => {
        if (!c.signal.aborted) setError('这期监测读取失败');
      },
    );
    return () => c.abort();
  }, [drawer, site, runId, compare, retry]);
  function requestId(payload: unknown) {
    const key = JSON.stringify(payload);
    if (key !== stableRequest.current.payload) stableRequest.current = { payload: key, id: crypto.randomUUID() };
    return stableRequest.current.id;
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setStatus('');
    const f = new FormData(event.currentTarget);
    try {
      if (drawer === 'config' && cfg) {
        const body = configBody(f, cfg, requestId([...f]));
        setConfirm({
          label: '保存新计划',
          detail: '后续监测使用本次配置。历史记录保留原计划，跨版本仅比较共同槽位。',
          act: async () => {
            const next = await command.run<Config>('PUT', base + '/config', body, { revalidate: false });
            if (next) {
              setCfg(next);
              setStatus('站点配置已保存');
              reload();
            } else setError(command.getLastOutcome()?.message ?? '保存失败，请重新读取配置。');
          },
        });
        return;
      }
      if (drawer === 'audit') {
        const common = { targetUrl: cell(f, 'url'), pageKind: cell(f, 'pageKind') };
        const evidence = {
          ...(cell(f, 'robots') && { robotsText: cell(f, 'robots') }),
          ...(cell(f, 'llms') && { llmsText: cell(f, 'llms') }),
          ...(cell(f, 'sitemap') && { sitemapUrls: lines(f, 'sitemap') }),
        };
        const src =
          source === 'LOCAL_DRAFT'
            ? { kind: source, draftId: cell(f, 'draft'), draftVersion: Number(cell(f, 'version')) }
            : source === 'IMPORTED_SNAPSHOT'
              ? { kind: source, html: cell(f, 'html'), observedAt: new Date(cell(f, 'observed')).toISOString() }
              : { kind: source, html: cell(f, 'html') };
        const payload =
          source === 'live' ? { ...common, explicitUserAction: true } : { ...common, source: src, evidence };
        const res = await command.run<{ id: string }>(
          'POST',
          base + '/audits' + (source === 'live' ? '/live' : ''),
          { ...payload, requestId: requestId(payload) },
          { revalidate: false },
        );
        if (res) {
          reload();
          void navigate(urlFor(site, 'audit') + '&audit=' + res.id, { replace: true });
        } else setError(command.getLastOutcome()?.message ?? '体检未保存');
        return;
      }
      if (drawer === 'import') {
        if (!cfg?.plan) throw Error('请先保存站点监测计划');
        const raw: unknown = answerText.trim() ? JSON.parse(answerText) : [];
        if (!Array.isArray(raw)) throw Error('监测文件应为回答列表');
        const answers = raw.filter((row) => !row?.example),
          reachabilityDay = cell(f, 'reachability'),
          refs = parts(cell(f, 'crm'));
        if (!answers.length && !reachabilityDay && !refs[0])
          throw Error('请填入实际观测回答或选择已有业务凭证，示例行不会导入');
        const payload = {
          planVersion: cfg.plan.version,
          windowStart: new Date(cell(f, 'start')).toISOString(),
          windowEnd: new Date(cell(f, 'end')).toISOString(),
          answers,
          auditIds: f.getAll('auditId'),
          ...(reachabilityDay ? { reachabilityDay } : {}),
          ...(refs[0]
            ? { attributionEvidence: { valid: refs[0], known: refs[1], ai: refs[2], highIntent: refs[3] || undefined } }
            : {}),
        };
        const res = await command.run(
          'POST',
          base + '/runs',
          { ...payload, requestId: requestId(payload) },
          { revalidate: false },
        );
        if (res) {
          reload();
          close();
        } else setError(command.getLastOutcome()?.message ?? '导入未保存');
        return;
      }
      if (drawer === 'rewrite') {
        const bindings = lines(f, 'bindings').map((row) => {
          const [entityId, factId, a, b, value] = parts(row);
          return { entityId, factId, sourceLine: Number(a), candidateLine: Number(b), value };
        });
        const assets = lines(f, 'assets').map((row) => {
          const [kind, placement, label, provenanceId, rightsId] = parts(row);
          return {
            kind: (
              { 实拍: 'PHOTO', 渲染图: 'RENDER', 示意图: 'ILLUSTRATION', 待核: 'UNKNOWN' } as Record<string, string>
            )[kind ?? ''],
            placement: ({ 产品页: 'PRODUCT', 案例页: 'CASE', 资质背书: 'CREDENTIAL' } as Record<string, string>)[
              placement ?? ''
            ],
            label,
            provenanceId: provenanceId || null,
            rightsId: rightsId || null,
          };
        });
        const res = await command.run<PolicyResult>(
          'POST',
          base + '/content/check',
          { mode: cell(f, 'mode'), source: cell(f, 'source'), candidate: cell(f, 'candidate'), bindings, assets },
          { revalidate: false },
        );
        if (res) setChecked(res);
        else setError(command.getLastOutcome()?.message ?? '自检未完成');
        return;
      }
      const entityId = cell(f, 'entity'),
        kind = drawer === 'llms' ? 'LLMS_TXT' : drawer === 'faq' ? 'FAQ' : 'SCHEMA';
      const res = await command.run<Generated>(
        'POST',
        base + '/content/generate',
        { kind, ...(entityId ? { entityId } : {}), factIds: lines(f, 'facts') },
        { revalidate: false },
      );
      if (res) setGenerated(res);
      else setError(command.getLastOutcome()?.message ?? '草案未生成');
    } catch (e) {
      setError(
        e instanceof SyntaxError ? '文件格式错误，请核对下载模板。' : e instanceof Error ? e.message : '请核对输入',
      );
    }
  }
  function changeRun(kind: 'baseline' | 'delete') {
    if (!data || !runId) return;
    setConfirm({
      label: kind === 'delete' ? '删除本期' : '设为基线',
      detail:
        kind === 'delete'
          ? '删除后无法再查看本期原始回答和对比。被引用的监测期受保护。'
          : '此后与基线的正式比较均使用所选监测期。',
      act: async () => {
        const res =
          kind === 'delete'
            ? await command.run('DELETE', base + '/runs/' + runId, undefined, { revalidate: false })
            : await command.run(
                'PUT',
                base + '/baseline',
                { runId, expectedRevision: data.revision },
                { revalidate: false },
              );
        if (res) {
          setSelected('');
          setRetry((v) => v + 1);
          setStatus('已保存');
          reload();
        } else setError(command.getLastOutcome()?.message ?? '操作未保存');
      },
    });
  }
  return (
    <dialog
      ref={dialog}
      className="geo-drawer"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      aria-labelledby="geo-drawer-heading"
    >
      <header>
        <h2 id="geo-drawer-heading">{names[drawer] ?? '查看详情'}</h2>
        <button onClick={close} type="button" aria-label="关闭抽屉">
          关闭
        </button>
      </header>
      {(drawer === 'config' || drawer === 'import') && !cfg ? (
        <div role="status">
          {error || '正在读取站点配置…'} <button onClick={() => setRetry((v) => v + 1)}>重新读取</button>
        </div>
      ) : drawer === 'compare' ? (
        <>
          {!runId ? (
            <p>导入首期监测后即可查看回答，导入第二期后可比较变化。</p>
          ) : (
            <>
              <label>
                选择监测期
                <select value={runId} onChange={(e) => setSelected(e.target.value)}>
                  {data?.runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.start.slice(0, 10)} 至 {r.end.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                比较对象
                <select value={compare} onChange={(e) => setCompare(e.target.value as typeof compare)}>
                  <option value="prev">上期</option>
                  <option value="baseline">基线</option>
                </select>
              </label>
              {comparison?.diff ? (
                <>
                  <p>
                    {comparison.diff.reason} · {comparison.diff.slots} 个共同槽位
                  </p>
                  <p>新增引用 {comparison.diff.added?.join('、') || '尚无可列举记录'}</p>
                  <p>流失引用 {comparison.diff.lost?.join('、') || '尚无可列举记录'}</p>
                </>
              ) : (
                <p>尚缺对应比较期。可导入上期或指定基线。</p>
              )}
              {comparison?.run.input.answers.map((a) => (
                <details key={a.conceptId + a.engineId}>
                  <summary>
                    {a.conceptId} · {a.engineId}
                  </summary>
                  <p>{a.text}</p>
                </details>
              ))}
              <div className="geo-actions">
                <button onClick={() => changeRun('baseline')}>设为基线</button>
                <button onClick={() => changeRun('delete')}>删除本期</button>
              </div>
            </>
          )}
        </>
      ) : (
        <form onSubmit={submit}>
          {drawer === 'audit' && (
            <>
              <label>
                证据来源
                <select value={source} onChange={(e) => setSource(e.target.value)}>
                  <option value="PASTED_HTML">粘贴网页源代码</option>
                  <option value="LOCAL_DRAFT">本地稿件</option>
                  <option value="IMPORTED_SNAPSHOT">已保存的网页快照</option>
                  <option value="live" disabled={!data?.valves.collectEnabled}>
                    在线单页体检
                  </option>
                </select>
              </label>
              <button type="button" disabled={!data?.valves.collectEnabled} aria-describedby={!data?.valves.collectEnabled ? 'geo-live-note' : undefined} onClick={() => setSource('live')}>
                访问本站页面体检
              </button>
              {!data?.valves.collectEnabled && <small id="geo-live-note">在线体检当前关闭，可使用离线源代码。</small>}
              <Field label="页面网址" name="url" required />
              <label>
                页面类型
                <select name="pageKind">
                  {Object.entries({
                    INDEX: '首页或目录',
                    PRODUCT: '产品页',
                    SOLUTION: '解决方案',
                    ARTICLE: '文章',
                    FAQ: '问答',
                    ABOUT: '企业资料',
                  }).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
              {source === 'LOCAL_DRAFT' ? (
                <>
                  <Field label="稿件编号" name="draft" required />
                  <Field label="稿件版本" name="version" required />
                </>
              ) : (
                source !== 'live' && (
                  <>
                    <Field
                      label="网页源代码"
                      area
                      required
                      name="html"
                      hint="从浏览器「查看网页源代码」复制，最大 2 MB。"
                    />
                    {source === 'IMPORTED_SNAPSHOT' && (
                      <Field name="observed" label="原始采样时间（含时区）" required />
                    )}
                  </>
                )
              )}
              {source !== 'live' && (
                <details>
                  <summary>补充爬虫、导航和站点地图证据</summary>
                  <Field label="robots.txt" name="robots" area />
                  <Field label="llms.txt" name="llms" area />
                  <Field label="完整站点地图网址清单" name="sitemap" area hint="每行一个网址。" />
                </details>
              )}
            </>
          )}
          {drawer === 'config' && cfg && <ConfigFields config={cfg} />}
          {drawer === 'import' && (
            <>
              <a href={templateHref} download="Chipshow-监测导入模板.json">
                下载监测模板
              </a>
              <p>两行示例已标记 example。请用原始观测填写回答及采样时间。</p>
              <Field name="start" label="监测开始时间（含时区）" required />
              <Field name="end" label="监测结束时间（含时区）" required />
              <label>
                选择本地监测文件
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setAnswerText(await f.text());
                  }}
                />
              </label>
              <label>
                监测回答
                <textarea rows={6} value={answerText} onChange={(e) => setAnswerText(e.target.value)} />
              </label>
              <details>
                <summary>关联已有访问记录或询盘凭证</summary>
                <label>
                  受控访问归档日期
                  <input name="reachability" type="date" />
                </label>
                <Field
                  name="crm"
                  label="本周询盘事实编号"
                  hint="按有效询盘、来源已识别、已核实人工智能来源、高意向商机的顺序填写，用 | 分隔。仅采信覆盖本站本周的批准记录。"
                />
              </details>
              {data?.audits.length ? (
                <fieldset>
                  <legend>本期对应的体检</legend>
                  {data.audits.map((a) => (
                    <label key={a.id}>
                      <input name="auditId" type="checkbox" value={a.id} /> {a.targetUrl}
                    </label>
                  ))}
                </fieldset>
              ) : null}
              {!cfg?.plan && (
                <IntentLink to={urlFor(site, pane, 'config')} state={{ geoDrawer: true }}>
                  先建立监测计划
                </IntentLink>
              )}
            </>
          )}
          {drawer === 'rewrite' && (
            <>
              <label>
                改写方式
                <select name="mode">
                  <option value="FAITHFUL_TRANSLATION">忠实多语改写</option>
                  <option value="BRAND_RESTRUCTURE">品牌表达重构</option>
                </select>
              </label>
              <Field name="source" label="原文" area required />
              <Field name="candidate" label="待核对文稿" area required />
              <Field
                name="bindings"
                label="事实绑定"
                hint="每行填写产品编号 | 事实编号 | 原文行号 | 新稿行号 | 受保护原值。"
                area
              />
              <Field
                name="assets"
                label="素材来源清单"
                hint="每行填实拍／渲染图／示意图／待核 | 产品页／案例页／资质背书 | 展示标签 | 素材编号 | 已审稿件成品编号。"
                area
              />
            </>
          )}
          {['schema', 'faq', 'llms'].includes(drawer) && (
            <>
              <p>{drawer === 'llms' ? '使用本站核准入口生成机器可读导航。' : '仅使用本法域已批签且允许公开的事实。'}</p>
              {drawer !== 'llms' && (
                <>
                  <Field name="entity" label="产品型号" />
                  <Field name="facts" label="事实编号" area hint="每行一个编号。未批签项只进入内部清单。" />
                </>
              )}
            </>
          )}
          <button type="submit" disabled={command.busy || (drawer === 'import' && !cfg?.plan)} className="geo-primary">
            {drawer === 'audit'
              ? '运行体检'
              : drawer === 'config'
                ? '核对并保存'
                : drawer === 'import'
                  ? '导入本期'
                  : drawer === 'rewrite'
                    ? '核对改写'
                    : '生成草案'}
          </button>
        </form>
      )}
      {generated && (
        <section>
          <h3>生成结果</h3>
          {generated.content ? (
            <>
              <pre>{generated.content}</pre>
              <button
                onClick={() =>
                  void copyText(generated.content).then(
                    () => setStatus('已复制草案'),
                    () => setError('复制失败'),
                  )
                }
              >
                复制草案
              </button>
            </>
          ) : (
            <p>所选范围缺少可公开的已核实事实或入口。</p>
          )}
          {generated.pending.length > 0 && <p>待批签 · {generated.pending.join('、')}</p>}
        </section>
      )}
      {checked && (
        <section>
          <h3>{checked.status}</h3>
          {checked.checks.map((c) => (
            <p key={c.title}>
              {c.title} · {c.detail}
            </p>
          ))}
          {checked.issues.map((i) => (
            <p key={i}>{i}</p>
          ))}
          {checked.pending.length > 0 && <p>待批签 · {checked.pending.join('、')}</p>}
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      {confirm && (
        <dialog
          ref={confirmation}
          className="geo-confirm"
          aria-labelledby="geo-confirm-title"
          onCancel={() => setConfirm(null)}
        >
          <h3 id="geo-confirm-title">{confirm.label}</h3>
          <p>{confirm.detail}</p>
          <div className="geo-actions">
            <button onClick={() => setConfirm(null)}>返回</button>
            <button
              className="geo-primary"
              onClick={() => {
                void confirm.act();
                setConfirm(null);
              }}
            >
              {confirm.label}
            </button>
          </div>
        </dialog>
      )}
    </dialog>
  );
}
