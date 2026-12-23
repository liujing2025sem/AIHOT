import { useState } from 'react';
import { ChevronDown, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router';
import { ACTIVE_PACK } from '@aihot/site/pack';
import { interlockPreflightFailure, type ChipshowReleaseKey, type DraftPreflightSources,
  type InterlockPreflightDryRunResult, type LocalDraftPackResult } from '@aihot/contracts/studio-seo-geo';
import type { useAdminAction } from './action';
import { jurisdictions, licenseNames, preflightReason, siteNames } from './interlock-preflight-copy';
import { bj } from './format';
import { Badge, Button, Select } from './ui';

const base = '/api/admin/studio/seo-geo/';
type Props = { sources: DraftPreflightSources | null; draft: { draftId: string; version: number; titleEn: string | null } | null; command: ReturnType<typeof useAdminAction> };
type SiteCheck = InterlockPreflightDryRunResult & { site: ChipshowReleaseKey; status: 'PASS' | 'FAIL' };
type SiteResponse = { sites: (SiteCheck | { site: ChipshowReleaseKey; status: 'MISSING_TOPIC' })[] };

export function InterlockPreflightPanel({ draft, sources, command }: Props) {
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<ChipshowReleaseKey | 'auto'>('auto');
  const [check, setCheck] = useState<InterlockPreflightDryRunResult>();
  const [preview, setPreview] = useState('');
  const site = target === 'auto' ? check?.routing?.siteKey ?? check?.verdict.site ?? sources?.site : target;
  const region = check?.routing?.projectJurisdiction ?? sources?.jurisdiction;
  const passed = check?.verdict.status === 'PASS';
  const status = passed ? '通过' : check ? '待补证 ' + check.verdict.failures.length + ' 项' : '待预检';
  function clearResult() {
    setCheck(undefined);
    setPreview('');
  }
  async function run(pack: boolean) {
    if (!draft) return;
    clearResult();
    const input = { draftId: draft.draftId, draftVersion: draft.version };
    const options = { revalidate: false, label: pack ? '生成本地草稿包' : '核对本版草稿', onUnprocessable(data: unknown) {
      const failure = interlockPreflightFailure.safeParse(data);
      if (failure.success) setCheck(failure.data);
    }};
    if (pack) {
      const result = await command.run<LocalDraftPackResult>('POST', base + 'local-draft-pack', input, options);
      if (result) {
        setCheck(result);
        if (result.ok) setPreview(new URLSearchParams({draftId: input.draftId, draftVersion: String(input.draftVersion)}).toString());
      }
    } else if (target === 'auto') {
      const result = await command.run<InterlockPreflightDryRunResult>('POST', base + 'interlock-preflight', input, options);
      if (result) setCheck(result);
    } else {
      const result = await command.run<SiteResponse>('POST', base + 'three-site-preflight', {drafts: [{site: target, ...input}]}, options);
      const row = result?.sites.find(s => s.site === target);
      if (row && row.status !== 'MISSING_TOPIC') setCheck(row);
    }
  }
  return <section className="preflight-gate" aria-label="投前硬闸预检与本地草稿包">
    <button type="button" className="preflight-gate-toggle" aria-expanded={open} aria-controls="draft-gate-body" onClick={() => setOpen(!open)}>
      <ShieldCheck aria-hidden="true" size={17}/><span>{site ? siteNames[site] : '站点待核'}{region && ' · ' + jurisdictions[region]}</span>
      <Badge tone={passed ? 'ok' : check ? 'warn' : 'muted'}>{status}</Badge>
      <span className="ml-auto">{open ? '收起' : '展开'}硬闸预检与草稿包</span><ChevronDown aria-hidden="true" size={15}/>
    </button>
    <div id="draft-gate-body" hidden={!open} className="preflight-gate-body">
      <h2 className="font-semibold">投前硬闸预检与本地草稿包</h2>
      <p>{draft ? <><span lang="en">{draft.titleEn}</span> · 第 {draft.version} 版</> : '请先选择一篇英文稿。'}</p>
      <div className="flex flex-wrap items-end gap-2">
        <label>核对站点<Select value={target} disabled={command.busy} onChange={e => { setTarget(e.target.value as typeof target); clearResult(); }}>
          <option value="auto">按稿件所属站点</option>
          {ACTIVE_PACK.slot1Identity.ownedSites.map(s => <option key={s.releaseKey} value={s.releaseKey}>{siteNames[s.releaseKey]} · {s.ownedDomain}</option>)}
        </Select></label>
        <Button size="sm" disabled={!draft || command.busy} onClick={() => run(false)}>运行硬闸预检</Button>
        <Button size="sm" disabled={!passed || command.busy} onClick={() => run(true)}>生成本地草稿包</Button>
      </div>
      {sources && <details><summary>查看本版依据 · {sources.claims.length} 条关联记录</summary>
        <p>题库最近同步 · {sources.topicSyncedAt ? bj(sources.topicSyncedAt, true) + '（北京时间）' : '尚无记录'}</p>
        <ul>{sources.claims.map(row => <li key={row.claimId + ':' + row.recordId}>
          <strong>{row.title || row.recordId}</strong> · 记录 {row.recordId} · 声明 {row.claimId}<br/>
          原始系列 {row.sourceFamily || '未注明'} · 对应系列 {row.requestedFamily || '未注明'} · 原文位置 {row.locator || '待补'}
        </li>)}</ul>
      </details>}
      <div aria-live="polite">{check && <>
        <p className="font-medium">{status} · 正式放行 0 次 · 对外写入 {check.externalWrites} 次</p>
        {check.verdict.failures.length > 0 && <ul className="list-inside list-disc">{check.verdict.failures.map(f => <li key={f}>{preflightReason(f)}</li>)}</ul>}
        {check.routing && <p>{check.routing.canonicalHost} · {check.routing.templateSlot === 'wp_acf_article' ? '文章模板' : '地区站页面模板'} · 适用范围 {jurisdictions[check.routing.contentScope]} · 项目法域 {jurisdictions[check.routing.projectJurisdiction]}。草稿禁止索引，多语言链接仅存于清单。独立站点隔离核对{check.routing.csmStatus === 'CLEAR' ? '通过' : '未通过'}。</p>}
        {check.topicBridge && <details><summary>买家问题来源 · {check.topicBridge.questionId} · {siteNames[check.topicBridge.ownerSite]}</summary>
          <p>{check.topicBridge.reviewStatus === 'READY_FOR_REVIEW' ? '待审查' : '需复核'} · 题库快照校验值 {check.topicBridge.sourceSnapshotSha256}</p></details>}
        {check.downgradedClaims.map(c => <p key={c.originalText}><strong>待补签核 · 仅作示意</strong>　{preflightReason(c.reason)}<br/><span lang="en">{c.originalText}</span></p>)}
        {check.adoptedMedia.map(f => <details key={f.slot}><summary>配图 {f.slot + 1} · 第 {f.adoptedVersion} 版 · {f.assetId}</summary>
          <p>原图校验值 {f.sourceSha256}</p><p>采用图校验值 {f.derivedJpgSha256}</p><p>网页图 {f.webpPath}</p>
          <p>中日韩文字命中 {f.ocrCjkHits} 处 · {f.evidenceLevel === 'schematic' ? '示意图' : '实拍'} · {licenseNames[f.licenseScope]}</p></details>)}
        <a className="underline" download="草稿预检记录.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(check, null, 2))}>下载核对记录</a>
        {passed && preview && <p className="flex flex-wrap gap-4 underline">
          <a href={base + 'local-draft-pack/index.html?' + preview} target="_blank" rel="noreferrer">打开本地草稿</a>
          <a href={base + 'local-draft-pack/draft.zip?' + preview} download>下载草稿压缩包</a>
          <Link to={'?view=outcomes&' + preview}>查看本版发布效果</Link></p>}
      </>}</div>
    </div>
  </section>;
}
