import { BookOpenCheck, FileStack, PackageCheck, ScanSearch, X } from 'lucide-react';
import { Link, useLocation } from 'react-router';
import { resolveStep4Href } from './navigation';

export { resolveStep4Href };

const steps = [
  { number: 1, label: '找高意向题', hint: '看缺口词与旧页机会', to: '/admin/studio/seo-geo', icon: ScanSearch,
    action: '看 GSC 排名或 Semrush 缺口，挑一个能帮买家做决定的问题。' },
  { number: 2, label: '选料或开题', hint: '挑 5 条短讯或写买家问题', to: '/admin/studio?tab=materials', icon: FileStack,
    action: '选 5 条独立新闻做短讯，或从买家问题开一篇。先绑定事实原文。' },
  { number: 3, label: '读英文审稿', hint: '核对出处与结构就绪度', to: '/admin/studio?tab=drafts', icon: BookOpenCheck,
    action: '逐句核对英文和出处，在「上线前把关」查看结构就绪度，并核对买家的必答工况。' },
  { number: 4, label: '交付与扩社媒', hint: '下载成品包与发社媒', to: '/admin/studio/social', icon: PackageCheck,
    action: '已打开稿件时直达该稿交付页；在工作台进入时，可直接选已批准稿件下载成品包，或派生海外社媒稿。' },
] as const;

export function WorkflowStepper({ active, draftId }: { active: 1 | 2 | 3 | 4; draftId?: string }) {
  const { pathname } = useLocation();
  const step4To = resolveStep4Href(pathname, draftId);
  return <nav className="operator-steps" aria-label="每日采编四步流程"><ol>
    {steps.map(({ number, label, hint, to, icon: Icon }) => {
      const target = number === 4 ? step4To : to;
      return <li key={number}>
        <Link to={target} aria-current={active === number ? 'step' : undefined}>
          <Icon aria-hidden="true"/><span><strong><b>{number}</b>{label}</strong><small>{hint}</small></span>
        </Link>
      </li>;
    })}
  </ol></nav>;
}

export function OperatorGuide() {
  const { pathname } = useLocation();
  const step4To = resolveStep4Href(pathname);
  return <section id="operator-guide-popover" popover="auto" className="studio-popover operator-guide" aria-labelledby="guide-title">
    <header><h2 id="guide-title">新手 4 步指南</h2>
      <button type="button" popoverTarget="operator-guide-popover" popoverTargetAction="hide" aria-label="关闭指南"><X/></button>
    </header>
    <ol>{steps.map(({ number, label, action, to }) => {
      const target = number === 4 ? step4To : to;
      return <li key={number}><span className="guide-number">{number}</span>
        <div><Link to={target} onClick={e => e.currentTarget.closest<HTMLElement>('[popover]')?.hidePopover()}>{label}</Link><p>{action}</p></div>
      </li>;
    })}</ol>
  </section>;
}
