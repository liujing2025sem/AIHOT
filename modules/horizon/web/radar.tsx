import { useEffect, useState } from 'react';
import { Form, Link, useLocation, useNavigate, type LoaderFunctionArgs } from 'react-router';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  FilePlus2,
  Search,
  X,
} from 'lucide-react';
import { adminGet } from '@aihot/web/lib/admin.server';
import { useAdminAction } from '@aihot/web/features/admin/action';
import { AdminPage, Button } from '@aihot/web/features/admin/ui';
import { apiPath, radarPath } from '../module.ts';
import {
  channels,
  tabs,
  type Desk,
  type Filters,
  type Signal,
  type RunCatalog,
  type State,
} from '../contract.ts';
import { beijing, PublicationDays } from './overview.tsx';
import { Imports } from './imports.tsx';
import { Selection } from './brief.tsx';
import './radar.css';

export async function loader({ request }: LoaderFunctionArgs) {
  const [desk, catalog] = await Promise.all([
    adminGet<Desk>(request, apiPath + new URL(request.url).search),
    adminGet<RunCatalog>(request, apiPath + '/runs'),
  ]);
  return { desk, catalog };
}
export const meta = () => [{ title: '新闻雷达 · Chipshow Studio' }];

function destination(query: Filters, change: Partial<Filters>) {
  const merged = { ...query, page: 1, id: undefined, ...change };
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(merged)) {
    if (value && !(key === 'page' && value === 1)) params.set(key, String(value));
  }
  return radarPath + '?' + params;
}

type Decide = (operation: State | 'material', rows: Signal[]) => void;

interface AihotSignalScore {
  total: number;
  tier: 'A+' | 'A' | 'B' | 'C' | string;
  pillarId: string;
  axes: {
    buyerIntent: number;
    technicalDepth: number;
    geoCitation: number;
    freshness: number;
    evidenceRichness: number;
  };
  reason: string;
  label: 'AIHOT规则分' | string;
}

type SignalWithAihot = Signal & { aihotScore?: AihotSignalScore | null };

const AIHOT_AXIS_LABELS: Array<{ key: keyof AihotSignalScore['axes']; label: string }> = [
  { key: 'buyerIntent', label: '买家意图' },
  { key: 'technicalDepth', label: '技术深度' },
  { key: 'geoCitation', label: 'GEO 引用' },
  { key: 'freshness', label: '时效热度' },
  { key: 'evidenceRichness', label: '证据密度' },
];

function formatAihotBadge(score: AihotSignalScore): string {
  const label = score.label || 'AIHOT规则分';
  return `${label} · ${Math.round(score.total)} · ${score.pillarId}`;
}

