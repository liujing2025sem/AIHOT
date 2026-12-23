import { Link } from 'react-router';
import type { DraftEvidenceState, DraftEvidenceSummary } from '@aihot/contracts/studio-handoff';
import { inspectCanonicalSourceUrl } from '@aihot/contracts/provenance';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { Badge, Button, Card, Time } from './ui';

export type MaterialSource = {
  url: string;
  source_name: string;
  published_at: string | null;
  publication_time: string | null;
  editorial_verified_at: string | null;
};

export function SourceDates({ material }: { material: Pick<MaterialSource, 'published_at' | 'publication_time' | 'editorial_verified_at'> }) {
  const { published_at, publication_time, editorial_verified_at } = material;
  const published = !published_at ? '未知' : publication_time && /^\d{4}-\d{2}-\d{2}$/.test(publication_time)
    ? <time dateTime={publication_time}>{publication_time}（原文仅日期）</time>
    : <><Time at={published_at}/>{!publication_time && '（原始精度未知）'}</>;
  return <span className="flex flex-wrap gap-x-3">
    <span>信源发布：{published}</span>
    <span>采编核验：{editorial_verified_at ? <Time at={editorial_verified_at}/> : '待核'}</span>
  </span>;
}

export function canonicalSourceHref(url: string | null | undefined): string | null {
  if (!url) return null;
  const link = inspectCanonicalSourceUrl(url, ACTIVE_PACK.slot3Sources.registeredCmsQueryKeys);
  return link.ok ? link.canonicalUrl + (link.locator ?? '') : null;
}

export function SourceLink({ url, label, title, className }: { url: string; label?: string; title?: string; className?: string }) {
  const href = canonicalSourceHref(url);
  if (!href) return <Badge tone="warn">原文链接待核，请补充具体内容页</Badge>;
  return <a className={className ?? 'inline-flex min-h-10 items-center gap-1 text-sm text-accent'}
    href={href} target="_blank" rel="noopener noreferrer">{label ?? title ?? href}<span aria-hidden="true">↗</span></a>;
}

const evidenceStateLabel: Record<DraftEvidenceState, { text: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  valid: { text: '原文已核验', tone: 'ok' },
  unverified: { text: '待核验', tone: 'warn' },
  pending: { text: '核验暂挂', tone: 'warn' },
  revoked: { text: '证据已撤销', tone: 'bad' },
  changed_revision: { text: '原文已变更', tone: 'bad' },
};

// Older responses without an evidence summary retain the server's own delivery checks.
export function evidenceOnHold(summary: DraftEvidenceSummary | undefined) {
  return !!summary && (!summary.adopted_total || summary.adopted_ready !== summary.adopted_total);
}

export function DraftEvidenceReadiness({ summary, draftId, stage, disabled, onSync }: {
  summary?: DraftEvidenceSummary; draftId:string; stage:string; disabled:boolean; onSync:()=>void;
}) {
  if (!summary) return null;
  const hold = evidenceOnHold(summary);
  const canSync = hold && summary.adopted.length === summary.adopted_total && summary.adopted.length > 0 &&
    summary.adopted.every(item => item.canonical_url_ok && item.material_verified_at);
  const query = new URLSearchParams({draft:draftId, stage});
  const list = (items: DraftEvidenceSummary['adopted']) => <ul className="divide-y divide-line">
    {items.map(item => {
      const status = evidenceStateLabel[item.state];
      const sync = item.state === 'unverified' && item.material_verified_at;
      const date = item.source_published_at === 'UNKNOWN' ? null : item.source_published_at;
      return <li key={item.article_id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
        <div className="min-w-0 flex-1 basis-60">
          <SourceLink url={item.url} label={item.title} className="break-words font-medium text-accent"/>
          <div className="mt-1 text-xs text-ink-3">
            <SourceDates material={{published_at:date, publication_time:null, editorial_verified_at:item.state === 'valid' ? item.editorial_verified_at : null}}/>
            {sync && <p>材料已核验 <Time at={sync}/>，尚未同步到本稿</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Badge tone={status.tone}>{sync ? '待同步' : status.text}</Badge>
          <Link className="inline-flex min-h-10 items-center font-medium text-accent underline underline-offset-2"
            to={'/admin/studio/materials/' + encodeURIComponent(item.article_id) + '?' + query}>{item.state === 'valid' ? '查看材料' : '核验材料'}</Link>
        </div>
      </li>;
    })}
  </ul>;
  return <Card title="来源核验" right={<Badge tone={hold ? 'warn' : 'ok'}>已采用 {summary.adopted_ready}/{summary.adopted_total} 就绪</Badge>} className="mb-5">
    {hold ? <>
      <p className="text-sm text-ink-2">{canSync ? '材料已核验。同步后保留正文，当前稿件将重新进入待审，不调用模型。'
        : summary.adopted_total ? '请核对已采用的原文。核验完成后可继续交付。' : '当前稿件没有绑定可用的原文，请先补充材料。'}</p>
      {list(summary.adopted)}
      {canSync && <Button tone="primary" disabled={disabled} onClick={onSync}>同步核验记录</Button>}
    </> : <details><summary className="cursor-pointer text-sm">查看已采用原文和核验日期</summary>{list(summary.adopted)}</details>}
    {!!summary.candidates.length && <details className="mt-3 text-sm">
      <summary className="cursor-pointer">备选材料（{summary.candidates.length} 条，不计入已报道）</summary>
      {list(summary.candidates)}
    </details>}
  </Card>;
}
