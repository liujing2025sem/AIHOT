import { SITE } from "@aihot/site";
import { ACTIVE_PACK } from "@aihot/site/pack";
import { Form, Link, useNavigate, useSearchParams } from "react-router";
import type { Route } from "./+types/sources";
import type { AdminSources } from "@aihot/contracts/admin";
import type { SourceCatalogResponse } from "@aihot/contracts/source-catalog";
import { adminGet } from "../../lib/admin.server";
import { num } from "../../features/admin/format";
import { HEALTH_LABEL, KIND_LABEL, MODE_LABEL } from "../../features/admin/labels";
import { SourceCatalogPanel } from "../../features/admin/source-catalog-panel";
import { AdminPage, Badge, ButtonLink, Card, DataTable, Dot, FilterChips, healthTone, Input, Pager, Select, Stat, Time } from "../../features/admin/ui";

const CATALOG_QUERY_KEYS = ["q", "region", "category", "customerColumn", "stage", "verificationStatus", "tab"] as const;
const CRAWL_QUERY_KEYS = ["q", "kind", "health", "mode", "enabled", "page"] as const;

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const view = url.searchParams.get("view") === "catalog" ? "catalog" : "crawl";

  const crawlParams = new URLSearchParams();
  const catalogParams = new URLSearchParams();
  if (view === "catalog") {
    for (const key of CATALOG_QUERY_KEYS) {
      const value = url.searchParams.get(key);
      if (value) catalogParams.set(key, value);
    }
  } else {
    for (const key of CRAWL_QUERY_KEYS) {
      const value = url.searchParams.get(key);
      if (value) crawlParams.set(key, value);
    }
  }

  const crawlQuery = crawlParams.toString();
  const catalogQuery = catalogParams.toString();

  const [sources, catalog] = await Promise.all([
    adminGet<AdminSources>(request, `/api/admin/sources${crawlQuery ? `?${crawlQuery}` : ""}`),
    ACTIVE_PACK.slot3Sources.editorialSourceIds.length
      ? adminGet<SourceCatalogResponse>(request, `/api/admin/sources/catalog${catalogQuery ? `?${catalogQuery}` : ""}`)
      : null,
  ]);
  return { view, sources, catalog };
}

export const meta: Route.MetaFunction = () => [{ title: `信源 · ${SITE.name} 后台` }];

