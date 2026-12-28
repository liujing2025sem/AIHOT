import { useEffect, useMemo, useState } from 'react';
import { Link, useLoaderData, type LoaderFunctionArgs } from 'react-router';
import { ArrowUpRight, Bot, Search } from 'lucide-react';
import { adminGet } from '@aihot/web/lib/admin.server';
import { apiGet } from '@aihot/web/lib/api.server';
import { AdminPage, ButtonLink, Card, Stat } from '@aihot/web/features/admin/ui';
import { GEO_PILLARS, type HubArticleSummary, type HubListResponse, type HubStats } from './hub-matcher.tsx';
import './geo-hub.css';

type ScoreTier = 'A+' | 'A' | 'B' | 'C' | string;
interface HorizonSignal { id: string; title: string; host?: string; upstreamScore?: number | null; aihotScore: { total: number; tier: ScoreTier; pillarId: string; reason: string }; }
interface AdminSummary extends Partial<HubStats> { totalArticles?: number; publishedArticles?: number; targetCount?: number; richMediaAuditPassRate?: number; horizonTopSignals?: unknown[]; }
interface GeoGameReport { slug: string; subject: string; gameEquilibriumScore: number; goodhartStatus: 'CLEAN' | 'SUSPICIOUS' | 'GAMING_DETECTED'; weakestFacet: string; highestImpactPassage: string; }
interface GeoGame { articleCount: number; averageGameEquilibriumScore: number; averageNashBalanceScore: number; averageMinMaxRegret: number; goodhartCleanRate: number; averageInformationGainScore: number; fanOutHeatmap: Array<{ facetId: string; averageCoverage: number; coveredCount: number }>; reports: GeoGameReport[]; highestRoiUpgradeCandidates: Array<{ slug: string; subject: string; passageId: string; heading: string; roi: number; marginalImpact: number; recommendation: string }>; attributionCoverage?: { evaluatedArticles: number; totalArticles: number }; measurementState: 'proxy_only' | 'not_measured'; }
interface Benchmark { articleCount: number; averageScore: number; medianScore: number; liftScore: number; aioGeoScore: number; attentionRagScore: number; }
interface LoaderData { adminSummary: AdminSummary; allArticles: HubArticleSummary[]; listStats: HubStats | null; }

