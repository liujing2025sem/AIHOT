import { useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { pulseSchema, type Pulse } from '../contract.ts';
import { radarPath } from '../module.ts';
import { Landscape } from './landscape.tsx';
import './overview.css';

export const beijing = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'Asia/Shanghai',
});

export function PublicationDays({ days, active }: { days: Pulse['days']; active?: string }) {
  if (!days.length) return null;
  const high = Math.max(1, ...days.map((d) => d.count));
  return (
    <div className="hz-days">
      <div className="hz-bars" role="group" aria-label="按原文发布日期浏览">
        {days.map((d) => {
          const description = d.date + '，' + d.count + ' 条';
          return (
            <Link
              key={d.date}
              to={radarPath + '?tab=all&date=' + d.date}
              aria-current={d.date === active ? 'date' : undefined}
              title={description}
              aria-label={description}
            >
              <span style={{ height: (d.count * 100) / high + '%' }} data-empty={!d.count} />
            </Link>
          );
        })}
      </div>
      <div className="hz-range">
        <span>{days[0].date.slice(5).replace('-', '/')}</span>
        <span>按原文发布日期</span>
        <span>{days.at(-1)!.date.slice(5).replace('-', '/')}</span>
      </div>
    </div>
  );
}

export default function Overview({ data }: { data: unknown }) {
  const pulse = pulseSchema.parse(data);
  const [date, choose] = useState('');
  const day = pulse.days.find((d) => d.date === date);
  const headlines = day ? day.leads : pulse.recent;
  const link = day ? '?tab=all&date=' + day.date : '?order=score';
  return (
    <section className="hz-overview" aria-labelledby="hz-home-title">
      <div className="hz-stage">
        <div className="hz-panel-title">
          <h2 id="hz-home-title">
            <span lang="en">HORIZON</span>新闻雷达
          </h2>
          <Link to={radarPath}>
            {pulse.total ? '进入雷达' : '导入新闻'}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        {pulse.total > 0 ? (
          <>
            <div className="hz-reading">
              <Link to={radarPath}>
                <b>{pulse.inbox.toLocaleString('zh-CN')}</b>待看
              </Link>
              <span>{pulse.hosts} 个来源域名</span>
              <Link to={radarPath + '?tab=saved'}>{pulse.saved} 已收藏</Link>
              <Link to={radarPath + '?tab=material'}>{pulse.linked} 已入库</Link>
            </div>
            <Landscape key={pulse.days[0].date} days={pulse.days} selected={day?.date} choose={choose} />
          </>
        ) : (
          <p className="hz-empty">导入 Horizon 批次或结果文件，查看原始报道，再决定是否选用。</p>
        )}
      </div>
      {headlines.length || day ? (
        <div className="hz-recent" aria-live="polite">
          <h3>
            {day ? (
              <>
                {day.date.slice(5).replace('-', '/')} 发布 · {day.count} 条
                <button type="button" onClick={() => choose('')}>
                  返回待看
                </button>
              </>
            ) : pulse.recent.some((r) => r.score !== null) ? (
              '待看 · 评分优先'
            ) : (
              '最新报道'
            )}
          </h3>
          {!headlines.length && <p className="hz-empty">已导入的新闻中没有这一天的报道。</p>}
          <ol>
            {headlines.map((r) => (
              <li key={r.id}>
                <Link to={radarPath + link + '&id=' + r.id}>
                  <time dateTime={r.publishedAt}>{beijing.format(new Date(r.publishedAt)).split(' ')[0]}</time>
                  <strong>{r.title}</strong>
                  <small>{r.host}</small>
                  {r.score !== null && <em>{r.score.toFixed(1)}</em>}
                  <ChevronRight aria-hidden="true" size={16} />
                </Link>
              </li>
            ))}
          </ol>
        </div>
      ) : (
        pulse.total > 0 && (
          <p className="hz-empty">
            待看列表已清空。<Link to={radarPath + '?tab=saved'}>查看已收藏的新闻</Link>
          </p>
        )
      )}
    </section>
  );
}
