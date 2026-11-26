import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, CircleAlert, FileCheck2, MinusCircle } from 'lucide-react';
import {
  buildCadConversionCalloutEn,
  buildLlmsTxtEntry,
  buildPreBidChecklistEn,
  buildRfiClarificationBlockEn,
  CHIPSHOW_CRM_WIN_BASELINE,
  evaluateProjectBidMaterialCheck,
  type BidEvaluationTier,
  type CommercialConversionReadiness,
  type D6ComplianceSummary,
  type D6EvidenceStatus,
  type DraftAudit,
  type DraftOption,
  type ProjectBidMaterialCheck,
  type RequirementApplicability,
  type RequirementEvidenceStatus,
} from '@aihot/contracts/studio-seo-geo';
import { useOperatorMode } from './operator-mode';
import { Badge, Card, CopyActionButton } from './ui';

type Props = {
  selectedDraft: (DraftOption & { bodyEn: string }) | null;
  selectedAudit?: DraftAudit;
  conversionReadiness?: CommercialConversionReadiness | null;
  llmsTxtEntry?: string | null;
  cadConversionCalloutEn?: string | null;
  d6ComplianceSummary?: D6ComplianceSummary | null;
  projectMaterialCheck?: ProjectBidMaterialCheck | null;
  preBidChecklistEn?: string | null;
  rfiClarificationBlockEn?: string | null;
};

const disclosure = 'operator-disclosure mt-3 rounded-control bg-bg-sunk px-3 py-2 text-xs leading-6';

const EVIDENCE_STATUS_LABELS: Record<D6EvidenceStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'muted' }> = {
  verified_refs: { label: '已绑定结构化出处', tone: 'ok' },
  benchmark_only: { label: '仅竞品对标参考（不构成我方实证）', tone: 'warn' },
  unassessed: { label: '未绑定结构化出处（待核验）', tone: 'muted' },
  invalid: { label: '存在旧出处标识或物料越权声明风险', tone: 'bad' },
};

const TIER_LABELS: Record<BidEvaluationTier, { label: string; tone: 'info' | 'warn' | 'ok' }> = {
  no_project_context: { label: '通用进场核对模板', tone: 'info' },
  requirements_without_materials: { label: '项目缺口清单', tone: 'warn' },
  requirements_with_materials: { label: '逐条材料范围核对', tone: 'ok' },
};

const APPLICABILITY_LABELS: Record<RequirementApplicability, { label: string; tone: 'info' | 'muted' | 'warn' }> = {
  applicable: { label: '本项目适用', tone: 'info' },
  not_applicable: { label: '本项目不适用', tone: 'muted' },
  unknown: { label: '适用性待确认', tone: 'warn' },
};

const REQ_EVIDENCE_LABELS: Record<RequirementEvidenceStatus, { label: string; tone: 'ok' | 'warn' | 'bad' }> = {
  covered: { label: '已覆盖', tone: 'ok' },
  missing: { label: '缺失材料', tone: 'bad' },
  conflicting: { label: '范围冲突', tone: 'bad' },
  needs_review: { label: '待复核', tone: 'warn' },
};