function isRecord(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null; }
function numberIn(value: unknown, min = 0, max = 100, fallback = 0): number { return typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback; }
function integerIn(value: unknown, fallback = 0): number { return Math.max(0, Math.floor(numberIn(value, 0, Number.MAX_SAFE_INTEGER, fallback))); }
function textIn(value: unknown, fallback = ''): string { return typeof value === 'string' ? value : fallback; }
function parseGoodhartStatus(value: unknown): GeoGameReport['goodhartStatus'] { return value === 'GAMING_DETECTED' || value === 'SUSPICIOUS' ? value : 'CLEAN'; }
function parseHorizonSignal(value: unknown): HorizonSignal | null {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.title !== 'string' || !isRecord(value.aihotScore)) return null;
  const score = value.aihotScore;
  return { id: value.id, title: value.title, host: textIn(value.host) || undefined, upstreamScore: typeof value.upstreamScore === 'number' ? value.upstreamScore : null, aihotScore: { total: numberIn(score.total), tier: textIn(score.tier, 'C'), pillarId: textIn(score.pillarId, 'P10'), reason: textIn(score.reason, 'No reason supplied') } };
}
function parseGeoGame(value: unknown): GeoGame | null {
  if (!isRecord(value)) return null;
  const rows = Array.isArray(value.fanOutHeatmap) ? value.fanOutHeatmap.filter(isRecord).map((row) => ({ facetId: textIn(row.facetId, 'unknown'), averageCoverage: numberIn(row.averageCoverage), coveredCount: integerIn(row.coveredCount) })) : [];
  const reports: GeoGameReport[] = Array.isArray(value.reports) ? value.reports.filter(isRecord).map((row) => ({ slug: textIn(row.slug), subject: textIn(row.subject, 'Article'), gameEquilibriumScore: numberIn(row.gameEquilibriumScore), goodhartStatus: parseGoodhartStatus(row.goodhartStatus), weakestFacet: textIn(isRecord(row.fanOut) && Array.isArray(row.fanOut.weakestFacetGaps) && isRecord(row.fanOut.weakestFacetGaps[0]) ? row.fanOut.weakestFacetGaps[0].facetId : undefined, 'unknown'), highestImpactPassage: textIn(isRecord(row.counterfactualAttribution) && Array.isArray(row.counterfactualAttribution.upgradeTargets) && isRecord(row.counterfactualAttribution.upgradeTargets[0]) ? row.counterfactualAttribution.upgradeTargets[0].heading : undefined, 'No passage identified') })) : [];
  const candidates = Array.isArray(value.highestRoiUpgradeCandidates) ? value.highestRoiUpgradeCandidates.filter(isRecord).map((row) => ({ slug: textIn(row.slug), subject: textIn(row.subject, 'Article'), passageId: textIn(row.passageId), heading: textIn(row.heading, 'Upgrade target'), roi: numberIn(row.roi), marginalImpact: numberIn(row.marginalImpact), recommendation: textIn(row.recommendation, 'Add one self-contained, evidenced decision passage.') })).filter((row) => row.slug) : [];
  if (!reports.length && integerIn(value.articleCount) === 0) return null;
  const rawRate = numberIn(value.goodhartAttackCleanRate ?? value.goodhartCleanRate, 0, 100, 0);
  return { articleCount: integerIn(value.articleCount, reports.length), averageGameEquilibriumScore: numberIn(value.averageGameEquilibriumScore ?? value.gameEquilibriumScore), averageNashBalanceScore: numberIn(value.averageNashBalanceScore ?? value.nashBalanceScore), averageMinMaxRegret: numberIn(value.averageMinMaxRegret ?? value.minMaxRegret), goodhartCleanRate: rawRate <= 1 ? rawRate : rawRate / 100, averageInformationGainScore: numberIn(value.averageInformationGainScore ?? value.averageInformationGain), fanOutHeatmap: rows, reports, highestRoiUpgradeCandidates: candidates, attributionCoverage: isRecord(value.attributionCoverage) ? { evaluatedArticles: integerIn(value.attributionCoverage.evaluatedArticles), totalArticles: integerIn(value.attributionCoverage.totalArticles, integerIn(value.articleCount)) } : undefined, measurementState: value.measurementState === 'not_measured' ? 'not_measured' : 'proxy_only' };
}
function parseBenchmark(value: unknown): Benchmark | null { if (!isRecord(value)) return null; const source = isRecord(value.summary) ? value.summary : isRecord(value.corpus) ? value.corpus : value; const count = integerIn(source.articleCount ?? source.totalArticles); if (!count) return null; const dimensions = isRecord(source.dimensionAverages) ? source.dimensionAverages : {}; const nested = isRecord(source.dimensions) ? source.dimensions : {}; const dimension = (key: string, max: number) => numberIn(dimensions[key] ?? (isRecord(nested[key]) ? nested[key].score ?? nested[key].avg : undefined), 0, max); return { articleCount: count, averageScore: numberIn(source.averageScore), medianScore: numberIn(source.medianScore, 0, 100, numberIn(source.averageScore)), liftScore: dimension('lift', 35), aioGeoScore: dimension('aioGeo', 35), attentionRagScore: dimension('attentionRag', 30) }; }

export async function loader({ request }: LoaderFunctionArgs): Promise<LoaderData> {
  const [adminSummary, list] = await Promise.all([adminGet<AdminSummary>(request, '/api/admin/geo-hub'), apiGet<HubListResponse>('/api/v1/hub/articles?page=1&pageSize=100&sort=score', { signal: request.signal }).catch(() => null)]);
  const allArticles = list?.items ?? [];
  return { adminSummary, allArticles, listStats: list?.stats ?? null };
}
export const meta = () => [{ title: 'GEO 知识库指挥台 · Chipshow Studio' }];

