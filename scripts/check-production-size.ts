import { execFileSync } from 'node:child_process';
import { closeSync, existsSync, mkdtempDisposableSync, openSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

function physicalLines(source: string) {
  return source.split('\n').length - Number(!source || source.endsWith('\n'));
}

export function checkProductionSize(root: string, base?: string) {
  const ref = base && !/^0+$/.test(base) ? base : undefined;
  using scratch = mkdtempDisposableSync(path.join(tmpdir(), 'production-size-'));
  const output = path.join(scratch.path, 'git-output');
  const git = (...args: string[]) => {
    const fd = openSync(output, 'w');
    try { execFileSync('git', args, { cwd: root, stdio: ['ignore', fd, 'inherit'] }); }
    finally { closeSync(fd); }
    return readFileSync(output, 'utf8');
  };
  const previous = new Set(git('ls-tree', '-rz', '--name-only', ref ?? 'HEAD', '--', 'apps', 'packages').split('\0'));
  const files = git('ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', 'apps', 'packages').split('\0');
  const problems: string[] = [];
  for (const file of files) {
    if (!/\.tsx?$/.test(file) || /\/tests\/|\.test\.tsx?$/.test(file)) continue;
    const filename = path.join(root, file);
    if (!existsSync(filename)) continue;
    const lines = physicalLines(readFileSync(filename, 'utf8'));
    if (lines <= 800) continue;
    if (lines > 1000) problems.push(`${file}: ${lines} lines exceeds the 1000-line limit`);
    else if (!previous.has(file)) problems.push(`${file}: new production file has ${lines} lines (limit 800)`);
    else if (ref) {
      const before = physicalLines(git('show', `${ref}:${file}`));
      if (lines > before) problems.push(`${file}: grew from ${before} to ${lines} lines (limit 800)`);
    }
  }
  return problems;
}

if (import.meta.main) {
  const { values } = parseArgs({ options: { base: { type: 'string' } } });
  const problems = checkProductionSize(path.resolve(import.meta.dirname, '..'), values.base);
  if (problems.length) {
    console.error(problems.join('\n'));
    process.exitCode = 1;
  } else console.log('Production file sizes passed.');
}
