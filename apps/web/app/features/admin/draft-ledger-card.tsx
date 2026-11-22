import type { StudioCostBucket, StudioCostStatus, StudioLedgerSummary } from '@aihot/contracts/studio-ledger';

const costLabels: Record<StudioCostStatus, string> = {
  actual_only: '实计', includes_estimate: '含估算', unspecified_basis: '含未注明口径', unverified: '含待核实', none: '无记录',
};

function elapsed(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return seconds >= 60 ? `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒` : `${seconds} 秒`;
}

function BucketAmounts({ bucket }: { bucket: StudioCostBucket }) {
  const entries = Object.entries(bucket.byCurrency);
  if (!entries.length) return <>待核实（{bucket.unverifiedAttempts} 次调用未回金额）</>;
  return entries.map(([currency, amounts]) => <p key={currency}>{currency} {amounts.total} · {costLabels[bucket.status]}
    {bucket.status !== 'actual_only' && `（实计 ${amounts.actual}，估算 ${amounts.estimated}${amounts.unspecified !== '0.000000' ? '，未注明 ' + amounts.unspecified : ''}）`}</p>);
}

export function DraftLedgerCard({ ledger }: { ledger: StudioLedgerSummary }) {
  const { units, cost, timing } = ledger;
  return <details className="mt-4 rounded-control border border-line bg-bg-sunk/40 p-3 text-sm">
    <summary className="cursor-pointer rounded-control py-1 font-medium text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">计量与费用（展开）</summary>
    <h3 className="mb-2 mt-4 font-semibold">产出与采用计量</h3>
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
      <dt>文章</dt><dd>生成 {units.articles.generated} 篇，采用 {units.articles.adopted} 篇，送达 WordPress {units.articles.deliveredWordpress} 篇</dd>
      <dt>交付包确认</dt><dd>{units.bundles.confirmedCount} 次，重复确认请求 {units.bundles.duplicateConfirmRequests} 次</dd>
      <dt>封面候选 / 采用</dt><dd>{units.images.candidateCovers} 张 / {units.images.adoptedCovers} 张</dd>
      <dt>总历时</dt><dd>{elapsed(timing.wallClockMs)}</dd>
      <dt>后台等待</dt><dd>{elapsed(timing.backgroundWaitMs)}</dd>
      <dt>人工记录</dt><dd>{timing.operatorReviewMinutes === null ? '待核实' : timing.operatorReviewMinutes + ' 分钟'}{timing.parallelOverlap && '（与后台等待有重叠）'}{timing.specialistReviewRecorded && ' · 已记录工程师审阅'}</dd>
    </dl>
    <h3 className="mb-2 mt-4 font-semibold">调用费用归属</h3>
    <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
      {cost.status === 'none' ? <><dt>调用费用</dt><dd>系统内无计费调用 · 离线 Agent 费用未入本账本（待核实）</dd></> : <>
        <dt>本稿独占</dt><dd>{cost.exclusive.attemptCount ? <BucketAmounts bucket={cost.exclusive} /> : '无独占计费调用'}</dd>
        {cost.sharedTask.siblingDraftCount > 1 && cost.sharedTask.attemptCount > 0 && <>
          <dt>共享整笔（{cost.sharedTask.siblingDraftCount} 篇共用这一笔，未分摊，请勿相加）</dt>
          <dd><BucketAmounts bucket={cost.sharedTask} /><small>整笔金额涵盖同一任务的所有稿件，汇总报表只计一次。</small></dd>
        </>}
        {cost.sharedPitch.attemptCount > 0 && <>
          <dt>选题阶段（可能被同卡多个任务共用）</dt><dd><BucketAmounts bucket={cost.sharedPitch} /></dd>
        </>}
        {cost.unverifiedAttempts > 0 && <>
          <dt>待核实（{cost.unverifiedAttempts} 次调用未回金额）</dt><dd>外部服务商尚未返回明确金额或币种</dd>
        </>}
      </>}
    </dl>
  </details>;
}
