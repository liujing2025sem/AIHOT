import { useState } from 'react';
import { Link } from 'react-router';
import { interlockPreflightFailure, type InterlockPreflightDryRunResult, type LocalDraftPackResult } from '@aihot/contracts/studio-seo-geo';
import type { useAdminAction } from './action';
import { Button, Card } from './ui';

const base = '/api/admin/studio/seo-geo/';
type Props = { draft: {draftId:string; version:number; titleEn:string|null} | null; command: ReturnType<typeof useAdminAction> };

export function InterlockPreflightPanel({draft, command}: Props) {
  const [check, setCheck] = useState<InterlockPreflightDryRunResult>();
  const [preview, setPreview] = useState('');
  async function run(pack: boolean) {
    if (!draft) return;
    setCheck(undefined);
    setPreview('');
    const input = {draftId:draft.draftId, draftVersion:draft.version};
    const options = {revalidate:false, onUnprocessable:(data:unknown) => {
      const parsed = interlockPreflightFailure.safeParse(data);
      if (parsed.success) setCheck(parsed.data);
    }};
    if (!pack) {
      const result = await command.run<InterlockPreflightDryRunResult>('POST', base+'interlock-preflight', input, options);
      if (result) setCheck(result);
      return;
    }
    const result = await command.run<LocalDraftPackResult>('POST', base+'local-draft-pack', input, options);
    if (!result) return;
    setCheck(result);
    if (result.ok) setPreview(new URLSearchParams({draftId:input.draftId, draftVersion:String(input.draftVersion)}).toString());
  }
  return <Card title="Interlock Hard-Gate Dry-Run & Local Draft Pack">
    {draft ? <p className="break-words text-sm">{draft.titleEn} · v{draft.version}</p> : <p>请先选择一篇稿件。</p>}
    <div className="my-3 flex flex-wrap gap-2">
      <Button size="sm" disabled={!draft || command.busy} onClick={() => run(false)}>运行硬闸预检</Button>
      <Button size="sm" disabled={check?.verdict.status !== 'PASS' || command.busy} onClick={() => run(true)}>生成本地站包</Button>
    </div>
    {check && <div aria-live="polite" className="grid min-w-0 gap-2 text-sm">
      <p><strong>{check.verdict.status}</strong> {check.verdict.failures.join(' · ')} · 正式放行 0 · 外写 {check.externalWrites}</p>
      {check.routing && <div className="min-w-0 space-y-1 break-words">
        <p><strong className="rounded border px-1.5">{check.routing.siteKey}</strong> {check.routing.canonicalHost}</p>
        <p>模板槽 <code>{check.routing.templateSlot}</code> · 内容适用 {check.routing.contentScope} · 项目法域 {check.routing.projectJurisdiction}</p>
        <p>草稿 noindex · hreflang 仅写入清单 · CSM 4edaa026 {check.routing.csmStatus === 'CLEAR' ? '通过' : '已拦截'}</p>
      </div>}
      {check.topicBridge && <details className="break-all"><summary>{check.topicBridge.questionId} · {check.topicBridge.ownerSite} · PG {check.topicBridge.reviewStatus}</summary>
        <p>322 题源快照 SHA-256 · {check.topicBridge.sourceSnapshotSha256}</p></details>}
      {check.downgradedClaims.map(c => <p key={c.originalText}><strong>{c.evidenceLevel} / {c.status}</strong> · {c.originalText}<br/>{c.reason}</p>)}
      {check.adoptedMedia.map(f => <details key={f.slot} className="break-all"><summary>图位 {f.slot + 1} · {f.assetId} · v{f.adoptedVersion}</summary>
        <p>源 SHA-256 · {f.sourceSha256}</p><p>采用 JPG SHA-256 · {f.derivedJpgSha256}</p><p>WebP · {f.webpPath}</p>
        <p>F7 CJK · {f.ocrCjkHits} · {f.evidenceLevel} · {f.licenseScope}</p></details>)}
      {check.verdict.status === 'PASS' && preview && <p className="flex flex-wrap gap-4 underline">
        <a href={base+'local-draft-pack/index.html?'+preview} target="_blank" rel="noreferrer">打开本地草稿</a>
        <a href={base+'local-draft-pack/draft.zip?'+preview} download>下载站包 ZIP</a>
        <Link to={'?view=outcomes&'+preview}>查看本版回流</Link></p>}
    </div>}
  </Card>;
}