export default function Sources({ loaderData }: Route.ComponentProps) {
  const { view, sources, catalog } = loaderData;
  const { rows, totals, page } = sources;
  const [sp] = useSearchParams();
  const navigate = useNavigate();

  const isCatalog = view === "catalog";

  return (
    <AdminPage
      title="信源"
      subtitle={
        isCatalog
          ? "对照信源身份、原始时区和使用许可。转为本地候选选题不会触发采集。"
          : "列表按健康度排序：失败的在最前。点进详情可以预览抓取、手动采集、调整频率与参与方式。"
      }
      actions={!isCatalog ? <ButtonLink to="/admin/sources/new" tone="primary">新建信源</ButtonLink> : undefined}
    >
      {/* Top View Tab Switch */}
      <div
        role="tablist"
        aria-label="信源视图切换"
        className="mb-5 flex flex-wrap gap-2 border-b border-line pb-3"
      >
        <Link
          to="/admin/sources"
          role="tab"
          aria-selected={!isCatalog}
          preventScrollReset
          className={`inline-flex touch-manipulation items-center gap-2 rounded-control px-4 py-2 text-[13.5px] font-medium transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
            !isCatalog
              ? "bg-ink text-bg"
              : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk"
          }`}
        >
          <span className="num">采集配置（{num(totals.total)} 入口）</span>
        </Link>
        {catalog && <Link
          to="/admin/sources?view=catalog"
          role="tab"
          aria-selected={isCatalog}
          preventScrollReset
          className={`inline-flex touch-manipulation items-center gap-2 rounded-control px-4 py-2 text-[13.5px] font-medium transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
            isCatalog
              ? "bg-ink text-bg"
              : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk"
          }`}
        >
          <span className="num">行业信源库与欧美招投标（{num(catalog.summary.totalWebsites)} 站点）</span>
          <span className={`num rounded-full px-2 py-0.5 text-[11px] ${isCatalog ? "bg-bg/15 text-bg" : "bg-bg-sunk text-ink-3"}`}>
            {catalog.summary.totalProcurementExamples} 真招标
          </span>
        </Link>}
      </div>

      <div key={view} className="studio-view-enter">
        {isCatalog ? (
          catalog ? <SourceCatalogPanel catalog={catalog} /> : <p role="status">本站未配置采集目录。</p>
        ) : (
        <>
          <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="全部" value={num(totals.total)} />
            <Stat label="启用" value={num(totals.enabled)} />
            <Stat label="失败" value={num(totals.failing)} tone={totals.failing ? "bad" : "ok"} />
            <Stat label="不稳定" value={num(totals.degraded)} tone={totals.degraded ? "warn" : undefined} />
          </div>
          <Card pad={false}>
            <div className="flex flex-col gap-3 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
              <Form method="get" className="flex w-full max-w-md gap-2" preventScrollReset>
                {["kind", "health", "mode"].map((k) => sp.get(k) && <input key={k} type="hidden" name={k} value={sp.get(k)!} />)}
                <Input name="q" defaultValue={sp.get("q") ?? ""} placeholder="名称、ID 或地址" aria-label="搜索信源" />
              </Form>
              <div className="flex flex-wrap items-center gap-3">
                <FilterChips param="health" options={[{ value: "", label: "全部" }, { value: "failing", label: "失败" }, { value: "degraded", label: "不稳定" }, { value: "paused", label: "暂停" }]} />
                <Select
                  aria-label="类型"
                  className="!w-auto"
                  value={sp.get("kind") ?? ""}
                  onChange={(e) => {
                    const next = new URLSearchParams(sp);
                    if (e.target.value) next.set("kind", e.target.value);
                    else next.delete("kind");
                    next.delete("page");
                    navigate(`?${next}`, { preventScrollReset: true });
                  }}
                >
                  <option value="">全部类型</option>
                  {Object.entries(KIND_LABEL).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </Select>
              </div>
            </div>
            <DataTable
              rows={rows}
              rowKey={(r) => r.id}
              onRowClick={(r) => navigate(`/admin/sources/${encodeURIComponent(r.id)}`)}
              columns={[
                {
                  key: "name",
                  label: "信源",
                  render: (r) => (
                    <div className="min-w-[220px]">
                      <Link to={`/admin/sources/${encodeURIComponent(r.id)}`} className="font-medium text-ink hover:text-accent" onClick={(e) => e.stopPropagation()}>
                        {r.name}
                      </Link>
                      <div className="font-mono text-[11.5px] text-ink-4">{r.id}</div>
                      {r.health === "failing" && r.last_error && <div className="mt-1 line-clamp-1 text-[12px] text-hot">{r.last_error}</div>}
                    </div>
                  ),
                },
                { key: "kind", label: "类型", render: (r) => <Badge>{KIND_LABEL[r.kind] ?? r.kind}</Badge> },
                {
                  key: "mode",
                  label: "参与",
                  render: (r) => (
                    <div className="flex gap-1">
                      <Badge tone={r.participation_mode === "editorial" ? "accent" : "muted"}>{MODE_LABEL[r.participation_mode] ?? r.participation_mode}</Badge>
                      <Badge tone="info">{r.tier.replace("_", ".")}</Badge>
                      {r.first_party && <Badge tone="ok">一手</Badge>}
                    </div>
                  ),
                },
                {
                  key: "health",
                  label: "健康",
                  render: (r) => (
                    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <Dot tone={r.enabled ? healthTone(r.health) : "muted"} />
                      {r.enabled ? HEALTH_LABEL[r.health] ?? r.health : "已暂停"}
                      {r.fail_count > 0 && <span className="num text-[11.5px] text-ink-4">×{r.fail_count}</span>}
                    </span>
                  ),
                },
                { key: "ok", label: "上次成功", render: (r) => <Time at={r.last_ok_at} /> },
                { key: "interval", label: "频率", align: "right", render: (r) => `${r.interval_minutes} 分` },
                { key: "items", label: "7 天条目", align: "right", render: (r) => num(r.items_7d) },
                { key: "sel", label: "30 天精选", align: "right", render: (r) => num(r.selected_30d) },
              ]}
            />
          </Card>
          <Pager page={page} hasMore={rows.length === 100} />
        </>
        )}
      </div>
    </AdminPage>
  );
}