function Reader({
  signal: r,
  desk,
  decide,
  pending,
}: {
  signal: SignalWithAihot;
  desk: Desk;
  decide: Decide;
  pending: boolean;
}) {
  const [reading, setReading] = useState(0);
  const ai = r.readings[reading];
  const index = desk.rows.findIndex((row) => row.id === r.id);
  const move = (id: string) => destination(desk.query, { id, page: desk.query.page });
  useEffect(() => {
    if (desk.query.id && matchMedia('(max-width: 820px)').matches) window.scrollTo(0, 0);
  }, [desk.query.id]);
  return (
    <article className="hz-reader" aria-label="新闻详情">
      <Link className="hz-back" to={destination(desk.query, { page: desk.query.page }) + '#news-' + r.id}>
        <ArrowLeft size={16} />
        返回新闻列表
      </Link>
      <header>
        <div>
          {r.channels.map((c) => channels[c]).join(' / ')}
          <span>{r.host}</span>
        </div>
        <a href={r.url} target="_blank" rel="noreferrer">
          打开原文
          <ArrowUpRight size={15} />
        </a>
      </header>
      <h2>{r.title}</h2>
      {r.readings.length > 1 && (
        <div className="hz-rules">
          <p>多套分析分别保留，这条新闻不按单项评分排名。</p>
          {r.readings.map((variant, i) => (
            <button
              key={variant.profile}
              type="button"
              aria-pressed={reading === i}
              onClick={() => setReading(i)}
            >
              {variant.profile} · {variant.score ?? '未评分'}
            </button>
          ))}
        </div>
      )}
      <p className="hz-dateline">
        <time dateTime={r.publishedAt}>发布于 {beijing.format(new Date(r.publishedAt))}</time>
        <span>{r.comments ? r.comments + ' 条随附评论' : '未附评论'}</span>
        <span>{ai?.score == null ? '未评分' : 'Horizon 评分 ' + ai.score.toFixed(1) + ' / 10'}</span>
        {r.aihotScore && (
          <span className="hz-aihot-badge" data-tier={r.aihotScore.tier} title={r.aihotScore.reason}>
            {formatAihotBadge(r.aihotScore)} · {r.aihotScore.tier}
          </span>
        )}
      </p>
      {r.aihotScore && (
        <section className="hz-aihot-card" aria-label="AIHOT 规则分评估">
          <div className="hz-aihot-card-head">
            <span className="hz-aihot-badge" data-tier={r.aihotScore.tier}>
              {formatAihotBadge(r.aihotScore)} · {r.aihotScore.tier}
            </span>
            <span className="hz-aihot-note">独立于上游 Horizon AI 评分的采购与 GEO 机会评估</span>
          </div>
          {r.aihotScore.reason && <p className="hz-aihot-reason">{r.aihotScore.reason}</p>}
          <div className="hz-aihot-axes">
            {AIHOT_AXIS_LABELS.map((axis) => {
              const val = Math.max(0, Math.min(100, Math.round(r.aihotScore?.axes?.[axis.key] ?? 0)));
              return (
                <div key={axis.key} className="hz-aihot-axis">
                  <span>{axis.label}</span>
                  <strong>{val}</strong>
                </div>
              );
            })}
          </div>
        </section>
      )}
      <div className="hz-reader-actions">
        {r.articleId ? (
          <Link className="hz-primary" to={'/admin/studio/materials/' + r.articleId}>
            <Check size={16} />
            打开新闻材料
          </Link>
        ) : (
          <Button tone="primary" disabled={pending} onClick={() => decide('material', [r])}>
            <FilePlus2 size={16} />
            加入材料库
          </Button>
        )}
        <Button
          disabled={pending}
          aria-pressed={r.state === 'saved'}
          onClick={() => decide(r.state === 'saved' ? 'inbox' : 'saved', [r])}
        >
          <Bookmark size={16} />
          {r.state === 'saved' ? '取消收藏' : '收藏'}
        </Button>
        <button
          className="hz-action"
          disabled={pending}
          onClick={() => decide(r.state === 'dismissed' ? 'inbox' : 'dismissed', [r])}
        >
          {r.state === 'dismissed' ? '移回待看' : '归档'}
        </button>
      </div>
      <section>
        <h3>{ai?.summary ? 'Horizon 摘要' : '来源摘要'}</h3>
        <p>{ai?.summary || r.excerpt || '这条新闻未附摘要，可打开原文核对内容。'}</p>
        {ai?.reason && (
          <>
            <h3>评分依据</h3>
            <p>{ai.reason}</p>
          </>
        )}
        {ai?.tags.length ? (
          <div className="hz-tags">
            {ai.tags.map((tag) => (
              <Link key={tag} to={destination(desk.query, { q: tag, tab: 'all', date: '' })}>
                {tag}
              </Link>
            ))}
          </div>
        ) : null}
        {ai?.blocks.map((b, i) => (
          <div key={i}>
            <h3>{b.heading}</h3>
            <p>{b.excerpt}</p>
            {b.refs.map((id) => {
              const ref = ai.references.find((source) => source.id === id);
              return ref ? (
                <a key={id} className="hz-ref" href={ref.url} target="_blank" rel="noreferrer">
                  {ref.title || ref.url}
                  <ArrowUpRight size={14} />
                </a>
              ) : (
                <small key={id}>批次缺少出处 {id}</small>
              );
            })}
          </div>
        ))}
        {ai?.references.some((s) => !ai.blocks.some((b) => b.refs.includes(s.id))) ? (
          <>
            <h3>补充出处</h3>
            {ai.references
              .filter((s) => !ai.blocks.some((b) => b.refs.includes(s.id)))
              .map((s, i) => (
                <a className="hz-ref" href={s.url} target="_blank" rel="noreferrer" key={i}>
                  {s.title || s.url}
                  <ArrowUpRight size={14} />
                </a>
              ))}
          </>
        ) : null}
      </section>
      <section className="hz-related">
        <h3>用于选题</h3>
        {desk.related.length > 0 && (
          <>
            <p>与已有买家问题共享关键词</p>
            {desk.related.map((match) => (
              <Link
                key={match.id}
                className="hz-ref"
                to={'/admin/studio/pitch?question_id=' + encodeURIComponent(match.id)}
                state={{ referenceLinks: [r.url] }}
              >
                {match.question}
                <ChevronRight size={15} />
              </Link>
            ))}
          </>
        )}
        <div>
          <Selection rows={[r]} />
        </div>
        <p>转选题会带入原文链接。材料入库后仍需核对正文。</p>
      </section>
      <nav className="hz-pager" aria-label="切换报道">
        {index > 0 && (
          <Link to={move(desk.rows[index - 1].id)} preventScrollReset>
            <ChevronLeft size={16} />
            上一篇
          </Link>
        )}
        <span>
          第 {(desk.query.page - 1) * desk.pageSize + index + 1} / {desk.resultCount} 条
        </span>
        {index + 1 < desk.rows.length && (
          <Link to={move(desk.rows[index + 1].id)} preventScrollReset>
            下一篇
            <ChevronRight size={16} />
          </Link>
        )}
      </nav>
    </article>
  );
}