export default function HubAdmin() {
  const { adminSummary, allArticles, listStats } = useLoaderData<typeof loader>();
  const [query, setQuery] = useState('');
  const [benchmark, setBenchmark] = useState<Benchmark | null>(null);
  const [geoGame, setGeoGame] = useState<GeoGame | null>(null);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/admin/geo-hub/benchmark', { signal: controller.signal }).then((response) => response.ok ? response.json() : null).then((value) => setBenchmark(parseBenchmark(value))).catch((error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) setBenchmark(null); });
    fetch('/api/admin/geo-hub/geo-game', { signal: controller.signal }).then((response) => response.ok ? response.json() : null).then((value) => { setGeoGame(parseGeoGame(value)); setLoading(false); }).catch((error: unknown) => { if (!(error instanceof DOMException && error.name === 'AbortError')) setLoading(false); });
    return () => controller.abort();
  }, []);
  const stats = listStats ?? { totalArticles: integerIn(adminSummary.totalArticles), avgGeoScore: numberIn(adminSummary.avgGeoScore), totalTables: 0, totalMediaLinks: 0, totalFigures: 0, kbRecordCount: integerIn(adminSummary.kbRecordCount) };
  const target = integerIn(adminSummary.targetCount, 200);
  const signals = (adminSummary.horizonTopSignals ?? []).map(parseHorizonSignal).filter((signal): signal is HorizonSignal => signal !== null).slice(0, 6);
  const filteredArticles = useMemo(() => { const q = query.trim().toLowerCase(); return allArticles.filter((article) => !q || [article.titleEn, article.titleZh, article.slug, article.buyerPersona].some((field) => field.toLowerCase().includes(q))); }, [allArticles, query]);
  const weakest = geoGame?.fanOutHeatmap.reduce((current, row) => row.averageCoverage < current.averageCoverage ? row : current, geoGame.fanOutHeatmap[0]);
  const cleanRate = geoGame ? Math.round(geoGame.goodhartCleanRate * 1000) / 10 : 0;
  const humanStages: Array<{ label: string; score: number | null; state: 'proxy' | 'unknown'; gap: string; action: string }> = [
    { label: 'Attention', score: geoGame?.measurementState === 'proxy_only' ? geoGame.fanOutHeatmap.reduce((sum, row) => sum + row.averageCoverage, 0) / Math.max(1, geoGame.fanOutHeatmap.length) : null, state: geoGame?.measurementState === 'proxy_only' ? 'proxy' : 'unknown', gap: weakest ? `Prioritise ${weakest.facetId}` : 'Coverage is unknown', action: 'Review the weakest query facet' },
    { label: 'Comprehension', score: null, state: 'unknown', gap: 'A corpus baseline is required to measure novelty', action: 'Open the source passage' },
    { label: 'Trust', score: null, state: 'unknown', gap: 'Not calibrated to observed claim-local evidence', action: 'Inspect claim-local evidence' },
    { label: 'Action', score: null, state: 'unknown', gap: 'No observed task completion or sales-confirmed outcome', action: 'Keep for later review' },
  ];
  return <AdminPage title="GEO 知识库与内容指挥台" subtitle="将 Horizon 雷达、证据核验和可解释的 GEO 结构代理放在同一个运营视图里。" actions={<><a href="/api/v1/agent/hub" target="_blank" rel="noopener noreferrer" className="gh-btn gh-btn-sm"><Bot size={14} aria-hidden="true" />Agent MD index</a><ButtonLink size="sm" tone="primary" to="/hub">Open client Hub <ArrowUpRight size={14} aria-hidden="true" /></ButtonLink></>}>
    <div className="gh-admin"><div className="gh-admin-stack">
      <div className="gh-admin-kpis"><Stat label="Published engineering guides" value={`${stats.totalArticles} / ${target}`} hint={`${Math.min(100, Math.round(stats.totalArticles / Math.max(1, target) * 100))}% of target`} /><Stat label="Average GEO score" value={`${stats.avgGeoScore} / 100`} hint="Content structure score" /><Stat label="KB evidence records" value={stats.kbRecordCount.toLocaleString()} hint="Indexed engineering records" /><Stat label="Horizon signals" value={signals.length.toString()} hint="Source-linked radar entries" /></div>
      <Card title="LIFT / AIO-GEO / Attention-RAG benchmark" right={benchmark ? <span className="gh-mono">{benchmark.articleCount} inputs · median {benchmark.medianScore}</span> : <span className="gh-mono">{loading ? 'Loading…' : 'Unavailable'}</span>}>{benchmark ? <div className="gh-game-kpis"><div className="gh-game-kpi"><span>Corpus average</span><strong className="gh-mono">{benchmark.averageScore.toFixed(1)} / 100</strong><small>Benchmark input, not business outcome</small></div><div className="gh-game-kpi"><span>LIFT proxy</span><strong className="gh-mono">{benchmark.liftScore.toFixed(1)} / 35</strong><small>Attention and comprehension structure</small></div><div className="gh-game-kpi"><span>AIO-GEO proxy</span><strong className="gh-mono">{benchmark.aioGeoScore.toFixed(1)} / 35</strong><small>Answer and evidence structure</small></div><div className="gh-game-kpi"><span>Attention-RAG proxy</span><strong className="gh-mono">{benchmark.attentionRagScore.toFixed(1)} / 30</strong><small>Retrieval support structure</small></div></div> : <p className="gh-game-empty">Benchmark data is unavailable. No score is inferred.</p>}</Card>
      <Card title="GEO Game-Theory v3 command deck" right={<span className="gh-mono">{geoGame ? String(geoGame.articleCount) + ' inputs' : loading ? 'Loading…' : 'Unavailable'}</span>}>
        {geoGame?.measurementState === 'proxy_only' ? (
          <div className="gh-game-deck">
            <p className="gh-game-proof-note">Deterministic white-box proxies only. They do not represent search rank, traffic, inquiries, revenue, or private platform weights.</p>
            <div className="gh-game-kpis">
              <div className="gh-game-kpi"><span>Proxy equilibrium average</span><strong className="gh-mono">{geoGame.averageGameEquilibriumScore.toFixed(1)} / 100</strong><small>Structure proxy</small></div>
              <div className="gh-game-kpi"><span>Cross-engine spread</span><strong className="gh-mono">{geoGame.averageNashBalanceScore.toFixed(1)} / 100</strong><small>Cross-lens spread {geoGame.averageMinMaxRegret.toFixed(1)} pts</small></div>
              <div className="gh-game-kpi"><span>Lexical novelty proxy</span><strong className="gh-mono">{geoGame.averageInformationGainScore.toFixed(1)} / 100</strong><small>No corpus baseline supplied</small></div>
              <div className="gh-game-kpi"><span>Goodhart clean rate</span><strong className="gh-mono">{cleanRate.toFixed(1)}%</strong><small>Detector signal only</small></div>
            </div>
            <section className="gh-game-human-rail" aria-labelledby="human-rail-title">
              <div className="gh-game-panel-head"><h3 id="human-rail-title">Attention → comprehension → trust → action</h3><span>Pause, review, or defer</span></div>
              <p className="gh-game-proof-note">These four signals are content-structure proxies. They do not represent user emotion, search rank, inquiries, or revenue.</p>
              <div className="gh-game-human-grid">{humanStages.map((stage) => <div key={stage.label} className="gh-game-human-stage"><div className="gh-game-row-head"><strong>{stage.label}</strong><span className="gh-mono">{stage.score === null ? 'UNMEASURED' : String(Math.round(stage.score)) + ' / 100 ' + stage.state}</span></div><div className="gh-audit-track"><div className="gh-audit-fill" style={{ width: (stage.score === null ? 0 : Math.max(0, Math.min(100, stage.score))) + '%' }} /></div><small>{stage.gap}</small><span className="gh-clear-link">{stage.action}</span></div>)}</div>
              <details className="gh-game-care-note"><summary>Human-agency guardrails</summary><ul><li>You can stop on the current version and return later.</li><li>Important compliance, procurement, and publishing actions still require human confirmation.</li><li>Unknown or unsupported claims remain visible as unknown.</li></ul></details>
            </section>
            <div className="gh-game-split">
              <section className="gh-game-panel"><div className="gh-game-panel-head"><h3>Query fan-out coverage</h3><span className="gh-mono">Weakest {weakest?.facetId ?? 'unknown'}</span></div>{geoGame.fanOutHeatmap.map((row) => <div key={row.facetId} className="gh-game-facet-row"><div className="gh-game-row-head"><span>{row.facetId}</span><strong className="gh-mono">{row.averageCoverage.toFixed(1)}%</strong></div><div className="gh-audit-track"><div className="gh-audit-fill" style={{ width: row.averageCoverage + '%' }} /></div><small>{row.coveredCount} / {geoGame.articleCount} at ≥50%</small></div>)}</section>
              <section className="gh-game-panel"><div className="gh-game-panel-head"><h3>Counterfactual impact proxy</h3><span>No traffic or revenue claim</span></div>{geoGame.highestRoiUpgradeCandidates.length ? <ul className="gh-game-upgrade-list">{geoGame.highestRoiUpgradeCandidates.slice(0, 6).map((candidate) => <li key={candidate.slug + '-' + candidate.passageId}><strong>{candidate.subject}</strong><span>{candidate.heading}</span><small>{candidate.recommendation}</small></li>)}</ul> : <p className="gh-game-empty">No leave-one-out candidate returned.</p>}</section>
            </div>
          </div>
        ) : <p className="gh-game-empty">{loading ? 'Loading /api/admin/geo-hub/geo-game…' : 'The GEO game endpoint is unavailable. No score is inferred.'}</p>}
      </Card>
      <Card title="Horizon radar leads" right={<Link to="/admin/horizon?order=aihot" className="gh-admin-links">Open radar <ArrowUpRight size={13} /></Link>}>{signals.length ? <div className="gh-admin-table-wrap"><table className="gh-admin-table"><thead><tr><th>AIHOT proxy</th><th>Signal</th><th>Reason</th><th>Open</th></tr></thead><tbody>{signals.map((signal) => <tr key={signal.id}><td><span className="gh-score-badge" data-tier={signal.aihotScore.tier}>{signal.aihotScore.total} · {signal.aihotScore.pillarId}</span></td><td><strong>{signal.title}</strong>{signal.host ? <div className="gh-game-subline">{signal.host}</div> : null}</td><td>{signal.aihotScore.reason}</td><td><Link to={`/admin/horizon?tab=all&id=${encodeURIComponent(signal.id)}`}>Open radar</Link></td></tr>)}</tbody></table></div> : <p className="gh-game-empty">No source-linked Horizon signals are ready.</p>}</Card>
      <Card title="Article library" right={<span className="gh-mono">{filteredArticles.length} shown</span>}><label className="gh-admin-search"><Search size={15} aria-hidden="true" /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search title, slug, or buyer role" /></label><div className="gh-admin-table-wrap"><table className="gh-admin-table"><thead><tr><th>Pillar</th><th>Title</th><th>Score</th><th>Assets</th><th>Open</th></tr></thead><tbody>{filteredArticles.slice(0, 100).map((article) => <tr key={article.slug}><td>{article.pillarId}</td><td><strong>{article.titleEn}</strong><div className="gh-game-subline">{article.titleZh}</div></td><td className="gh-mono">{article.geoScore} · {article.scoreTier}</td><td className="gh-mono">{article.tableCount}T · {article.figureCount}F · {article.mediaLinkCount}M · {article.faqCount}Q</td><td><div className="gh-admin-links"><Link to={`/hub/${article.slug}`}>Hub</Link>{article.draftId ? <Link to={`/admin/studio/drafts/${encodeURIComponent(article.draftId)}`}>Draft</Link> : null}</div></td></tr>)}</tbody></table></div></Card>
    </div></div>
  </AdminPage>;
}
