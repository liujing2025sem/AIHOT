import { IntentLink } from "../../components/ui/IntentLink";
import { AsideCard } from "../../components/ui/Page";

const destinations = [
  ["/admin/workbench", "稿件工作台"],
  ["/admin/studio/seo-geo", "稿件质量检查"],
  ["/admin/studio?tab=materials", "新闻材料"],
  ["/admin/channels", "连接设置"],
  ["/admin/sources", "信源目录"],
] as const;

export function StudioRail({ compact = false }: { compact?: boolean }) {
  const editors = <details className="rounded-control border border-line-soft px-3 py-2 text-[13px] text-ink-3">
    <summary className="cursor-pointer">编辑入口</summary>
    <nav aria-label={compact ? "采编与管理" : "采编设置"} className="mt-2 grid gap-1">
      {destinations.map(([to, label]) =>
        <IntentLink key={to} to={to} className="flex min-h-11 items-center rounded-control px-2 hover:bg-bg-sunk">{label}</IntentLink>)}
    </nav>
  </details>;
  if (compact) return editors;
  return <AsideCard title="继续阅读">
    <nav aria-label="阅读目录" className="mb-4 grid divide-y divide-line-soft">
      <IntentLink to="/topics" className="py-3 font-medium text-ink">按主题阅读</IntentLink>
      <IntentLink to="/daily/archive" className="py-3 font-medium text-ink">往期日报</IntentLink>
    </nav>
    {editors}
  </AsideCard>;
}
