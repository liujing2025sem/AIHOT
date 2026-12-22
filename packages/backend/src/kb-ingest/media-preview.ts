import { randomUUID } from 'node:crypto';
import { sha256 } from '../lib/ids.ts';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.ts';

export const derivativePreviewPath = (sha256: string) => path.resolve(config.dataDir, 'studio-figures', sha256 + '.jpg');

/** Only a complete derivative may become visible at its content-addressed path. */
export async function storeDerivativePreview(expectedHash: string, jpg: Uint8Array) {
  if (sha256(jpg) !== expectedHash)
    throw new Error('Local derivative JPG does not match derivative_sha256');
  const file = derivativePreviewPath(expectedHash);
  await mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temp, jpg);
    await rename(temp, file);
  } finally {
    await rm(temp, { force: true });
  }
}
