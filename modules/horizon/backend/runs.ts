import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { stages, type SourceRun, type RunCatalog, type Stage } from '../contract.ts';

const runId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/);
const runMetadata = z.object({
  run_id: runId,
  created_at: z.iso.datetime({ offset: true }),
  raw_count: z.number().int().nonnegative().optional(),
  fetch_status: z.string().min(1).max(40).optional(),
});
export const importRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('upload'), items: z.unknown() }).strict(),
  z.object({ kind: z.literal('run'), name: runId, stage: z.enum(Object.keys(stages) as Stage[]) }).strict(),
]);

async function jsonFile(file: string): Promise<unknown> {
  const handle = await open(file, 'r').catch((error: NodeJS.ErrnoException) => {
    if (error.code) throw Object.assign(new Error('批次文件不可用，请刷新后检查该阶段。'), { statusCode: 400 });
    throw error;
  });
  try {
    if ((await handle.stat()).size > 10 * 1024 * 1024) {
      throw Object.assign(new Error('请选择不超过 10 MB 的结果文件。'), { statusCode: 413 });
    }
    const data = await handle.readFile('utf8');
    return JSON.parse(data);
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      throw Object.assign(new Error('无法读取该批次文件，请重新核对目录和读取权限。'), { statusCode: 400 });
    }
    if (error instanceof SyntaxError)
      throw Object.assign(new Error('Horizon 结果不是完整的 JSON，请等写入完成后再读取。'), { statusCode: 400 });
    throw error;
  } finally {
    await handle.close();
  }
}

async function describeRun(root: string, name: string): Promise<SourceRun> {
  const invalid = { name, status: 'invalid', createdAt: null, count: 0, stages: [] };
  try {
    const files = new Set(
      (await readdir(join(root, name), { withFileTypes: true }))
        .filter((file) => file.isFile())
        .map((file) => file.name),
    );
    if (!files.has('meta.json')) return invalid;
    const meta = runMetadata.safeParse(await jsonFile(join(root, name, 'meta.json')));
    if (!meta.success || meta.data.run_id !== name) return invalid;
    const { created_at, raw_count, fetch_status } = meta.data;
    if (raw_count === undefined || !fetch_status) return { ...invalid, status: 'running', createdAt: created_at };
    const available = (Object.keys(stages) as Stage[]).filter((stage) => files.has(stage + '_items.json'));
    return { name, status: fetch_status, count: raw_count, createdAt: created_at, stages: available };
  } catch (error) {
    if (error instanceof Error && ('code' in error || 'statusCode' in error)) return invalid;
    throw error;
  }
}

export async function catalog(root = process.env.HORIZON_RUNS_DIR): Promise<RunCatalog> {
  if (!root) return { runs: null, error: null };
  try {
    const directories = (await readdir(root, { withFileTypes: true }))
      .filter((dir) => dir.isDirectory() && runId.safeParse(dir.name).success)
      .map((dir) => dir.name)
      .sort()
      .reverse()
      .slice(0, 30);
    const runs: SourceRun[] = [];
    for (const name of directories) runs.push(await describeRun(root, name));
    return { runs, error: null };
  } catch (error) {
    if (error instanceof Error && 'code' in error) {
      return { runs: null, error: '无法读取运行目录，请检查位置和访问权限。可以继续导入本地文件。' };
    }
    throw error;
  }
}

export async function readRun(name: string, stage: Stage, root = process.env.HORIZON_RUNS_DIR) {
  const { runs } = await catalog(root);
  const run = runs?.find((r) => r.name === name);
  if (
    !root ||
    !run?.stages.includes(stage) ||
    !run.count ||
    !['success', 'partial_failure'].includes(run.status)
  ) {
    throw Object.assign(new Error('找不到可导入的批次或阶段，请刷新列表。'), { statusCode: 400 });
  }
  const items = await jsonFile(join(root, name, stage + '_items.json'));
  if (stage === 'raw' && (!Array.isArray(items) || items.length !== run.count)) {
    throw Object.assign(new Error('采集数量和批次记录不一致，请核对文件。'), { statusCode: 400 });
  }
  return { items, label: name + ' · ' + stages[stage] + (run.status === 'success' ? '' : '（部分成功）') };
}
