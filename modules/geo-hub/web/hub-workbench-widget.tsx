import { Link } from 'react-router';
import { ArrowUpRight } from 'lucide-react';
import { GEO_PILLARS } from './hub-matcher.tsx';
import './geo-hub.css';

interface WidgetPillar {
  id: string;
  count: number;
  avgScore?: number;
}

interface NormalizedWidgetData {
  totalArticles: number;
  targetCount: number;
  avgGeoScore: number;
  passRatePct: number;
  kbRecordCount: number;
  pillars: WidgetPillar[];
}

function asNumber(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function normalizeWidgetData(raw: unknown): NormalizedWidgetData {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const stats =
    obj.stats && typeof obj.stats === 'object' ? (obj.stats as Record<string, unknown>) : obj;
  const audit =
    obj.richMediaAudit && typeof obj.richMediaAudit === 'object'
      ? (obj.richMediaAudit as Record<string, unknown>)
      : obj.audit && typeof obj.audit === 'object'
        ? (obj.audit as Record<string, unknown>)
        : {};

  const pillarRaw = Array.isArray(obj.pillars)
    ? obj.pillars
    : Array.isArray(obj.pillarHeatmap)
      ? obj.pillarHeatmap
      : [];

  const pillarLookup = new Map<string, WidgetPillar>();
  for (const item of pillarRaw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id === 'string') {
      pillarLookup.set(rec.id, {
        id: rec.id,
        count: asNumber(rec.count, 0),
        avgScore: asNumber(rec.avgScore, 0),
      });
    }
  }

  const rawPassRate = obj.richMediaAuditPassRate ?? audit.passRatePct ?? obj.passRatePct;
  const passRatePct =
    typeof rawPassRate === 'number' && Number.isFinite(rawPassRate)
      ? Math.round(rawPassRate <= 1 && rawPassRate > 0 ? rawPassRate * 100 : rawPassRate)
      : 0;

  return {
    totalArticles: asNumber(
      obj.publishedArticles ?? stats.totalArticles ?? obj.totalArticles ?? obj.total,
      0,
    ),
    targetCount: asNumber(obj.targetCount, 200),
    avgGeoScore: Math.round(asNumber(stats.avgGeoScore ?? obj.avgGeoScore, 0)),
    passRatePct,
    kbRecordCount: asNumber(stats.kbRecordCount ?? obj.kbRecordCount, 0),
    pillars: GEO_PILLARS.map((def) => pillarLookup.get(def.id) ?? { id: def.id, count: 0, avgScore: 0 }),
  };
}

export default function HubWorkbenchWidget({ data }: { data: unknown }) {
  const metrics = normalizeWidgetData(data);
  const maxPerPillar = Math.max(20, ...metrics.pillars.map((p) => p.count));

  return (
    <section className="gh-widget" aria-labelledby="gh-widget-heading">
      <div className="gh-widget-head">
        <h2 id="gh-widget-heading" className="gh-widget-title">
          <span className="gh-widget-tag">GEO HUB</span>
          工程知识库与 200 篇资产矩阵
        </h2>
        <div className="gh-widget-nav">
          <Link to="/hub">
            客户端 Hub
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
          <Link to="/admin/geo-hub">
            进入指挥台
            <ArrowUpRight size={14} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div className="gh-widget-kpis">
        <div className="gh-widget-kpi">
          <span>已发布工程指南</span>
          <strong>
            {metrics.totalArticles} / {metrics.targetCount}
          </strong>
        </div>
        <div className="gh-widget-kpi">
          <span>平均 GEO 分</span>
          <strong>{metrics.avgGeoScore || '—'}</strong>
        </div>
        <div className="gh-widget-kpi">
          <span>富媒体质检率</span>
          <strong>{metrics.passRatePct ? `${metrics.passRatePct}%` : '—'}</strong>
        </div>
        <div className="gh-widget-kpi">
          <span>KB 证据记录</span>
          <strong>{metrics.kbRecordCount.toLocaleString()}</strong>
        </div>
      </div>

      <div className="gh-widget-body">
        <div className="gh-widget-spark" role="navigation" aria-label="10 大支柱文章覆盖分布">
          {metrics.pillars.map((p) => {
            const def = GEO_PILLARS.find((d) => d.id === p.id);
            const heightPct = Math.round((p.count / maxPerPillar) * 100);
            return (
              <Link
                key={p.id}
                to={`/admin/geo-hub?pillar=${p.id}`}
                className="gh-widget-pillar-bar"
                title={`${p.id} ${def?.labelZh ?? ''} · ${p.count} 篇${p.avgScore ? ` · 均分 ${Math.round(p.avgScore)}` : ''}`}
              >
                <div className="gh-widget-pillar-col">
                  <span style={{ height: `${Math.max(4, heightPct)}%` }} />
                </div>
                <small>{p.id}</small>
              </Link>
            );
          })}
        </div>
      </div>
    </section>
  );
}
