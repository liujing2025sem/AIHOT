import { useMemo, useState } from 'react';
import { CheckCircle2, CircleAlert, Copy, MinusCircle } from 'lucide-react';
import {
  buildCadConversionCalloutEn,
  buildLlmsTxtEntry,
  CHIPSHOW_CRM_WIN_BASELINE,
  evaluateCommercialConversionReadiness,
  type CommercialConversionReadiness,
  type D6ComplianceSummary,
  type DraftAudit,
  type DraftOption,
} from '@aihot/contracts/studio-seo-geo';
import { copyText } from '../../lib/clipboard';
import { useOperatorMode } from './operator-mode';
import { Badge, Button, Card } from './ui';

type Props = {
  selectedDraft: (DraftOption & { bodyEn: string }) | null;
  selectedAudit?: DraftAudit;
  conversionReadiness?: CommercialConversionReadiness | null;
  llmsTxtEntry?: string | null;
  cadConversionCalloutEn?: string | null;
  d6ComplianceSummary?: D6ComplianceSummary | null;
};

const disclosure = 'operator-disclosure mt-3 rounded-control bg-bg-sunk px-3 py-2 text-xs leading-6';

export function GeoConversionKitCard({
  selectedDraft,
  selectedAudit,
  conversionReadiness,
  llmsTxtEntry,
  cadConversionCalloutEn,
  d6ComplianceSummary,
}: Props) {
  const expert = useOperatorMode() === 'expert';
  const [feedback, setFeedback] = useState('');

  const readiness = useMemo(() => {
    if (conversionReadiness) return conversionReadiness;
    if (!selectedDraft) return null;
    return evaluateCommercialConversionReadiness({
      titleEn: selectedDraft.titleEn,
      bodyEn: selectedDraft.bodyEn,
    });
  }, [conversionReadiness, selectedDraft]);

  const compliance: D6ComplianceSummary | null = d6ComplianceSummary ?? readiness?.d6ComplianceSummary ?? null;

  const llmsLine = useMemo(() => {
    if (llmsTxtEntry) return llmsTxtEntry;
    if (!selectedDraft) return '';
    return buildLlmsTxtEntry({
      titleEn: selectedDraft.titleEn,
      summaryEn: selectedDraft.bodyEn.slice(0, 220),
      linkedSeries: readiness?.detectedStockSeries ?? [],
    });
  }, [llmsTxtEntry, selectedDraft, readiness]);

  const cadCallout = useMemo(() => {
    if (cadConversionCalloutEn) return cadConversionCalloutEn;
    if (!selectedDraft) return '';
    return buildCadConversionCalloutEn({
      titleEn: selectedDraft.titleEn,
      linkedSeries: readiness?.detectedStockSeries ?? [],
    });
  }, [cadConversionCalloutEn, selectedDraft, readiness]);

  async function handleCopy(text: string, okText: string) {
    try {
      await copyText(text);
      setFeedback(okText);
    } catch {
      setFeedback('复制失败，请展开下方预览手动复制。');
    }
  }

  const crm = CHIPSHOW_CRM_WIN_BASELINE;
  const jsonLdText = selectedAudit?.schemaCopyable ? JSON.stringify(selectedAudit.jsonLd, null, 2) : '';

  return (
    <Card
      title="成交转化钩子体检（基于 1,367 赢单铁证）+ 一键发布素材"
      right={readiness ? (
        <Badge tone={readiness.passedCount === 4 ? 'ok' : readiness.passedCount >= 2 ? 'warn' : 'bad'}>
          <span className="text-ink">{readiness.passedCount}/{readiness.totalChecks} 项命中</span>
        </Badge>
      ) : undefined}
    >
      <p className="text-xs leading-6 text-ink-3">
        确定性规则对照 CRM 一手赢单基线（{crm.wonDealsTotal.toLocaleString()} 赢单：{crm.smbSweetSpotSharePct}% 为 &le;{crm.smbSweetSpotMaxSqm}㎡，
        {crm.cadAndSizingShareOfSupportedWonPct}% 需 CAD 排布/选型支持，{crm.localStockSharePct}% 调拨美/荷仓现货 · {crm.evidenceIdentity}）。
      </p>

      {!selectedDraft || !readiness ? (
        <p className="mt-3 text-sm text-ink-3">暂无可体检的英文稿，请先在下方选择一篇英文稿。</p>
      ) : (
        <div className="mt-3 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-line bg-surface-2 px-3 py-2 text-xs">
            <span className="min-w-0 break-words font-medium text-ink">
              当前体检稿件：<span lang="en">{selectedDraft.titleEn}</span> · v{selectedDraft.version}
            </span>
            {readiness.detectedStockSeries.length > 0 && (
              <Badge tone="accent">匹配现货系列：{readiness.detectedStockSeries.join(' / ')}</Badge>
            )}
          </div>

          <ul className="grid gap-2.5 sm:grid-cols-2" aria-label="四项成交转化信号">
            {readiness.checks.map(check => {
              const tone = check.passed ? 'ok' : !check.applicable ? 'muted' : 'warn';
              const statusText = check.passed ? '已命中' : !check.applicable ? '非现货系列' : '待补充';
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
                    <Badge tone={tone}>{statusText}</Badge>
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-ink-2">{check.detailZh}</p>
                  <p className="mt-1 text-[11px] leading-5 text-ink-4">{check.crmProofZh}</p>
                </li>
              );
            })}
          </ul>

          <div className="space-y-2 border-t border-line pt-3">
            <p className="text-xs font-semibold text-ink">一键发布素材（纯英文零汉字 · 经由剪贴板安全复制）</p>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                tone="primary"
                disabled={!llmsLine}
                onClick={() => void handleCopy(llmsLine, '已复制 llms.txt 词条 ✓')}
              >
                <Copy className="size-3.5" aria-hidden="true" />复制 llms.txt 词条
              </Button>
              <Button
                size="sm"
                disabled={!cadCallout}
                onClick={() => void handleCopy(cadCallout, '已复制英文 CAD 转化钩子块 ✓')}
              >
                <Copy className="size-3.5" aria-hidden="true" />复制英文 CAD 转化钩子块
              </Button>
              <Button
                size="sm"
                disabled={!jsonLdText}
                onClick={() => void handleCopy(jsonLdText, '已复制 JSON-LD ✓')}
              >
                <Copy className="size-3.5" aria-hidden="true" />复制 JSON-LD
              </Button>
              {feedback && <span role="status" className="text-xs font-medium text-ok-ink">{feedback}</span>}
            </div>
            {selectedAudit && !selectedAudit.schemaCopyable && (
              <p className="text-xs text-hot">当前稿件触发英文护栏（汉字或跨品牌字样），修复后解锁 JSON-LD 复制。</p>
            )}
          </div>

          <details open={expert} className={disclosure}>
            <summary className="cursor-pointer font-medium">预览 llms.txt 词条、CAD 转化钩子块与 D6 五级证据合规</summary>
            <div className="mt-3 space-y-3">
              <div>
                <p className="font-semibold text-ink">llms.txt 单行词条</p>
                <pre lang="en" className="mt-1 whitespace-pre-wrap break-all rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">{llmsLine}</pre>
              </div>
              <div>
                <p className="font-semibold text-ink">英文 CAD 排布与荷载转化钩子块</p>
                <pre lang="en" className="mt-1 whitespace-pre-wrap break-words rounded-control bg-surface p-2.5 font-mono text-xs text-ink-2">{cadCallout}</pre>
              </div>
              {compliance && (
                <div className="rounded-control border border-line bg-surface p-2.5 text-xs text-ink-2">
                  <p className="font-semibold text-ink">D6 证据身份零污染核对（{compliance.schemaSpec}）</p>
                  <p className="mt-1">
                    5 级枚举合规：{compliance.valid5Tier ? '通过' : '存在旧枚举或 BOM 越权风险'} ·
                    已识别身份：{compliance.detectedIdentities.length ? compliance.detectedIdentities.join(', ') : '未显式标注（依赖原文链接）'}
                  </p>
                  {compliance.legacyIdentitiesFound.length > 0 && (
                    <p className="mt-1 text-hot">检测到旧枚举残留：{compliance.legacyIdentitiesFound.join(', ')}</p>
                  )}
                </div>
              )}
            </div>
          </details>
        </div>
      )}
    </Card>
  );
}
