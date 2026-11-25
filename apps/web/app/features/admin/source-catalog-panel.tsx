import { useState } from "react";
import { Form, useNavigate, useSearchParams } from "react-router";
import type {
  CatalogEntryKind,
  ProcurementExample,
  PromoteCatalogResponse,
  SourceCatalogBusinessSource,
  SourceCatalogResponse,
  SourceCatalogWebsite,
} from "@aihot/contracts/source-catalog";
import {
  CUSTOMER_COLUMNS,
  PROCUREMENT_STAGES,
  VERIFICATION_STATUSES,
} from "@aihot/contracts/source-catalog";
import { useAdminAction } from "./action";
import { num } from "./format";
import { toast } from "./toast";
import { Badge, Button, ButtonLink, Card, CopyActionButton, DataTable, Empty, Input, Select, Stat } from "./ui";

const IDENTITY_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "muted" | "accent" | "info" }> = {
  BENCHMARK_ONLY: { label: "BENCHMARK_ONLY · 竞品对标", tone: "warn" },
  UPSTREAM_SUPPLIER_REF: { label: "UPSTREAM_SUPPLIER_REF · 上游参考", tone: "info" },
  EXTERNAL_AUTHORITY_REF: { label: "EXTERNAL_AUTHORITY_REF · 外部权威", tone: "accent" },
  SPEC_CATALOG_BOUND: { label: "SPEC_CATALOG_BOUND · 自有基线", tone: "ok" },
  FIRST_PARTY_MEASURED: { label: "FIRST_PARTY_MEASURED · 一手实测", tone: "ok" },
};

const VERIFICATION_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "muted" | "accent" | "info" }> = {
  verified_primary: { label: "原文已核验", tone: "ok" },
  verified_secondary: { label: "二次核验", tone: "info" },
  archive_only: { label: "归档参考", tone: "muted" },
  unverified: { label: "待核验", tone: "warn" },
};

const STAGE_TONE: Record<string, "ok" | "warn" | "bad" | "muted" | "accent" | "info"> = {
  竞争采购: "ok",
  拟授标: "warn",
  已订约: "accent",
  规划: "info",
  履约: "info",
  关闭: "muted",
  未知: "muted",
};

