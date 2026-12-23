import type { ReactNode } from "react";
import type { CatalogEntryKind, ProcurementExample, SourceCatalogBusinessSource, SourceCatalogResponse } from "@aihot/contracts/source-catalog";
import { toast } from "./toast";
import { Badge, Card, CopyActionButton, DataTable } from "./ui";

const IDENTITY_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "muted" | "accent" | "info" }> = {
  BENCHMARK_ONLY: { label: "BENCHMARK_ONLY · 竞品对标", tone: "warn" },
  UPSTREAM_SUPPLIER_REF: { label: "UPSTREAM_SUPPLIER_REF · 上游参考", tone: "info" },
  EXTERNAL_AUTHORITY_REF: { label: "EXTERNAL_AUTHORITY_REF · 外部权威", tone: "accent" },
  SPEC_CATALOG_BOUND: { label: "SPEC_CATALOG_BOUND · 自有基线", tone: "ok" },
  FIRST_PARTY_MEASURED: { label: "FIRST_PARTY_MEASURED · 一手实测", tone: "ok" },
};

export const VERIFICATION_LABEL: Record<string, { label: string; tone: "ok" | "warn" | "bad" | "muted" | "accent" | "info" }> = {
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

const notifyCopiedLink = (label: string) => toast(`已复制链接：${label}`, "ok");
const notifyCopyFailed = () => toast("复制失败，请手动打开或复制原链接", "error");

type TableProps = {
  catalog: SourceCatalogResponse;
  promotion: (kind: CatalogEntryKind, key: string, name: string) => ReactNode;
};

export function BusinessSourcesTable({ catalog, promotion }: TableProps) {
  return <Card
    title={`欧美招投标门户与商业情报信源（${catalog.summary.totalBusinessSources} 条）`}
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
          render: (b) => (
            <div className="flex min-w-[140px] flex-col items-start gap-1.5">
              {promotion("business_source", b.key, b.name)}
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
          ),
        },
      ]}
    />
  </Card>;
}

export function CatalogWebsitesTable({ catalog, promotion }: TableProps) {
  return <Card
    title={`全量行业信源网站目录（${catalog.summary.totalWebsites} 站点）`}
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
          render: (w) => (
            <div className="min-w-[138px]">
              {promotion("site", w.key, w.name)}
            </div>
          ),
        },
      ]}
    />
  </Card>;
}

export function ProcurementExampleCard({ example, action }: { example: ProcurementExample; action: ReactNode }) {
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
            onCopied={() => notifyCopiedLink(example.title)}
            onError={notifyCopyFailed}
            className="text-[12.5px]"
          />
        </div>

        <div>
          {action}
        </div>
      </div>
    </article>
  );
}
