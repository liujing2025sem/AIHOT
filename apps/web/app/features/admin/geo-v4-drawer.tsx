import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { belongsToSite, type Config, type Diff, type Generated, type Overview } from '@aihot/contracts/geo-v4';
import { PlanEditor } from './geo-plan-editor';
import { ReportImporter } from './geo-report-importer';
import { copyText } from '../../lib/clipboard';
import { useAdminAction } from './action';
import { geoApi, readGeo, urlFor, type GeoSelection } from '../../lib/geo';

const names: Record<string, string> = {
  audit: '体检一页',
  config: '站点 GEO 配置',
  import: '导入监测',
  compare: '对比上期',
  llms: '生成 llms.txt',
  faq: '生成采购问答',
  schema: '生成结构化数据',
};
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
export function GeoDrawer({
  drawer,
  selection,
  data,
  reload,
  fromLink,
}: {
  drawer: string;
  selection: GeoSelection;
  data?: Overview;
  reload: () => void;
  fromLink: boolean;
}) {
  const { site, audit: previousAudit } = selection;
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
  const [generated, setGenerated] = useState<Generated>(),
    [comparison, setComparison] = useState<{
      diff: Diff | null;
      run: { input: { answers: { conceptId: string; engineId: string; text: string }[] } };
    }>();
  const [selected, setSelected] = useState(selection.runId ?? ''),
    [compare, setCompare] = useState('prev');
  const stableRequest = useRef({ payload: '', id: '' }),
    base = geoApi(site);
  function close() {
    if (fromLink) {
      void navigate(-1);
      return;
    }
    const p = new URLSearchParams(params);
    p.delete('drawer');
    p.delete('targetUrl');
    p.delete('source');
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
  const target = params.get('targetUrl');
  const gapUrl = target && belongsToSite(target, site) && data?.opportunities.some(g => g.target === target) ? target : undefined;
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
          setCompare('prev');
          setRetry((v) => v + 1);
          setStatus('已保存');
          reload();
          if (kind === 'delete') void navigate(urlFor(site, 'visibility'), { replace: true });
        } else setError(command.getLastOutcome()?.message ?? '操作未保存');
      },
    });
  }
  return (
    <dialog
      ref={dialog}
      className={'geo-drawer' + (drawer === 'config' || drawer === 'import' ? ' geo-wide' : '')}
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
      ) : drawer === 'config' && cfg ? (
        <PlanEditor key={cfg.revision} selection={selection} config={cfg} saved={next => {
          setCfg(next);
          setStatus('已保存第 ' + next.revision + ' 次修改，历史监测保留原计划。');
          reload();
        }} />
      ) : drawer === 'import' && cfg ? (
        <ReportImporter selection={selection} config={cfg} data={data} done={id => {
          reload();
          void navigate(urlFor(site, 'visibility') + '&runId=' + id, { replace: true });
        }} />
      ) : drawer === 'compare' ? (
        <>
          {!runId ? (
            <p>导入首期监测后即可查看回答，导入第二期后可比较变化。</p>
          ) : (
            <>
              <label>
                选择监测期
                <select value={runId} onChange={(e) => { setSelected(e.target.value); setCompare('prev'); }}>
                  {data?.runs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.start.slice(0, 10)} 至 {r.end.slice(0, 10)}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                比较对象
                <select value={compare} onChange={(e) => setCompare(e.target.value)}>
                  <option value="prev">上期</option>
                  <option value="baseline">基线</option>
                  {data?.runs.filter(r => r.id !== runId).map(r => <option key={r.id} value={r.id}>
                    {r.start.slice(0, 10)} 至 {r.end.slice(0, 10)}</option>)}
                </select>
              </label>
              {comparison?.diff ? (
                <>
                  <p>
                    {comparison.diff.reason} · {comparison.diff.slots} 个共同检查位
                    <br/>前期实答 {comparison.diff.coverage.before}，本期实答 {comparison.diff.coverage.after}，
                    可配对 {comparison.diff.paired} 条
                  </p>
                  {comparison.diff.nc && <p>同题自然提及 {comparison.diff.nc.before}/{comparison.diff.nc.total} → {comparison.diff.nc.after}/{comparison.diff.nc.total}，
                    变化 {((comparison.diff.nc.after - comparison.diff.nc.before) * 100 / comparison.diff.nc.total).toFixed(1)} 个百分点</p>}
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
              <Field label="页面网址" name="url" value={previousAudit?.targetUrl ?? gapUrl} required />
              <label>
                页面类型
                <select name="pageKind" defaultValue={previousAudit?.pageKind}>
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
          <button type="submit" disabled={command.busy} className="geo-primary">
            {drawer === 'audit' ? '运行体检' : '生成草案'}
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