const SUBGROUP_LABEL: Record<SourceCatalogBusinessSource["subGroup"], string> = {
  eu_tender: "欧洲采购门户",
  na_tender: "北美采购与支出",
  commercial_intel: "商业 / 标准 / 贸易",
};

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

  const notifyCopiedLink = (label: string) => toast(`已复制链接：${label}`, "ok");
  const notifyCopyFailed = () => toast("复制失败，请手动打开或复制原链接", "error");

  const hasActiveFilters = Boolean(
    catalog.filters.q ||
      currentRegion ||
      currentColumn ||
      currentCategory ||
      currentStage ||
      currentVerification,
  );

  const planningLink = (id: string) => `/admin/studio/planning#recommendation-${encodeURIComponent(id)}`;

  return (
    <div className="space-y-5">
      {/* Top Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="行业网站总库"
          value={`${num(catalog.summary.totalWebsites)} 个行业网站`}
          hint={`${catalog.summary.competitorWebsites} 竞品对标 · ${catalog.summary.upstreamWebsites} 上游技术 · 3 自有`}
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
          hint="安全阀保持关闭 · 不影响现有 24 条采集配置"
          tone="ok"
        />
      </div>

      {/* Filter & View Switch Toolbar */}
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
                placeholder="搜索站点、采购方、公告号、地区或用途（如 Oregon / TED / NovaStar）"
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
            {/* Customer Column Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12px] text-ink-3">客户栏目：</span>
              <button
                type="button"
                aria-pressed={currentColumn === ""}
                onClick={() => updateParam("customerColumn", "")}
                className={`inline-flex touch-manipulation items-center gap-1 rounded-full px-3 py-1 text-[12px] transition-[color,background-color,transform] duration-[var(--dur-micro)] ease-[var(--ease-press)] active:scale-[0.985] motion-reduce:active:scale-100 ${
                  currentColumn === ""
                    ? "bg-ink text-bg"
                    : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk"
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
                      active
                        ? "bg-ink text-bg"
                        : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk"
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

            {/* Region Chips */}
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
                      active
                        ? "bg-ink text-bg"
                        : "bg-surface text-ink-2 ring-1 ring-line hover:bg-bg-sunk"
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

            {/* Category, Stage, Verification Selects */}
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

      {/* Highlighted Section: 6 Real Verified EU/NA Procurement Samples */}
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
                promoted={promoted[`procurement_example:${ex.key}`]}
                pending={isPending(`promote:procurement_example:${ex.key}`)}
                planningLink={planningLink}
                onPromote={() => void handlePromote("procurement_example", ex.key, ex.key)}
                onCopied={() => notifyCopiedLink(ex.title)}
                onCopyError={notifyCopyFailed}
              />
            ))}
          </div>
        )}
      </Card>

      {/* Conditional Main Table/Cards Section */}
      <div key={activeSubTab} className="studio-view-enter">
        {activeSubTab === "tenders" ? (
          <Card
            title="欧美招投标门户与商业情报信源（29 条）"
            right={
              <span className="num">
                当前显示 {catalog.businessSources.length} / {catalog.summary.totalBusinessSources} 条 · 均标为外部权威出处（EXTERNAL_AUTHORITY_REF）
              </span>
            }
            pad={false}
          >
          <DataTable
            rows={catalog.businessSources}
            rowKey={(b) => b.key}
            empty="当前筛选条件下没有匹配的商业或招投标信源。"
            columns={[
              {
                key: "portal",
                label: "门户与发布机构",
                render: (b) => (
                  <div className="min-w-[230px] space-y-1">
                    <div className="font-medium text-ink">{b.name}</div>
                    <div className="text-[12px] text-ink-3">{b.authority}</div>
                    <div className="flex flex-wrap gap-1">
                      <Badge tone="info">{SUBGROUP_LABEL[b.subGroup]}</Badge>
                      <Badge tone="muted">{b.category}</Badge>
                      <Badge tone="accent">{b.customerColumn}</Badge>
                    </div>
                    {b.noticeSemanticsNote && (
                      <p className="rounded-mark bg-bg-sunk px-2 py-1 text-[11.5px] leading-relaxed text-ink-2">
                        公告语义：{b.noticeSemanticsNote}
                      </p>
                    )}
                  </div>
                ),
              },
              {
                key: "scope",
                label: "辖区与覆盖范围",
                render: (b) => (
                  <div className="min-w-[170px] space-y-1 text-[12.5px]">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone={b.region === "EU" ? "accent" : b.region === "NA" ? "info" : "muted"}>
                        {b.region}
                      </Badge>
                      <span className="text-ink-2">{b.jurisdiction}</span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-ink-3">{b.coverageScope}</p>
                    <p className="text-[11.5px] text-ink-4">对象：{b.audience}</p>
                  </div>
                ),
              },
              {
                key: "value",
                label: "客户决策与内容角度",
                render: (b) => (
                  <div className="min-w-[220px] space-y-1 text-[12px] leading-relaxed">
                    <p className="text-ink-2">{b.decision}</p>
                    <p className="text-ink-3">{b.contentIdea}</p>
                    <p className="text-[11.5px] text-ink-4">许可：{b.licenseAttribution.note}</p>
                  </div>
                ),
              },
              {
                key: "verify",
                label: "核验与访问",
                render: (b) => {
                  const ver = VERIFICATION_LABEL[b.verificationStatus] ?? { label: b.verificationStatus, tone: "muted" as const };
                  return (
                    <div className="min-w-[155px] space-y-1 text-[12px]">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={ver.tone}>{ver.label}</Badge>
                        <span className="num text-[11.5px] text-ink-4">{b.lastVerifiedAt}</span>
                      </div>
                      <p className="line-clamp-2 text-ink-3" title={b.accessNote}>
                        {b.accessNote}
                      </p>
                      <p className="text-[11.5px] text-ink-4">{b.monitoringCadence}</p>
                    </div>
                  );
                },
              },
              {
                key: "actions",
                label: "操作",
                render: (b) => {
                  const actionKey = `business_source:${b.key}`;
                  const card = promoted[actionKey];
                  return (
                    <div className="flex min-w-[140px] flex-col items-start gap-1.5">
                      {card ? (
                        <ButtonLink to={planningLink(card.id)} size="sm" tone="primary">
                          已建候选 · 查看 →
                        </ButtonLink>
                      ) : (
                        <Button
                          size="sm"
                          tone="primary"
                          busy={isPending(`promote:${actionKey}`)}
                          onClick={() => void handlePromote("business_source", b.key, b.name)}
                        >
                          转为本地候选选题
                        </Button>
                      )}
                      <div className="flex items-center gap-2 text-[12px]">
                        <a
                          href={b.entryUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-accent hover:underline"
                        >
                          原入口 ↗
                        </a>
                        <CopyActionButton
                          variant="inline"
                          text={b.entryUrl}
                          label="复制链接"
                          onCopied={() => notifyCopiedLink(b.name)}
                          onError={notifyCopyFailed}
                        />
                      </div>
                    </div>
                  );
                },
              },
            ]}
          />
        </Card>
      ) : (
        <Card
          title="全量行业信源网站目录（92 站点）"
          right={
            <span className="num">
              当前显示 {catalog.websites.length} / {catalog.summary.totalWebsites} 站点 · 竞品仅作对标参考（BENCHMARK_ONLY）· 上游物料禁越权声明（BOM Guard）
            </span>
          }
          pad={false}
        >
          <DataTable
            rows={catalog.websites}
            rowKey={(w) => w.key}
            empty="当前筛选条件下没有匹配的行业网站。"
            columns={[
              {
                key: "name",
                label: "网站与入口",
                render: (w) => (
                  <div className="min-w-[220px] space-y-1">
                    <div className="font-medium text-ink">{w.name}</div>
                    <div className="font-mono text-[11.5px] text-ink-4">{w.key}</div>
                    <div className="flex flex-wrap items-center gap-2 text-[12px]">
                      <a
                        href={w.entryUrl ?? w.homeUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-accent hover:underline"
                      >
                        打开原入口 ↗
                      </a>
                      <CopyActionButton
                        variant="inline"
                        text={w.entryUrl ?? w.homeUrl}
                        label="复制链接"
                        onCopied={() => notifyCopiedLink(w.name)}
                        onError={notifyCopyFailed}
                      />
                      {w.crawlLinked && <Badge tone="muted">已在 24 入口中配置</Badge>}
                    </div>
                  </div>
                ),
              },
              {
                key: "classification",
                label: "类目 / 栏目 / 地区",
                render: (w) => (
                  <div className="min-w-[165px] space-y-1">
                    <div className="flex flex-wrap gap-1">
                      <Badge tone="muted">{w.category}</Badge>
                      <Badge tone="accent">{w.customerColumn}</Badge>
                      <Badge tone={w.region === "EU" ? "accent" : w.region === "NA" ? "info" : "muted"}>
                        {w.region}
                      </Badge>
                    </div>
                    <div className="text-[12px] text-ink-3">{w.jurisdiction}</div>
                  </div>
                ),
              },
              {
                key: "identity",
                label: "证据身份与合规边界",
                render: (w) => {
                  const idMeta = IDENTITY_LABEL[w.evidenceIdentity] ?? { label: w.evidenceIdentity, tone: "muted" as const };
                  const ver = VERIFICATION_LABEL[w.verificationStatus] ?? { label: w.verificationStatus, tone: "muted" as const };
                  return (
                    <div className="min-w-[200px] space-y-1">
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={idMeta.tone}>{idMeta.label}</Badge>
                        <Badge tone={ver.tone}>{ver.label}</Badge>
                      </div>
                      {w.bomGuard && (
                        <div className="font-mono text-[11px] text-amber">
                          物料边界（BOM Guard）：{w.bomGuard}
                        </div>
                      )}
                      <p className="text-[11.5px] text-ink-4">
                        核验：{w.lastVerifiedAt} · {w.verificationNote}
                      </p>
                    </div>
                  );
                },
              },
              {
                key: "purpose",
                label: "用途与许可说明",
                render: (w) => (
                  <div className="min-w-[210px] space-y-1 text-[12.5px]">
                    <p className="text-ink-2">{w.purpose}</p>
                    {w.note && <p className="text-[12px] text-ink-3">{w.note}</p>}
                    <p className="text-[11.5px] text-ink-4">{w.licenseAttribution.note}</p>
                  </div>
                ),
              },
              {
                key: "actions",
                label: "本地候选",
                render: (w: SourceCatalogWebsite) => {
                  const actionKey = `site:${w.key}`;
                  const card = promoted[actionKey];
                  return (
                    <div className="min-w-[138px]">
                      {card ? (
                        <ButtonLink to={planningLink(card.id)} size="sm" tone="primary">
                          已建候选 · 查看 →
                        </ButtonLink>
                      ) : (
                        <Button
                          size="sm"
                          tone="secondary"
                          busy={isPending(`promote:${actionKey}`)}
                          onClick={() => void handlePromote("site", w.key, w.name)}
                        >
                          转为本地候选选题
                        </Button>
                      )}
                    </div>
                  );
                },
              },
            ]}
          />
        </Card>
      )}
      </div>
    </div>
  );
}

