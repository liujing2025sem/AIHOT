import { useId, useState } from 'react';
import { Link } from 'react-router';
import { ArrowUpRight } from 'lucide-react';
import type { Pulse } from '../contract.ts';
import { radarPath } from '../module.ts';

type Days = Pulse['days'];
const dayLabel = (date: string) => date.slice(5).replace('-', '/');
const readDay = (date: string) => radarPath + '?tab=all&date=' + date;

function profile(days: Days) {
  const high = Math.max(1, ...days.map((day) => day.count));
  const step = 650 / (days.length - 1);
  const points = days.map(({ count }, i) => ({ x: 35 + i * step, y: 181 - (123 * count) / high }));
  const edge = points
    .map(({ x, y }, i) => {
      if (!i) return `M${x},${y}`;
      const half = x - step / 2;
      return `C${half},${points[i - 1].y} ${half},${y} ${x},${y}`;
    })
    .join(' ');
  return { points, edge };
}

function Surface({ days, index }: { days: Days; index: number }) {
  const id = useId();
  const { edge, points } = profile(days);
  const { x, y } = points[index];
  return (
    <svg
      viewBox="0 0 720 212"
      preserveAspectRatio="none"
      aria-hidden="true"
      focusable="false"
      className="hz-surface"
    >
      <defs>
        <linearGradient id={id + 'glass'} x1="0" x2="0" y1="0" y2="1">
          <stop stopColor="var(--hz-crest)" stopOpacity=".87" />
          <stop offset=".68" stopColor="var(--hz-tone)" stopOpacity=".66" />
          <stop offset="1" stopColor="var(--hz-tone)" stopOpacity=".03" />
        </linearGradient>
        <linearGradient id={id + 'light'} x1="0" x2="1" y1="0" y2=".25">
          <stop stopColor="var(--hz-crest)" stopOpacity=".65" />
          <stop offset=".45" stopColor="var(--hz-crest)" stopOpacity=".17" />
          <stop offset=".83" stopColor="var(--hz-tone)" stopOpacity=".5" />
          <stop offset="1" stopColor="var(--hz-tone)" stopOpacity=".1" />
        </linearGradient>
        <path id={id + 'ridge'} d={edge} />
      </defs>
      <g stroke="var(--hz-tone)" strokeWidth=".7" opacity=".14">
        {points.map((p) => (
          <path key={p.x} d={`M${p.x},195 l26,-73`} />
        ))}
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path key={i} d={`M${17 + i * 5},${193 - 13 * i}h686`} />
        ))}
      </g>
      <g transform="translate(18 -28)">
        <path d={edge + ' V181 H35Z'} fill={`url(#${id}light)`} />
      </g>
      <g fill="none" stroke="var(--hz-tone)" strokeWidth=".8">
        {Array.from({ length: 17 }, (_, i) => (
          <use
            key={i}
            href={'#' + id + 'ridge'}
            transform={`translate(${i * 1.125} ${-i * 1.75})`}
            opacity={i === 16 ? 0.7 : 0.21}
          />
        ))}
      </g>
      <path d={edge + ' V181 H35Z'} fill={`url(#${id}glass)`} />
      <use href={'#' + id + 'ridge'} stroke="var(--hz-tone)" strokeWidth="1.7" fill="none" />
      <g fill="var(--hz-tone)">
        {points.map((p) => (
          <circle key={p.x} cx={p.x} cy={p.y} r="2.4" />
        ))}
        <path d={`M${x},${y - 15} V194`} stroke="var(--hz-tone)" strokeWidth="1" strokeDasharray="3 3" />
        <circle cx={x} cy={y} r="10" opacity=".17" />
        <circle cx={x} cy={y} r="5.5" stroke="var(--surface)" strokeWidth="2" />
      </g>
    </svg>
  );
}

export function Landscape({
  days,
  selected,
  choose,
}: {
  days: Days;
  selected?: string;
  choose: (day: string) => void;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const index = hover ?? (selected ? days.findIndex((d) => d.date === selected) : days.length - 1);
  const focus = days[index];
  return (
    <div className="hz-landscape">
      <div className="hz-terrain">
        <Surface days={days} index={index} />
        <div role="group" aria-label="按发布日期联动新闻列表" onPointerLeave={() => setHover(null)}>
          {days.map((day, i) => (
            <button
              key={day.date}
              type="button"
              aria-pressed={selected === day.date}
              data-focus={index === i}
              aria-label={day.date + '，' + day.count + ' 条'}
              onPointerEnter={() => setHover(i)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => choose(day.date === selected ? '' : day.date)}
            >
              <span>{day.date.slice(-2)}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="hz-caption">
        <span>
          {dayLabel(days[0].date)} – {dayLabel(days.at(-1)!.date)}　选日期看报道
        </span>
        <Link to={readDay(focus.date)} aria-live="polite">
          {dayLabel(focus.date)}　{focus.count} 条<ArrowUpRight size={15} />
        </Link>
      </div>
    </div>
  );
}
