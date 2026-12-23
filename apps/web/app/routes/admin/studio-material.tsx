import { SourceDates, SourceLink, type MaterialSource } from '../../features/admin/material-source';
import { useRef, useState } from 'react';
import { Link, useRevalidator, useSearchParams } from 'react-router';
import type { Route } from './+types/studio-material';
import { adminGet } from '../../lib/admin.server';
import { useAdminAction } from '../../features/admin/action';
import { AdminPage, Card, Button, Badge, Time } from '../../features/admin/ui';

type ExtractionState = 'ok' | 'partial' | 'unconfirmed' | 'skipped' | 'conflict' | 'unsupported' | 'failed';
type MaterialData = MaterialSource & { collection_enabled: boolean; verified_quote: string | null; id: string; title: string; body_text: string | null; body_status: string; revision: number; last_extraction: { state: ExtractionState; notice: string; at: string } | null };
type Extraction = { state: ExtractionState; notice: string; changes: { body: boolean; date: boolean }; material: MaterialData };
const extractionLabels: Record<ExtractionState, string> = { ok: '补齐完成', partial: '部分补齐', unconfirmed: '仍待核实', skipped: '已齐', conflict: '版本冲突', unsupported: '暂不支持', failed: '补齐失败' };

export async function loader({ request, params }: Route.LoaderArgs) {
  return adminGet<MaterialData>(request, `/api/admin/studio/materials/${params.id}`);
}

export default function Material({ loaderData: a }: Route.ComponentProps) {
  const { run, busy } = useAdminAction();
  const revalidator = useRevalidator();
  const [query] = useSearchParams();
  const draft = query.get('draft');
  const stage = query.get('stage') === 'delivery' ? 'delivery' : 'review';
  const back = draft && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(draft)
    ? '/admin/studio/drafts/' + encodeURIComponent(draft) + '?stage=' + stage : null;
  const pendingRef = useRef(false);
  const [pending, setPending] = useState(false);
  const [check, setCheck] = useState<{id:string; notice:string} | null>(null);
  const verify = async () => {
    setCheck(null);
    const result = await run<{notice:string}>('POST', `/api/admin/studio/materials/${a.id}/verify`, {});
    if (result) setCheck({id:a.id, notice:result.notice});
  };
  const [attempt, setAttempt] = useState<{ id: string; result: Extraction | null } | null>(null);
  const currentAttempt = attempt?.id === a.id ? attempt : null;
  const bodyReady = a.body_status === 'ok' && !!a.body_text?.trim();
  const extract = async () => {
    if (busy || pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    const id = a.id;
    try {
      const result = await run<Extraction>('POST', `/api/admin/studio/materials/${id}/extract`, {}, { revalidate: false });
      setAttempt({ id, result });
    } finally {
      pendingRef.current = false;
      setPending(false);
      void revalidator.revalidate();
    }
  };
  const last = a.last_extraction;
  const result = currentAttempt?.result;
  const state = currentAttempt ? result?.state ?? 'failed' : last?.state;
  return <AdminPage title={a.title} subtitle={<span>{a.source_name} · 原文版本 {a.revision}<SourceDates material={a}/></span>} actions={<Link to={back ?? '/admin/studio?tab=materials'} className="text-sm text-accent">{back ? '返回原稿' : '返回新闻材料'}</Link>}>
    <div className="mb-4 flex flex-wrap items-center gap-3">
      <SourceLink url={a.url} label="打开原文"/>
      <Button disabled={a.collection_enabled === false || busy || pending} onClick={() => void extract()}>{pending ? '正在补齐…' : '补齐正文 / 日期'}</Button>
      <Button disabled={a.collection_enabled === false || busy || pending || !bodyReady} onClick={() => void verify()}>核验原文</Button>
      <Badge tone={bodyReady ? 'ok' : 'warn'}>{bodyReady ? '正文可读' : '正文待补'}</Badge>
    </div>
    {a.collection_enabled === false && <p role="status" className="mb-4 text-sm text-ink-3">采集已暂停。仍可阅读正文、查看原文和已有核验记录。</p>}
    {check?.id === a.id && <p role="status" className="mb-4 break-words">{check.notice}</p>}
    {a.editorial_verified_at && a.verified_quote && <Card className="mb-4" title="原文核对摘录"><blockquote className="break-words">{a.verified_quote}</blockquote></Card>}
    {(currentAttempt || last) && <Card className="mb-4" title="最近补齐结果">
      <div role="status" aria-live="polite">
        <div className="flex flex-wrap items-center gap-2">
          {state && <Badge tone={state === 'ok' || state === 'skipped' ? 'ok' : state === 'failed' || state === 'conflict' ? 'bad' : 'warn'}>{extractionLabels[state]}</Badge>}
          {result && <><Badge tone={result.changes.body ? 'ok' : 'muted'}>{result.changes.body ? '已补正文' : result.material?.body_status === 'ok' ? '正文已齐' : '待补正文'}</Badge><Badge tone={result.changes.date ? 'ok' : 'muted'}>{result.changes.date ? '已补日期' : result.material?.published_at ? '日期已齐' : '日期待核'}</Badge></>}
          {last && !currentAttempt && <span className="text-xs text-ink-4"><Time at={last.at}/></span>}
        </div>
        <p className="mt-3 break-words text-sm leading-6 text-ink-3">{currentAttempt ? result?.notice || '未取得补齐结果，请查看错误提示后重试。' : last?.notice}</p>
      </div>
    </Card>}
    <Card><div className="max-w-4xl whitespace-pre-wrap break-words text-[14px] leading-7 text-ink-2">{a.body_text || '尚未取得正文。请补齐，或到信源设置检查正文提取规则。'}</div></Card>
  </AdminPage>;
}