export function GeoConversionKitCard({
  selectedDraft,
  selectedAudit,
  conversionReadiness,
  llmsTxtEntry,
  cadConversionCalloutEn,
  d6ComplianceSummary,
  projectMaterialCheck,
  preBidChecklistEn,
  rfiClarificationBlockEn,
}: Props) {
  const expert = useOperatorMode() === 'expert';
  const [feedback, setFeedback] = useState<{ text: string; tone: 'ok' | 'error'; tick: number } | null>(null);

  function reportFeedback(text: string, tone: 'ok' | 'error' = 'ok') {
    setFeedback((prev) => ({ text, tone, tick: (prev?.tick ?? 0) + 1 }));
  }

  // Strictly consume server-evaluated readiness; never run degraded client-side recalculation.
  const readiness = conversionReadiness ?? null;
  const compliance: D6ComplianceSummary | null = d6ComplianceSummary ?? readiness?.d6ComplianceSummary ?? null;

  // Generic no-project-context template stays usable even before a draft or project context is bound.
  const genericBidCheck = useMemo(() => evaluateProjectBidMaterialCheck(), []);
  const bidCheck = projectMaterialCheck ?? readiness?.projectMaterialCheck ?? genericBidCheck;

  // Template copy stays independently usable even when server readiness is unassessed.
  const llmsLine = useMemo(() => {
    if (llmsTxtEntry) return llmsTxtEntry;
    if (!selectedDraft) return '';
    return buildLlmsTxtEntry({
      titleEn: selectedDraft.titleEn,
      summaryEn: selectedDraft.bodyEn.slice(0, 220),
    });
  }, [llmsTxtEntry, selectedDraft]);

  const cadCallout = useMemo(() => {
    if (cadConversionCalloutEn) return cadConversionCalloutEn;
    if (!selectedDraft) return buildCadConversionCalloutEn();
    return buildCadConversionCalloutEn({ titleEn: selectedDraft.titleEn });
  }, [cadConversionCalloutEn, selectedDraft]);

  const preBidChecklist = useMemo(
    () => preBidChecklistEn ?? readiness?.preBidChecklistEn ?? buildPreBidChecklistEn({ check: bidCheck }),
    [preBidChecklistEn, readiness?.preBidChecklistEn, bidCheck],
  );

  const rfiBlock = useMemo(
    () => rfiClarificationBlockEn ?? readiness?.rfiClarificationBlockEn ?? buildRfiClarificationBlockEn({ check: bidCheck }),
    [rfiClarificationBlockEn, readiness?.rfiClarificationBlockEn, bidCheck],
  );

  const crm = CHIPSHOW_CRM_WIN_BASELINE;
  const jsonLdText = selectedAudit?.schemaCopyable ? JSON.stringify(selectedAudit.jsonLd, null, 2) : '';
  const tierMeta = TIER_LABELS[bidCheck.tier];

  return (
    <Card
      title="基于 CRM 历史结构的转化内容建议与项目投标材料核对"
      right={readiness ? (
        <Badge tone={readiness.missingCount === 0 ? 'ok' : readiness.passedCount >= 2 ? 'warn' : 'bad'}>
          <span className="num text-ink">
            已命中 {readiness.passedCount} · 待补 {readiness.missingCount}
            {readiness.notApplicableCount > 0 ? ` · 不适用 ${readiness.notApplicableCount}` : ''}
          </span>
        </Badge>
      ) : (
        <Badge tone="muted">{selectedDraft ? '待服务端评估' : '未选定稿件'}</Badge>
      )}
    >
      <div className="space-y-2">
        <p className="text-xs leading-5 text-ink-3">
          CRM 脱敏历史结构参考（{crm.evidenceIdentity} · 截至 {crm.asOf} · {crm.sourceRef}）：三项指标使用各自独立分母，仅作内容优先级参考。
        </p>
        <ul className="grid gap-2 sm:grid-cols-3" aria-label="CRM 三项独立分母基线">
          {crm.denominators.map(item => (
            <li key={item.id} className="min-w-0 rounded-control border border-line bg-surface-2 px-2.5 py-2">
              <p className="text-[11px] font-medium text-ink-3">{item.labelZh}</p>
              <p className="num mt-0.5 text-xs font-semibold text-ink">{item.summaryZh}</p>
              <p className="mt-0.5 text-[11px] leading-4 text-ink-4">{item.usageZh}</p>
            </li>
          ))}
        </ul>
      </div>

      <div className="mt-4 space-y-4">
        {!selectedDraft ? (
          <div className="rounded-control border border-line bg-surface-2 px-3 py-2.5 text-xs leading-5 text-ink-3">
            未选定稿件：请先在下方选择一篇英文稿进行内容线索与出处核验；下方的通用英文投标核对清单与 RFI 模板仍可直接复制。
          </div>
        ) : !readiness ? (
          <div className="rounded-control border border-line bg-surface-2 px-3 py-2.5 text-xs leading-5 text-ink-2">
            <p className="font-medium text-ink">
              当前稿件：<span lang="en">{selectedDraft.titleEn}</span> · <span className="num">v{selectedDraft.version}</span>
            </p>
            <p className="mt-1 text-ink-3">
              等待后端完成结构化出处核验：结果返回前不显示通过状态，避免误判；下方纯英文模板仍可直接复制使用。
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface-2 px-3 py-2 text-xs">
              <span className="min-w-0 break-words font-medium text-ink">
                当前已核验稿件：<span lang="en">{selectedDraft.titleEn}</span> · <span className="num">v{selectedDraft.version}</span>
              </span>
              {readiness.detectedStockSeries.length > 0 && (
                <Badge tone="accent">匹配现货系列：{readiness.detectedStockSeries.join(' / ')}</Badge>
              )}
            </div>

            <ul className="grid gap-2.5 sm:grid-cols-2" aria-label="内容线索提示与服务端结构化出处校验">
              {readiness.checks.map(check => {
                const tone = check.passed ? 'ok' : !check.applicable ? 'muted' : 'warn';
                const statusText = check.passed ? '已命中' : !check.applicable ? '不适用' : '待补充';
                const kindLabel = check.kind === 'structured_evidence' ? '服务端结构化证据' : '内容线索提示';
                return (
                  <li key={check.id} className="min-w-0 rounded-card border border-line bg-surface-2 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
                        {check.passed ? (
                          <CheckCircle2 className="size-4 shrink-0 text-ok-ink" aria-hidden="true" />
                        ) : !check.applicable ? (
                          <MinusCircle className="size-4 shrink-0 text-ink-4" aria-hidden="true" />
                        ) : (
                          <CircleAlert className="size-4 shrink-0 text-amber-ink" aria-hidden="true" />
                        )}
                        {check.labelZh}
                      </span>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone="info">{kindLabel}</Badge>
                        <Badge tone={tone}>{statusText}</Badge>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs leading-5 text-ink-2">{check.detailZh}</p>
                    <p className="mt-1 text-[11px] leading-5 text-ink-4">{check.crmProofZh}</p>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        <section
          aria-label="客户成功项目投标材料核对"
          className="space-y-3 rounded-card border border-line bg-surface-2 p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink">
              <FileCheck2 className="size-4 shrink-0 text-accent" aria-hidden="true" />
              <span>项目投标与进场材料核对（先判适用性、后核证据 · 不算总百分比）</span>
            </div>
            <Badge tone={tierMeta.tone}>{tierMeta.label}</Badge>
          </div>

          <p className="text-xs leading-5 text-ink-3">{bidCheck.tierNoteZh}</p>
          {bidCheck.knowledgeCards?.map(card=><p key={card.kind+card.id} className="text-sm">已关联 · {card.title}（可核对依据 {card.evidenceIds.length} 项）</p>)}

          {bidCheck.addendumAlertZh && (
            <div
              role="alert"
              className="studio-alert-enter flex items-start gap-2 rounded-control border border-line bg-surface px-3 py-2 text-xs leading-5 text-hot"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{bidCheck.addendumAlertZh}</span>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="项目材料核对计数">
            <div className="rounded-control border border-line bg-surface px-2.5 py-2">
              <p className="text-[11px] text-ink-3">投标前必解</p>
              <p className={`num mt-0.5 text-base font-semibold ${bidCheck.counts.resolveBeforeSubmittal > 0 ? 'text-hot' : 'text-ink'}`}>
                {bidCheck.counts.resolveBeforeSubmittal}
              </p>
            </div>
            <div className="rounded-control border border-line bg-surface px-2.5 py-2">
              <p className="text-[11px] text-ink-3">业主/总包确认</p>
              <p className={`num mt-0.5 text-base font-semibold ${bidCheck.counts.ownerConfirm > 0 ? 'text-amber-ink' : 'text-ink'}`}>
                {bidCheck.counts.ownerConfirm}
              </p>
            </div>
            <div className="rounded-control border border-line bg-surface px-2.5 py-2">
              <p className="text-[11px] text-ink-3">已就绪</p>
              <p className="num mt-0.5 text-base font-semibold text-ok-ink">{bidCheck.counts.ready}</p>
            </div>
            <div className="rounded-control border border-line bg-surface px-2.5 py-2">
              <p className="text-[11px] text-ink-3">本项目不适用</p>
              <p className="num mt-0.5 text-base font-semibold text-ink-3">{bidCheck.counts.notApplicable}</p>
            </div>
          </div>

          {bidCheck.topGaps.length > 0 && (
            <div className="space-y-2">
              <p className="num text-xs font-semibold text-ink">最优先补齐的 {bidCheck.topGaps.length} 项材料缺口（缺什么 → 卡哪步 → 找谁确认 → 截止时间）</p>
              <ol className="space-y-2">
                {bidCheck.topGaps.map((gap, index) => (
                  <li key={gap.id} className="rounded-control border border-line bg-surface p-2.5 text-xs leading-5">
                    <p className="font-semibold text-ink">
                      {index + 1}. 缺失资料：{gap.missingDoc}
                    </p>
                    <p className="mt-1 text-ink-2">
                      阻塞步骤：{gap.blockedStep} · 找谁确认：{gap.askWhom} · 截止时间：{gap.deadline}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-4">依据：{gap.reason}</p>
                  </li>
                ))}
              </ol>
            </div>
          )}

          <details open={expert} className={disclosure}>
            <summary className="cursor-pointer font-medium">
              展开逐条适用性与证据范围矩阵（{bidCheck.items.length} 项 · {bidCheck.rulesVersion}）
            </summary>
            <ul className="mt-2.5 space-y-2">
              {bidCheck.items.map(item => {
                const appMeta = APPLICABILITY_LABELS[item.applicability];
                const evMeta = item.evidence ? REQ_EVIDENCE_LABELS[item.evidence] : null;
                return (
                  <li key={item.id} className="rounded-control border border-line bg-surface p-2.5 text-xs leading-5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="font-semibold text-ink">{item.labelZh}</span>
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone={appMeta.tone}>{appMeta.label}</Badge>
                        {evMeta ? (
                          <Badge tone={evMeta.tone}>{evMeta.label}</Badge>
                        ) : (
                          <Badge tone="muted">证据：不适用</Badge>
                        )}
                        {item.addendumFlagged && <Badge tone="bad">补遗待重核</Badge>}
                      </div>
                    </div>
                    <p className="mt-1 text-ink-2">{item.detailZh}</p>
                  </li>
                );
              })}
            </ul>
          </details>
        </section>

        <div className="space-y-2 border-t border-line pt-3">
          <p className="text-xs font-semibold text-ink">
            一键复制纯英文买家工具与发布素材（纯英文无汉字 · 无内部代号 · 无竞品参数）
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <CopyActionButton
              tone="primary"
              text={preBidChecklist}
              label="复制英文投标与进场核对清单"
              onCopied={() => reportFeedback('已复制英文投标与进场核对清单 ✓')}
              onError={() => reportFeedback('复制失败，请展开下方预览手动复制。', 'error')}
            />
            <CopyActionButton
              text={rfiBlock}
              label="复制英文 RFI 澄清块"
              onCopied={() => reportFeedback('已复制英文 RFI 澄清块 ✓')}
              onError={() => reportFeedback('复制失败，请展开下方预览手动复制。', 'error')}
            />
            <CopyActionButton
              text={llmsLine}
              label="复制 llms.txt 词条"
              onCopied={() => reportFeedback('已复制 llms.txt 词条 ✓')}
              onError={() => reportFeedback('复制失败，请展开下方预览手动复制。', 'error')}
            />
            <CopyActionButton
              text={cadCallout}
              label="复制英文 CAD 转化钩子块"
              onCopied={() => reportFeedback('已复制英文 CAD 转化钩子块 ✓')}
              onError={() => reportFeedback('复制失败，请展开下方预览手动复制。', 'error')}
            />
            <CopyActionButton
              text={jsonLdText}
              label="复制 JSON-LD"
              onCopied={() => reportFeedback('已复制 JSON-LD ✓')}
              onError={() => reportFeedback('复制失败，请展开下方预览手动复制。', 'error')}
            />
            {feedback && (
              <span
                key={feedback.tick}
                role={feedback.tone === 'error' ? 'alert' : 'status'}
                className={`${feedback.tone === 'error' ? 'studio-alert-enter text-hot' : 'studio-status-enter text-ok-ink'} text-xs font-medium`}
              >
                {feedback.text}
              </span>
            )}
          </div>
          {selectedAudit && !selectedAudit.schemaCopyable && (
            <p role="alert" className="studio-alert-enter text-xs text-hot">当前英文稿检测到中文字符或跨品牌字样，在审稿台清理后即可复制 JSON-LD。</p>
          )}
        </div>

        <details open={expert} className={disclosure}>
          <summary className="cursor-pointer font-medium">
            预览纯英文投标核对清单、RFI 澄清块、llms.txt、CAD 转化钩子与 D6 结构化证据核对
          </summary>
          <div className="mt-3 space-y-3">
            <div>
              <p className="font-semibold text-ink">Pre-Bid Submittal &amp; Site Interface Checklist (EN)</p>
              <pre lang="en" className="mt-1 whitespace-pre-wrap break-words rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">
                {preBidChecklist}
              </pre>
            </div>
            <div>
              <p className="font-semibold text-ink">RFI Clarification Block (EN)</p>
              <pre lang="en" className="mt-1 whitespace-pre-wrap break-words rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">
                {rfiBlock}
              </pre>
            </div>
            {llmsLine && (
              <div>
                <p className="font-semibold text-ink">llms.txt 单行词条</p>
                <pre lang="en" className="mt-1 whitespace-pre-wrap break-all rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">
                  {llmsLine}
                </pre>
              </div>
            )}
            <div>
              <p className="font-semibold text-ink">英文 CAD 排布与荷载转化钩子块</p>
              <pre lang="en" className="mt-1 whitespace-pre-wrap break-words rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">
                {cadCallout}
              </pre>
            </div>
            {compliance && (
              <div className="rounded-control border border-line bg-surface p-2.5 text-xs text-ink-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">D6 证据身份零污染核对（{compliance.schemaSpec}）</p>
                  <Badge tone={EVIDENCE_STATUS_LABELS[compliance.evidenceStatus].tone}>
                    {EVIDENCE_STATUS_LABELS[compliance.evidenceStatus].label}
                  </Badge>
                </div>
                <p className="num mt-1">
                  出处标识格式核验：{compliance.enumFormatValid ? '通过' : '存在旧出处标识或物料越权声明风险'} ·
                  结构化有效出处：{compliance.structuredRefCount} 项
                  {compliance.benchmarkOnlyRefCount > 0 ? `（另含 ${compliance.benchmarkOnlyRefCount} 项仅对标参考）` : ''} ·
                  已识别身份：{compliance.detectedIdentities.length ? compliance.detectedIdentities.join(', ') : '未绑定（待核验）'}
                </p>
                {compliance.validHttpSourceUrl === false && (
                  <p className="mt-1 text-hot">来源链接非合法 HTTP(S) 地址，服务端已拒绝将其计入权威证据。</p>
                )}
                {compliance.legacyIdentitiesFound.length > 0 && (
                  <p className="mt-1 text-hot">检测到旧枚举残留：{compliance.legacyIdentitiesFound.join(', ')}</p>
                )}
              </div>
            )}
          </div>
        </details>
      </div>
    </Card>
  );
}
