import type { AdminNavEntry } from '../../modules';

export type WorkbenchNavEntry = AdminNavEntry & { icon?: string };

/** Query tabs are routes in the workbench, not five simultaneously active links. */
export function isWorkbenchNavActive(pathname: string, search: string, target: string): boolean {
  const url = new URL(target, 'https://studio.invalid');
  if (url.pathname === '/admin/studio' && url.searchParams.has('tab')) {
    const tab = url.searchParams.get('tab');
    if (tab === 'drafts' && pathname.startsWith('/admin/studio/drafts/')) return true;
    if (tab === 'materials' && pathname.startsWith('/admin/studio/materials/')) return true;
    return pathname === url.pathname && (new URLSearchParams(search).get('tab') || 'materials') === tab;
  }
  return pathname === url.pathname || pathname.startsWith(`${url.pathname}/`);
}

/** Step-4 dual-path target: go straight to delivery on a draft detail page, or to the Step-4 hub otherwise. */
export function resolveStep4Href(pathname: string, draftId?: string | null): string {
  if (draftId) return `/admin/studio/drafts/${encodeURIComponent(draftId)}?stage=delivery`;
  const match = /^\/admin\/studio\/drafts\/([^/?#]+)/.exec(pathname);
  return match ? `/admin/studio/drafts/${match[1]}?stage=delivery` : '/admin/studio/social';
}

export const workbenchNavigation: WorkbenchNavEntry[] = [
  { to: '/admin/workbench', label: '工作台', icon: 'home' },
  { to: '/admin/studio?tab=materials', label: '新闻材料', icon: 'news' },
  { to: '/admin/studio?tab=drafts', label: '稿件', icon: 'drafts' },
];

export const opportunityNavigation: WorkbenchNavEntry[] = [
  { to: '/admin/studio/seo-geo', label: 'SEO/GEO 找机会', icon: 'search' },
  { to: '/admin/studio/planning', label: '选题与旧页', icon: 'planning' },
];

export const editorialNavigation: WorkbenchNavEntry[] = [
  { to: '/admin/studio/pitch', label: '买家问题', icon: 'guide' },
  { to: '/admin/studio/social', label: '改写社媒稿', icon: 'social' },
  { to: '/admin/studio?tab=tasks', label: '处理进度', icon: 'tasks' },
  { to: '/admin/studio/published', label: '上线后抽查', icon: 'review' },
];

export const systemNavigation: { group: string; items: WorkbenchNavEntry[] }[] = [
  { group: '采集与规则', items: [
    { to: '/admin/sources', label: '信源配置', count: 'sources', icon: 'sources' },
    { to: '/admin/studio?tab=sources', label: '信源采集台', icon: 'news' },
    { to: '/admin/studio?tab=review', label: '审稿设置', icon: 'review' },
    { to: '/admin/channels', label: '模型连接', icon: 'channels' },
    { to: '/admin/settings', label: '工作台设置', icon: 'settings' },
  ] },
  { group: '诊断与审计', items: [
    { to: '/admin/content', label: '内容诊断', icon: 'search' },
    { to: '/admin/runs', label: '运行记录', count: 'runs', icon: 'activity' },
    { to: '/admin/models', label: '模型与评测', icon: 'tasks' },
    { to: '/admin/selectbench', label: '精选评测', icon: 'planning' },
    { to: '/admin/audit', label: '审计记录', icon: 'drafts' },
    { to: '/admin/feedback', label: '反馈', count: 'feedback', icon: 'guide' },
  ] },
];

export const studioPageLabels: Record<string, { title: string; description: string }> = {
  materials: { title: '新闻材料', description: '选择原文，准备单篇稿件或一期短讯。' },
  drafts: { title: '稿件', description: '编辑、审稿与交付。' },
  tasks: { title: '处理进度', description: '查看进度、取回结果或继续任务。' },
  sources: { title: '信源与采集', description: '管理材料来源和采集设置。' },
  review: { title: '审稿设置', description: '调整审稿规则，查看人工核对记录。' },
};
