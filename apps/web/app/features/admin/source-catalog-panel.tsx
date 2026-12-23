import { useState } from "react";
import { Form, useNavigate, useSearchParams } from "react-router";
import type {
  CatalogEntryKind,
  PromoteCatalogResponse,
  SourceCatalogResponse,
} from "@aihot/contracts/source-catalog";
import {
  CUSTOMER_COLUMNS,
  PROCUREMENT_STAGES,
  VERIFICATION_STATUSES,
} from "@aihot/contracts/source-catalog";
import { useAdminAction } from "./action";
import { num } from "./format";
import { BusinessSourcesTable, CatalogWebsitesTable, ProcurementExampleCard, VERIFICATION_LABEL } from "./source-catalog-entries";
import { Button, ButtonLink, Card, Empty, Input, Select, Stat } from "./ui";

const chipTone = (active: boolean) => active ? "bg-ink text-bg" : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk";

const REGION_OPTIONS = [
  { value: "", label: "全部地区" },
  { value: "EU", label: "欧洲 EU" },
  { value: "NA", label: "北美 NA" },
  { value: "GLOBAL", label: "全球" },
] as const;

export function SourceCatalogPanel({ catalog }: { catalog: SourceCatalogResponse }) {
  const [sp] = useSearchParams();
  const navigate = useNavigate();
  const { run, isPending } = useAdminAction();
  const [promoted, setPromoted] = useState<Record<string, PromoteCatalogResponse>>({});

  const activeSubTab = sp.get("tab") === "sites" ? "sites" : "tenders";
  const currentRegion = sp.get("region") ?? "";
  const currentColumn = sp.get("customerColumn") ?? "";
  const currentCategory = sp.get("category") ?? "";
  const currentStage = sp.get("stage") ?? "";
  const currentVerification = sp.get("verificationStatus") ?? "";

  const updateParam = (key: string, value: string) => {
    const next = new URLSearchParams(sp);
    next.set("view", "catalog");
    if (value) next.set(key, value);
    else next.delete(key);
    navigate(`?${next}`, { preventScrollReset: true });
  };

  const resetFilters = () => {
    const next = new URLSearchParams();
    next.set("view", "catalog");
    if (sp.get("tab")) next.set("tab", sp.get("tab")!);
    navigate(`?${next}`, { preventScrollReset: true });
  };

  const handlePromote = async (kind: CatalogEntryKind, key: string, displayName: string) => {
    const actionKey = `${kind}:${key}`;
    const result = await run<PromoteCatalogResponse>(
      "POST",
      "/api/admin/sources/catalog/promote",
      { kind, key },
      {
        label: `promote:${actionKey}`,
        revalidate: false,
        success: `已保存为本地候选选题（${displayName}），未自动采集或写入问题地图。`,
      },
    );
    if (result) {
      setPromoted((prev) => ({ ...prev, [actionKey]: result }));
    }
  };

  const hasActiveFilters = Boolean(
    catalog.filters.q ||
      currentRegion ||
      currentColumn ||
      currentCategory ||
      currentStage ||
      currentVerification,
  );

  function promotion(kind: CatalogEntryKind, key: string, name: string) {
    const actionKey = `${kind}:${key}`;
    return <CatalogPromotionAction kind={kind} card={promoted[actionKey]} pending={isPending(`promote:${actionKey}`)}
      onPromote={() => void handlePromote(kind, key, name)} />;
  }

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="行业网站总库"
          value={`${num(catalog.summary.totalWebsites)} 个行业网站`}
          hint={`${catalog.summary.competitorWebsites} 竞品对标 · ${catalog.summary.upstreamWebsites} 上游技术 · ${catalog.summary.byEvidenceIdentity.SPEC_CATALOG_BOUND} 自有`}
        />
        <Stat
          label="欧美商业与招投标信源"
          value={`${num(catalog.summary.totalBusinessSources)} 条信源`}
          hint={`${catalog.summary.euTenderPortals} 欧洲采购 · ${catalog.summary.naTenderPortals} 北美采购 · ${catalog.summary.commercialIntelSources} 商业/贸易`}
        />
        <Stat
          label="真实招标核验样例"
          value={`${num(catalog.summary.totalProcurementExamples)} 条真招标样例`}
          hint={`${catalog.summary.activeProcurementExamples} 条招标中 Open · 核验快照 ${catalog.asOfLocal}`}
          tone={catalog.summary.activeProcurementExamples > 0 ? "ok" : undefined}
        />
        <Stat
          label="运行与安全边界"
          value="仅本地只读 · 零外联"
          hint="浏览目录不触发采集或修改已有配置"
          tone="ok"
        />
      </div>

      <Card>
        <div className="space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <Form method="get" className="flex w-full max-w-lg gap-2" preventScrollReset>
              <input type="hidden" name="view" value="catalog" />
              {["tab", "region", "customerColumn", "category", "stage", "verificationStatus"].map(
                (k) => sp.get(k) && <input key={k} type="hidden" name={k} value={sp.get(k)!} />,
              )}
              <Input
                name="q"
                defaultValue={catalog.filters.q}
                placeholder="搜索站点、采购方、公告号、地区或用途"
                aria-label="搜索行业信源与欧美招投标"
              />
              <Button type="submit" tone="secondary">
                筛选
              </Button>
              {hasActiveFilters && (
                <Button type="button" tone="ghost" onClick={resetFilters}>
                  重置
                </Button>
              )}
            </Form>

            <div className="flex flex-wrap items-center gap-1.5 rounded-control bg-bg-sunk p-1 ring-1 ring-line" role="group" aria-label="信源库子视图切换">
              <button
                type="button"
                aria-pressed={activeSubTab === "tenders"}
                onClick={() => updateParam("tab", "tenders")}
                className={`num touch-manipulation rounded-mark px-3 py-1.5 text-[12.5px] font-medium transition-[color,background-color,box-shadow,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                  activeSubTab === "tenders"
                    ? "bg-surface text-ink shadow-xs ring-1 ring-line"
                    : "text-ink-3 hover:text-ink"
                }`}
              >
                欧美招投标与商业信源（{catalog.procurementExamples.length} 样例 · {catalog.businessSources.length} 信源）
              </button>
              <button
                type="button"
                aria-pressed={activeSubTab === "sites"}
                onClick={() => updateParam("tab", "sites")}
                className={`num touch-manipulation rounded-mark px-3 py-1.5 text-[12.5px] font-medium transition-[color,background-color,box-shadow,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                  activeSubTab === "sites"
                    ? "bg-surface text-ink shadow-xs ring-1 ring-line"
                    : "text-ink-3 hover:text-ink"
                }`}
              >
                全部行业网站（{catalog.websites.length} / {catalog.summary.totalWebsites}）
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-ink-3">客户栏目：</span>
              <button
                type="button"
                aria-pressed={currentColumn === ""}
                onClick={() => updateParam("customerColumn", "")}
                className={`inline-flex touch-manipulation items-center gap-1 rounded-full px-3 py-1 text-[12px] transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                  chipTone(currentColumn === "")
                }`}
              >
                全部
              </button>
              {CUSTOMER_COLUMNS.map((col) => {
                const active = currentColumn === col;
                return (
                  <button
                    key={col}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateParam("customerColumn", active ? "" : col)}
                    className={`inline-flex touch-manipulation items-center gap-1.5 rounded-full px-3 py-1 text-[12px] transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                      chipTone(active)
                    }`}
                  >
                    <span>{col}</span>
                    <span className={`num text-[11px] ${active ? "text-bg/70" : "text-ink-4"}`}>
                      {catalog.summary.byCustomerColumn[col]}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-ink-3">地区：</span>
              {REGION_OPTIONS.map((opt) => {
                const active = currentRegion === opt.value;
                const count = opt.value ? catalog.summary.byRegion[opt.value] : undefined;
                return (
                  <button
                    key={opt.value || "all"}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateParam("region", opt.value)}
                    className={`inline-flex touch-manipulation items-center gap-1.5 rounded-full px-3 py-1 text-[12px] transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                      chipTone(active)
                    }`}
                  >
                    <span>{opt.label}</span>
                    {count !== undefined && (
                      <span className={`num text-[11px] ${active ? "text-bg/70" : "text-ink-4"}`}>{count}</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2 lg:ml-auto">
              <Select
                aria-label="类目筛选"
                className="!w-auto"
                value={currentCategory}
                onChange={(e) => updateParam("category", e.target.value)}
              >
                <option value="">全部类目（{catalog.categories.length} 类）</option>
                {catalog.categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}（{catalog.summary.byCategory[cat] ?? 0}）
                  </option>
                ))}
              </Select>

              <Select
                aria-label="采购阶段筛选"
                className="!w-auto"
                value={currentStage}
                onChange={(e) => updateParam("stage", e.target.value)}
              >
                <option value="">全部采购阶段</option>
                {PROCUREMENT_STAGES.map((stage) => (
                  <option key={stage} value={stage}>
                    {stage}
                  </option>
                ))}
              </Select>

              <Select
                aria-label="核验状态筛选"
                className="!w-auto"
                value={currentVerification}
                onChange={(e) => updateParam("verificationStatus", e.target.value)}
              >
                <option value="">全部核验状态</option>
                {VERIFICATION_STATUSES.map((status) => (
                  <option key={status} value={status}>
                    {VERIFICATION_LABEL[status]?.label ?? status}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        </div>
      </Card>

      <Card
        title="欧美真实招标样例（助客投标线索）"
        right={
          <span className="num">
            匹配 {catalog.procurementExamples.length} / {catalog.summary.totalProcurementExamples} 条 · 保留原始时区与公告阶段语义
          </span>
        }
      >
        {catalog.procurementExamples.length === 0 ? (
          <Empty>当前筛选条件下没有匹配的招标样例，请调整地区、阶段或搜索词。</Empty>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {catalog.procurementExamples.map((ex) => (
              <ProcurementExampleCard
                key={ex.key}
                example={ex}
                action={promotion("procurement_example", ex.key, ex.key)}
              />
            ))}
          </div>
        )}
      </Card>

      <div key={activeSubTab} className="studio-view-enter">
        {activeSubTab === "tenders"
          ? <BusinessSourcesTable catalog={catalog} promotion={promotion} />
          : <CatalogWebsitesTable catalog={catalog} promotion={promotion} />}
      </div>
    </div>
  );
}

function CatalogPromotionAction({ kind, card, pending, onPromote }: {
  kind: CatalogEntryKind; card?: PromoteCatalogResponse; pending: boolean; onPromote: () => void;
}) {
  if (card) return (
    <ButtonLink to={`/admin/studio/planning#recommendation-${encodeURIComponent(card.id)}`} size="sm" tone="primary">
      {kind === "procurement_example" ? "已建本地候选 · 查看 →" : "已建候选 · 查看 →"}
    </ButtonLink>
  );
  return <Button size="sm" tone={kind === "site" ? "secondary" : "primary"} busy={pending} onClick={onPromote}>
    转为本地候选选题
  </Button>;
}
