import { Link } from 'react-router';
import { ArrowUpRight, FileDown } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@aihot/web/components/ui/primitives/dialog';
import { channels, type Signal } from '../contract.ts';
import { beijing } from './overview.tsx';

export function Selection({ rows }: { rows: Signal[] }) {
  const payload = { referenceLinks: rows.map((r) => r.url), geoTopic: rows.length === 1 ? rows[0].title : '' };
  const docs = rows.map((r) => ({
    id: r.id,
    title: r.title,
    source: r.url,
    attribution: [
      r.host,
      beijing.format(new Date(r.publishedAt)),
      r.channels.map((c) => channels[c]).join(' / '),
    ].join(' · '),
    summary: r.analysis?.summary || r.excerpt,
    basis: r.readings
      .flatMap((a) => [
        a.profile + ' · ' + (a.score === null ? '未评分' : a.score.toFixed(1) + ' / 10'),
        a.reason,
        ...a.blocks.flatMap((b) => [
          b.heading + '　' + b.excerpt,
          ...b.refs.map((id) => a.references.find((source) => source.id === id)?.url ?? '缺少引用 ' + id),
        ]),
      ])
      .filter(Boolean),
  }));
  const brief = docs
    .map((d, i) =>
      [i + 1 + '. ' + d.title, d.attribution, d.summary, ...d.basis, d.source].filter(Boolean).join('\n'),
    )
    .join('\n\n');
  return (
    <>
      {rows.length <= 3 && (
        <Link to="/admin/studio/pitch" state={payload} className="hz-action">
          转买家问题
          <ArrowUpRight size={15} />
        </Link>
      )}
      <Dialog>
        <DialogTrigger className="hz-action">预览简报</DialogTrigger>
        <DialogContent className="hz-brief">
          <DialogTitle>Horizon 选材简报</DialogTitle>
          <DialogDescription>
            共 {rows.length} 条，依列表顺序。时间按北京时间显示，摘录和评分均来自导入批次。
          </DialogDescription>
          <ol>
            {docs.map((doc) => (
              <li key={doc.id}>
                <h3>{doc.title}</h3>
                <small>{doc.attribution}</small>
                <p>{doc.summary || '没有摘要，请核对原文。'}</p>
                {doc.basis.length > 0 && (
                  <details>
                    <summary>分析与依据</summary>
                    {doc.basis.map((line, i) => (
                      <p key={i}>{line}</p>
                    ))}
                  </details>
                )}
                <a href={doc.source} target="_blank" rel="noreferrer">
                  查看原文
                  <ArrowUpRight size={14} />
                </a>
              </li>
            ))}
          </ol>
          <a
            className="hz-primary"
            download="horizon-brief.txt"
            href={'data:text/plain;charset=utf-8,' + encodeURIComponent('Horizon 选材简报\n\n' + brief)}
          >
            <FileDown size={16} aria-hidden="true" />
            下载简报
          </a>
        </DialogContent>
      </Dialog>
      {rows.length <= 3 && (
        <Link className="hz-action" to={'/admin/blind-review?signals=' + rows.map((r) => r.id).join(',')}>
          准备盲评
        </Link>
      )}
    </>
  );
}