function ProcurementExampleCard({
  example,
  promoted,
  pending,
  planningLink,
  onPromote,
  onCopied,
  onCopyError,
}: {
  example: ProcurementExample;
  promoted?: PromoteCatalogResponse;
  pending: boolean;
  planningLink: (id: string) => string;
  onPromote: () => void;
  onCopied: () => void;
  onCopyError: () => void;
}) {
  const ver = VERIFICATION_LABEL[example.verificationStatus] ?? { label: example.verificationStatus, tone: "muted" as const };
  return (
    <article
      className={`flex flex-col justify-between gap-3 rounded-card p-4 ring-1 ${
        example.activeOpportunity
          ? "bg-surface ring-ok/40"
          : "bg-surface-2/40 ring-line"
      }`}
    >
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={example.activeOpportunity ? "ok" : "muted"}>
            {example.activeOpportunity ? "招标中 · Open" : example.statusShort}
          </Badge>
          <Badge tone={STAGE_TONE[example.procurementStage] ?? "muted"}>{example.procurementStage}</Badge>
          <Badge tone="info">{example.noticeVersionRelation}</Badge>
          <Badge tone="accent">{example.customerColumn}</Badge>
          <Badge tone={ver.tone}>{ver.label}</Badge>
          <Badge tone="muted">{example.participationPath}</Badge>
        </div>

        <div>
          <h3 className="text-[14.5px] font-semibold leading-snug text-ink">{example.title}</h3>
          <p className="mt-1 text-[12.5px] text-ink-2">
            采购方：<span className="font-medium text-ink">{example.buyer}</span> · {example.region} · {example.jurisdiction}
          </p>
          <p className="mt-0.5 font-mono text-[11.5px] text-ink-4">
            {example.sourceId} · {example.nativeNoticeType}
          </p>
        </div>

        <dl className="grid grid-cols-1 gap-y-1 rounded-control bg-bg-sunk px-3 py-2 text-[12px] sm:grid-cols-2 sm:gap-x-3">
          <div>
            <dt className="text-ink-4">截止时间（原始时区）</dt>
            <dd className="num font-medium text-ink">{example.deadline}</dd>
            <dd className="text-[11px] text-ink-3">{example.timezone}</dd>
          </div>
          <div>
            <dt className="text-ink-4">金额口径 · 核验日</dt>
            <dd className="text-ink-2">
              {example.amountType}：{example.amountRaw}
            </dd>
            <dd className="num text-[11px] text-ink-4">核验快照：{example.lastVerifiedAt}</dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-ink-4">程序 / 标段与制度</dt>
            <dd className="text-ink-2">
              {example.procedureOrLot}（{example.procurementRegime}）
            </dd>
          </div>
        </dl>

        {example.amendmentNote && (
          <p className="rounded-mark bg-amber/10 px-2.5 py-1.5 text-[12px] leading-relaxed text-amber ring-1 ring-amber/20">
            补遗 / 版本关系：{example.amendmentNote}
          </p>
        )}

        <div className="space-y-1 text-[12.5px] leading-relaxed">
          <p className="text-ink-2">
            <span className="font-medium text-ink">采购范围：</span>
            {example.scope}
          </p>
          <p className="text-ink-2">
            <span className="font-medium text-ink">助客价值角度：</span>
            {example.customerUse}
          </p>
          <p className="text-[12px] text-ink-3">
            <span className="font-medium text-ink-2">边界提醒：</span>
            {example.editorialGuardrail}
          </p>
          <p className="text-[11.5px] text-ink-4">
            证据身份：{example.evidenceIdentity} · {example.licenseAttribution.note}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center gap-3 text-[12.5px]">
          <a
            href={example.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="font-medium text-accent hover:underline"
          >
            查看原公告 ↗
          </a>
          {example.documentUrl && example.documentUrl !== example.sourceUrl && (
            <a
              href={example.documentUrl}
              target="_blank"
              rel="noreferrer"
              className="text-ink-3 hover:text-ink hover:underline"
            >
              附件入口 ↗
            </a>
          )}
          <CopyActionButton
            variant="inline"
            text={example.sourceUrl}
            label="复制原链接"
            onCopied={onCopied}
            onError={onCopyError}
            className="text-[12.5px]"
          />
        </div>

        <div>
          {promoted ? (
            <ButtonLink to={planningLink(promoted.id)} size="sm" tone="primary">
              已建本地候选 · 查看 →
            </ButtonLink>
          ) : (
            <Button
              size="sm"
              tone="primary"
              busy={pending}
              onClick={onPromote}
            >
              转为本地候选选题
            </Button>
          )}
        </div>
      </div>
    </article>
  );
}
