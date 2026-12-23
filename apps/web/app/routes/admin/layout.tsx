import { Suspense, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react';
import { RingMark, Wordmark } from '@aihot/site/brand/Logo.tsx';
import { SITE } from '@aihot/site';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { Await, Link, Outlet, useLocation, useNavigation, type ShouldRevalidateFunction } from 'react-router';
import { Activity, BookOpenText, ChevronDown, ChevronRight, Files, House, Layers3, ListChecks, LogOut, Menu, Newspaper, PanelLeftClose, PanelLeftOpen, Rss, ScanSearch, Settings2, Share2, ShieldCheck, SlidersHorizontal, Unplug, X, type LucideIcon } from 'lucide-react';
import type { Route } from './+types/layout';
import type { AdminMe, AdminNavCounts } from '@aihot/contracts/admin';
import { NavigationProgress } from '../../components/shell/Chrome';
import { ThemeSwitch } from '../../components/shell/ThemeSwitch';
import { Button } from '../../components/ui/primitives/button';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../components/ui/primitives/tooltip';
import { Toaster } from '../../features/admin/toast';
import { OperatorModeProvider, OperatorModeSwitch } from '../../features/admin/operator-mode';
import { OperatorGuide } from '../../features/admin/workflow-stepper';
import { editorialNavigation, opportunityNavigation, systemNavigation, isWorkbenchNavActive, workbenchNavigation, type WorkbenchNavEntry } from '../../features/admin/navigation';
import { adminGet } from '../../lib/admin.server';
import { webModules } from '../../site-modules';
import { DeliveryContext, unavailableDelivery, type DeliveryCapability } from '../../features/admin/delivery';
import '../../features/admin/original-workbench.css';

export async function loader({ request }: Route.LoaderArgs) {
  const counts = adminGet<AdminNavCounts>(request, '/api/admin/nav-counts').catch((): AdminNavCounts => ({}));
  const [me, capabilities] = await Promise.all([
    adminGet<AdminMe>(request, '/api/admin/me'),
    adminGet<{ delivery?: DeliveryCapability }>(request, '/api/admin/studio/capabilities').catch(() => null),
  ]);
  return { me, delivery: capabilities?.delivery ?? unavailableDelivery, counts, countsKey: crypto.randomUUID() };
}
export const shouldRevalidate: ShouldRevalidateFunction = () => true;
export const meta: Route.MetaFunction = () => [{ title: `${SITE.name} 编辑台` }, { name: 'robots', content: 'noindex, nofollow' }];
export const headers: Route.HeadersFunction = () => ({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Accel-Buffering': 'no' });

const icons: Record<string, LucideIcon> = {
  home: House, news: Newspaper, guide: BookOpenText, drafts: Files, search: ScanSearch, planning: ListChecks,
  social: Share2, sources: Rss, tasks: Layers3, settings: Settings2, review: ShieldCheck, activity: Activity, channels: Unplug,
};
type Counts = Pick<Route.ComponentProps['loaderData'], 'counts' | 'countsKey'>;
function NavCount({ counts, countsKey, name }: Counts & { name?: string }) {
  if (!name) return null;
  return <Suspense key={countsKey} fallback={null}><Await resolve={counts} errorElement={null}>{(resolved: AdminNavCounts) => resolved[name] ? <span className="ml-auto rounded-full bg-accent-soft px-2 text-xs tabular-nums text-accent">{resolved[name]}</span> : null}</Await></Suspense>;
}
function NavItem({ entry, collapsed, onNavigate, counts, countsKey }: Counts & { entry: WorkbenchNavEntry; collapsed: boolean; onNavigate?: () => void }) {
  const location = useLocation();
  const active = isWorkbenchNavActive(location.pathname, location.search, entry.to);
  const Icon = icons[entry.icon || ''] || Layers3;
  const link = <Link to={entry.to} onClick={onNavigate} aria-current={active ? 'page' : undefined} aria-label={collapsed ? entry.label : undefined} className={`studio-nav-link flex min-h-11 items-center gap-3 rounded-card px-3 text-sm font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-accent ${collapsed ? 'justify-center px-0' : ''} ${active ? 'bg-accent-soft text-accent' : 'text-ink-3 hover:bg-bg-sunk hover:text-ink'}`}><Icon className="size-[19px] shrink-0" aria-hidden="true"/>{!collapsed && <><span className="min-w-0 truncate">{entry.label}</span><NavCount name={entry.count} counts={counts} countsKey={countsKey}/></>}</Link>;
  return collapsed ? <Tooltip><TooltipTrigger asChild>{link}</TooltipTrigger><TooltipContent side="right">{entry.label}</TooltipContent></Tooltip> : link;
}

const mobileQuery = '(width < 64rem)';
function subscribeViewport(update: () => void) {
  const query = matchMedia(mobileQuery);
  query.addEventListener('change', update);
  return () => query.removeEventListener('change', update);
}

function EditorialLinks({ active, compact, ...props }: Counts & { active: boolean; compact: boolean; onNavigate: () => void }) {
  const [open, setOpen] = useState(active);
  return <div className="studio-nav-secondary">
    <button type="button" aria-controls="editorial-links" aria-expanded={open} aria-label="更多采编动作"
      className="studio-nav-trigger" title={compact ? '更多采编动作' : undefined} onClick={() => setOpen(!open)}>
      {compact ? <Layers3/> : <>更多采编动作<ChevronDown className="disclosure-chevron"/></>}
    </button>
    <div id="editorial-links" className="studio-disclosure-body" data-open={open ? 'true' : 'false'} aria-hidden={!open} inert={!open || undefined}>
      <div className="studio-disclosure-inner">
        {editorialNavigation.map(entry =>
          <NavItem key={entry.to} entry={entry} collapsed={compact} {...props}/>)}
      </div>
    </div>
  </div>;
}

export default function AdminLayout({ loaderData }: Route.ComponentProps) {
  const { me, delivery, counts, countsKey } = loaderData;
  const navigation = useNavigation();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const mobile = useSyncExternalStore(subscribeViewport, () => matchMedia(mobileQuery).matches, () => false);
  const compact = !mobile && collapsed;
  const sidebar = useRef<HTMLElement>(null);
  const system = useRef<HTMLElement>(null);
  const modules = webModules();
  const extra = modules.flatMap(m => m.admin?.content ?? []);
  const groups = [...systemNavigation, ...(extra.length ? [{ group: '模块工具', items: extra }] : []),
    ...modules.flatMap(m => m.admin?.groups ?? [])];
  const entries = [...workbenchNavigation, ...opportunityNavigation, ...editorialNavigation, ...groups.flatMap(g => g.items)];
  const current = entries.find(e => isWorkbenchNavActive(location.pathname, location.search, e.to));
  function closeNavigation() {
    system.current?.hidePopover();
    if (mobile) sidebar.current?.hidePopover();
  }
  const navProps = { counts, countsKey, onNavigate: closeNavigation };
  const item = (entry: WorkbenchNavEntry) => <NavItem key={entry.to} entry={entry} collapsed={compact} {...navProps}/>;
  return <OperatorModeProvider><DeliveryContext.Provider value={delivery}><TooltipProvider delayDuration={200}>
    <div className="admin-workspace flex min-h-dvh bg-bg" style={{ '--studio-sidebar-width': compact ? '76px' : '212px' } as CSSProperties}>
      <NavigationProgress active={navigation.state === 'loading'}/>
      <aside id="studio-sidebar" ref={sidebar} className="studio-sidebar" popover={mobile ? 'auto' : undefined}
        role={mobile ? 'dialog' : undefined} aria-label="工作台导航">
        <div className="studio-brand">
          <Link to="/admin/workbench" aria-label={`${ACTIVE_PACK.brandName} 工作台`} onClick={closeNavigation}>
            <RingMark className="size-8 text-accent"/>{!compact && <Wordmark size={23}/>}
          </Link>
          <button type="button" className="lg:hidden" popoverTarget="studio-sidebar" popoverTargetAction="hide" aria-label="关闭导航"><X/></button>
        </div>
        <nav aria-label={mobile ? '移动工作台导航' : '工作台导航'} className="studio-nav">
          {workbenchNavigation.map(item)}
          <div className="studio-nav-section">
            {!compact && <p>流量与选题</p>}{opportunityNavigation.map(item)}
          </div>
          <EditorialLinks key={current?.to ?? location.pathname} compact={compact} active={editorialNavigation.some(e => e === current)} {...navProps}/>
        </nav>
        <footer className="studio-sidebar-footer">
          <button type="button" className="studio-nav-trigger" popoverTarget="admin-system-popover" aria-label="系统管理" title={compact ? '系统管理' : undefined}>
            <SlidersHorizontal/>{!compact && <>系统管理<ChevronRight className="ml-auto"/></>}
          </button>
          <section ref={system} id="admin-system-popover" popover="auto" className="studio-popover system-drawer" aria-labelledby="system-title">
            <header><h2 id="system-title">系统管理</h2><button type="button" popoverTarget="admin-system-popover" popoverTargetAction="hide" aria-label="关闭系统管理"><X/></button></header>
            <nav aria-label="系统与工程后台">{groups.map(group => <div key={group.group}><h3>{group.group}</h3>
              {group.items.map(entry => <NavItem key={entry.to} entry={entry} collapsed={false} {...navProps}/>)}
            </div>)}</nav>
          </section>
          <div className="studio-user">
            {!compact && <><span aria-hidden="true">{me.name.slice(0, 1)}</span><p>{me.name}{me.dev && <small>开发</small>}</p></>}
            <form method="post" action="/api/auth/logout"><Button type="submit" variant="ghost" size="icon" aria-label="退出登录"><LogOut className="size-4"/></Button></form>
          </div>
        </footer>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="studio-header sticky top-0 z-30 shrink-0 border-b border-line bg-surface">
          <div className="studio-header-bar">
            <div className="studio-header-title flex min-w-0 items-center gap-1.5 sm:gap-2">
              <Button type="button" variant="ghost" size="icon" className="hidden lg:inline-flex" aria-label={collapsed ? '展开侧栏' : '收起侧栏'} onClick={() => setCollapsed(v => !v)}>{collapsed ? <PanelLeftOpen/> : <PanelLeftClose/>}</Button>
              <Button type="button" variant="ghost" size="icon" className="studio-header-menu-btn size-9 lg:hidden sm:size-10" popoverTarget="studio-sidebar" aria-label="打开工作台导航"><Menu/></Button>
              <span className="studio-header-crumb hidden text-xs text-ink-4 sm:inline">编辑台</span><ChevronRight className="studio-header-crumb hidden size-3 text-ink-4 sm:inline" aria-hidden="true"/>
              <span className="truncate text-sm font-medium">{current?.label || '内容工作'}</span>
            </div>
            <div className="studio-header-tools">
              <Link to="/admin/studio?tab=tasks" aria-label="查看处理进度" title="查看处理进度"><Activity/><span className="studio-header-label studio-header-label-progress hidden md:inline">查看处理进度</span></Link>
              <button type="button" popoverTarget="operator-guide-popover" aria-label="新手 4 步指南" title="新手 4 步指南"><BookOpenText/><span className="studio-header-label hidden sm:inline">新手 4 步指南</span></button>
              <OperatorGuide/>
              <ThemeSwitch className="studio-theme-switch h-[30px] w-[78px] shrink-0 sm:h-[32px] sm:w-[96px]"/>
              <OperatorModeSwitch/>
            </div>
          </div>
        </header>
        <main id="admin-main" className="min-w-0 flex-1"><Outlet/></main>
      </div><Toaster/>
    </div>
  </TooltipProvider></DeliveryContext.Provider></OperatorModeProvider>;
}