function Browse({ desk }: { desk: Desk }) {
  const { query, pulse, selected, rows: rawRows } = desk;
  const location = useLocation();
  const navigate = useNavigate();
  const urlOrder = new URLSearchParams(location.search).get('order') || String(query.order);
  const rows: SignalWithAihot[] =
    urlOrder === 'aihot'
      ? [...(rawRows as SignalWithAihot[])].sort(
          (a, b) => (b.aihotScore?.total ?? -1) - (a.aihotScore?.total ?? -1),
        )
      : (rawRows as SignalWithAihot[]);
  const [checked, setChecked] = useState<string[]>([]);
  const { busy, run, lastOutcome } = useAdminAction();
  const chosen = rows.filter((r) => checked.includes(r.id));
  const pages = Math.ceil(desk.resultCount / desk.pageSize);
  async function decide(operation: State | 'material', selectedRows: Signal[]) {
    const items = selectedRows.map(({ id, version }) => ({ id, version }));
    const action = { saved: '已收藏', inbox: '已移回待看', dismissed: '已归档', material: '已关联新闻材料' };
    const result = await run<{ articles: string[] }>(
      'POST',
      apiPath + '/decisions',
      { operation, items },
      {
        revalidate: false,
        success: action[operation] + ' ' + items.length + ' 条',
      },
    );
    if (!result) return;
    setChecked([]);
    if (operation === 'material') {
      navigate('/admin/studio?tab=materials&quality=&picks=' + result.articles.join(','));
      return;
    }
    const remains = query.tab === 'all' || query.tab === 'material' || query.tab === operation;
    const affected = new Set(items.map(item => item.id));
    const currentIndex = rows.findIndex(item => item.id === query.id);
    const unselected = (item: Signal) => !affected.has(item.id);
    const next = rows.slice(Math.max(currentIndex, 0)).find(unselected) ?? rows.findLast(unselected);
    navigate(destination(query, { page: query.page, id: remains ? query.id : query.id && next?.id }), {
      preventScrollReset: true,
      replace: true,
    });
  }
  return (
    <>
      <div className="hz-rail" aria-label="雷达概况">
        <div>
          <b>{pulse.inbox}</b> 待看
          <span>
            {pulse.total} 条新闻，来自 {pulse.hosts} 个域名
          </span>
        </div>
        <PublicationDays days={pulse.days} active={query.date} />
        <div>
          {pulse.analyzed ? (
            <>
              <b>{pulse.analyzed}</b> 条有独立评分
            </>
          ) : (
            '按原文日期浏览'
          )}
          <span>{pulse.lastImport ? '上次导入 ' + beijing.format(new Date(pulse.lastImport)) : '尚未导入'}</span>
        </div>
      </div>
      <div className="hz-desk" data-reading={!!query.id && !!selected}>
        <div className="hz-browse">
          <nav aria-label="新闻分组" className="hz-tabs">
            {Object.entries(tabs).map(([key, name]) => (
              <Link
                key={key}
                to={destination(query, { tab: key as Filters['tab'] })}
                aria-current={query.tab === key ? 'page' : undefined}
                preventScrollReset
              >
                {name}
              </Link>
            ))}
          </nav>
          <Form method="get" className="hz-filters" key={JSON.stringify(query)}>
            <input type="hidden" name="tab" value={query.tab} />
            {query.date && <input type="hidden" name="date" value={query.date} />}
            <div>
              <Search size={16} aria-hidden="true" />
              <input
                name="q"
                aria-label="搜索新闻"
                type="search"
                maxLength={160}
                placeholder="搜索标题、来源、摘要或标签"
                defaultValue={query.q}
              />
              <button type="submit">搜索</button>
            </div>
            <select
              name="channel"
              aria-label="新闻渠道"
              defaultValue={query.channel}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
            >
              <option value="">全部渠道</option>
              {desk.origins.map((o) => (
                <option key={o.channel} value={o.channel}>
                  {channels[o.channel]}（{o.count}）
                </option>
              ))}
            </select>
            <select
              name="order"
              aria-label="排序"
              defaultValue={urlOrder}
              onChange={(e) => e.currentTarget.form?.requestSubmit()}
            >
              <option value="latest">最新发布</option>
              <option value="score">评分优先</option>
              <option value="aihot">AIHOT 机会分</option>
              <option value="discussion">随附评论最多</option>
            </select>
          </Form>
          <div className="hz-count">
            <span>
              {query.date && query.date + '　'}
              {desk.resultCount} 条
            </span>
            {rows.length > 0 && chosen.length === 0 && (
              <button type="button" onClick={() => setChecked(rows.slice(0, 12).map((r) => r.id))}>
                {rows.length > 12 ? '选本页前 12 条' : '选中本页'}
              </button>
            )}
            {(query.q || query.date || query.channel) && (
              <Link to={destination(query, { q: '', date: '', channel: '' })}>
                清除筛选
                <X size={14} />
              </Link>
            )}
          </div>
          {chosen.length > 0 && (
            <div className="hz-selection" role="group" aria-label="批量处理">
              <span>已选 {chosen.length} / 12</span>
              <button type="button" onClick={() => setChecked([])}>
                清空
              </button>
              <button type="button" disabled={busy} onClick={() => decide('material', chosen)}>
                加入材料库
              </button>
              <button type="button" disabled={busy} onClick={() => decide('saved', chosen)}>
                收藏
              </button>
              <button type="button" disabled={busy} onClick={() => decide('dismissed', chosen)}>
                归档
              </button>
              <Selection rows={chosen} />
            </div>
          )}
          <ol className="hz-list">
            {rows.map((r) => (
              <li key={r.id} id={'news-' + r.id} data-current={r.id === selected?.id}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={'选择 ' + r.title}
                    checked={checked.includes(r.id)}
                    disabled={busy || (chosen.length === 12 && !checked.includes(r.id))}
                    onChange={(e) =>
                      setChecked(e.target.checked ? [...checked, r.id] : checked.filter((id) => id !== r.id))
                    }
                  />
                </label>
                <Link
                  to={destination(query, { id: r.id, page: query.page })}
                  preventScrollReset
                  aria-current={r.id === selected?.id ? 'true' : undefined}
                >
                  <span>
                    <span>{r.host}</span>
                    <time dateTime={r.publishedAt}>{beijing.format(new Date(r.publishedAt))}</time>
                  </span>
                  <strong>{r.title}</strong>
                  <div className="hz-list-badges">
                    {r.analysis?.score != null && <small>评分 {r.analysis.score.toFixed(1)}</small>}
                    {r.aihotScore && (
                      <span
                        className="hz-aihot-badge"
                        data-tier={r.aihotScore.tier}
                        title={r.aihotScore.reason}
                      >
                        {formatAihotBadge(r.aihotScore)}
                      </span>
                    )}
                    {r.readings.length > 1 && <small>多套分析</small>}
                    {r.articleId && <small>已入库</small>}
                  </div>
                </Link>
              </li>
            ))}
          </ol>
          {!rows.length && (
            <div className="hz-nothing">
              <h2>{pulse.total ? '当前分组没有匹配结果' : '从第一次导入开始'}</h2>
              <p>
                {pulse.total
                  ? '切回全部新闻，或换一个搜索词。'
                  : '选择本机 Horizon 批次或新闻文件，先核对线索，再转入材料库。'}
              </p>
              {pulse.total > 0 && (
                <Link to={radarPath + '?tab=all'}>
                  浏览全部新闻
                  <ArrowRight size={16} />
                </Link>
              )}
            </div>
          )}
          {pages > 1 && (
            <nav className="hz-pages" aria-label="新闻翻页">
              {query.page > 1 && (
                <Link to={destination(query, { page: query.page - 1 })}>
                  <ChevronLeft size={16} />
                  上一页
                </Link>
              )}
              <span>
                {query.page} / {pages}
              </span>
              {query.page < pages && (
                <Link to={destination(query, { page: query.page + 1 })}>
                  下一页
                  <ChevronRight size={16} />
                </Link>
              )}
            </nav>
          )}
        </div>
        {selected && (
          <Reader
            key={selected.id + '-' + selected.version}
            signal={selected}
            desk={desk}
            pending={busy}
            decide={decide}
          />
        )}
        {query.id && !selected && (
          <p className="hz-stale" role="status">
            所选新闻已离开本页。请从列表重新选择。
          </p>
        )}
      </div>
      {lastOutcome && lastOutcome.status !== 'saved' && <p role="alert">{lastOutcome.message}</p>}
    </>
  );
}

export default function Horizon({ loaderData }: { loaderData: Awaited<ReturnType<typeof loader>> }) {
  const { desk, catalog } = loaderData;
  const { id, ...filters } = desk.query;
  return (
    <AdminPage title="新闻雷达" actions={<Imports {...catalog} />}>
      <Browse key={JSON.stringify(filters)} desk={desk} />
      {desk.batches.length > 0 && (
        <details className="hz-history">
          <summary>最近导入记录</summary>
          {desk.batches.map((b) => (
            <div key={b.createdAt + b.label}>
              <span>
                {beijing.format(new Date(b.createdAt))}　{b.label}
              </span>
              <span>
                读取 {b.received}，新增 {b.added}，更新 {b.refreshed}，已见或合并{' '}
                {b.received - b.added - b.refreshed - b.skipped}，跳过 {b.skipped}
              </span>
            </div>
          ))}
        </details>
      )}
    </AdminPage>
  );
}
