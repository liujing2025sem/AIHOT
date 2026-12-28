import { useState } from 'react';
import { FileUp, FolderOpen } from 'lucide-react';
import { Button } from '@aihot/web/features/admin/ui';
import { useAdminAction } from '@aihot/web/features/admin/action';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from '@aihot/web/components/ui/primitives/dialog';
import { apiPath } from '../module.ts';
import { stages, type BatchReceipt, type RunCatalog } from '../contract.ts';
import { beijing } from './overview.tsx';

export function Imports({ runs, error: sourceError }: RunCatalog) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState<BatchReceipt | null>(null);
  const [reading, setReading] = useState(false);
  const { run, busy, lastOutcome } = useAdminAction();
  const pending = busy || reading;

  async function submit(input: unknown) {
    setError('');
    setReceipt(null);
    const result = await run<BatchReceipt>('POST', apiPath + '/imports', input);
    setReceipt(result);
  }
  async function upload(file: File) {
    setReceipt(null);
    if (file.size > 10 * 1024 * 1024) return setError('文件超过 10 MB，请按批次拆分。');
    setReading(true);
    let items: unknown;
    try {
      items = JSON.parse(await file.text());
    } catch (issue) {
      setError(
        issue instanceof SyntaxError
          ? '无法解析 JSON，请选择 Horizon 的新闻结果文件。'
          : '无法读取文件，请检查文件权限。',
      );
      return;
    } finally {
      setReading(false);
    }
    await submit({ kind: 'upload', items });
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setReceipt(null);
        setError('');
      }}
    >
      <DialogTrigger className="hz-primary">
        <FileUp size={16} aria-hidden="true" />
        导入新闻
      </DialogTrigger>
      <DialogContent className="hz-import">
        <DialogTitle>导入 Horizon 新闻</DialogTitle>
        <DialogDescription>只保存标题、摘要、出处和已有的分析。不会启动采集、付费评分或发布。</DialogDescription>
        {receipt && (
          <div className="hz-receipt" role="status">
            {receipt.repeated
              ? '相同内容已经导入，无需重复操作。'
              : `共 ${receipt.received} 条，新增 ${receipt.added} 条，更新 ${receipt.refreshed} 条，合并或保留 ${receipt.received - receipt.added - receipt.refreshed - receipt.skipped} 条。`}
            {receipt.skipped > 0 && ` 跳过 ${receipt.skipped} 条占位链接。`}
          </div>
        )}
        {error ? (
          <p role="alert">{error}</p>
        ) : (
          !receipt && lastOutcome && lastOutcome.status !== 'saved' && <p role="alert">{lastOutcome.message}</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const file = new FormData(e.currentTarget).get('file');
            if (file instanceof File && !pending) void upload(file);
          }}
        >
          <label>
            选择结果文件
            <input type="file" accept=".json,application/json" name="file" required disabled={pending} />
          </label>
          <p>支持原始、已评分、已筛选和增强后的 *_items.json，每批最多 1,000 条。</p>
          <Button type="submit" busy={pending} size="sm">
            导入文件
          </Button>
        </form>
        <h3>
          <FolderOpen size={17} />
          本机批次
        </h3>
        {sourceError ? (
          <p role="alert">{sourceError}</p>
        ) : runs === null ? (
          <p>尚未连接 Horizon 运行目录，可以直接导入文件。</p>
        ) : runs.length === 0 ? (
          <p>目录中还没有批次。</p>
        ) : (
          runs.map((batch) => (
            <form
              key={batch.name}
              className="hz-run"
              onSubmit={(e) => {
                e.preventDefault();
                if (!pending)
                  void submit({
                    kind: 'run',
                    name: batch.name,
                    stage: new FormData(e.currentTarget).get('stage'),
                  });
              }}
            >
              <div>
                <strong>
                  {batch.createdAt ? beijing.format(new Date(batch.createdAt)) : '批次信息异常'}　采集{' '}
                  {batch.count} 条
                </strong>
                <p>
                  {batch.status === 'success'
                    ? '采集完成'
                    : batch.status === 'partial_failure'
                      ? '部分成功'
                      : batch.status === 'running'
                        ? '采集中'
                        : batch.status === 'invalid'
                          ? '批次不可读'
                          : '未完成'}{' '}
                  · {batch.name.slice(-8)}
                </p>
              </div>
              {batch.count > 0 &&
                batch.stages.length > 0 &&
                ['success', 'partial_failure'].includes(batch.status) && (
                  <>
                    <select name="stage" aria-label={'选择阶段 ' + batch.name}>
                      {batch.stages.map((stage) => (
                        <option value={stage} key={stage}>
                          {stages[stage]}
                        </option>
                      ))}
                    </select>
                    <Button type="submit" size="sm" disabled={pending}>
                      导入批次
                    </Button>
                  </>
                )}
            </form>
          ))
        )}
      </DialogContent>
    </Dialog>
  );
}
