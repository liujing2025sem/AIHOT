#!/usr/bin/env node
// Single-source Industry Pack manager (build/CLI only, never imported by runtime).
// Commands:
//   node scripts/aihot-pack.ts list
//   node scripts/aihot-pack.ts validate [--all | <packId>]
//   node scripts/aihot-pack.ts select <packId>
//   node scripts/aihot-pack.ts verify-sync
//   node scripts/aihot-pack.ts kernel-hash
//   node scripts/aihot-pack.ts export-studio <outFile>
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { validateIndustryPack, type IndustryPack, type VerifiedPrimarySource } from '@aihot/contracts/industry-pack';
import { decodeRepeated, inspectCanonicalSourceUrl, scanDecodedPii, sourceReceiptSchema } from '@aihot/contracts/provenance';

export const REPO_ROOT = path.resolve(import.meta.dirname, '..');
export const PACKS_DIR = path.join(REPO_ROOT, 'packs');
export const SELECTED_PACK_FILE = path.join(REPO_ROOT, 'site', 'selected-pack.ts');

const nonEmpty = z.string().trim().min(1);
export const verifiedSourcesReceiptSchema = z.object({
  schema: z.literal('aihot-verified-sources/1'),
  sources: z.array(sourceReceiptSchema.pick({
    publisher: true, url: true, canonical_url: true, page_title: true, http_status: true, content_type: true,
    content_sha256: true, source_published_at: true, editorial_verified_at: true, anchor_quotes: true,
  }).required().extend({
    id: nonEmpty, packId: nonEmpty, title: nonEmpty, locator: sourceReceiptSchema.shape.locator,
    body_excerpt: nonEmpty.max(500), body_sha256: nonEmpty,
  })).min(1),
});
export type VerifiedSourceReceipt = z.infer<typeof verifiedSourcesReceiptSchema>['sources'][number];

export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

export function listPackIds(): string[] {
  if (!existsSync(PACKS_DIR)) return [];
  return readdirSync(PACKS_DIR, { withFileTypes: true })
    .filter(e => e.isDirectory() && existsSync(path.join(PACKS_DIR, e.name, 'pack.json')))
    .map(e => e.name)
    .sort();
}

export function readPackRaw(packId: string): { file: string; raw: string; sha256: string; pack: IndustryPack } {
  const file = path.join(PACKS_DIR, packId, 'pack.json');
  if (!existsSync(file)) throw new Error(`Pack manifest not found: ${file}`);
  const raw = readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const parsed = validateIndustryPack(JSON.parse(raw));
  if (parsed.packId !== packId) {
    throw new Error(`Pack folder "${packId}" does not match packId "${parsed.packId}"`);
  }
  return { file, raw, sha256: sha256Text(raw), pack: parsed };
}

/** Single authoritative pack safety scanner: delegates URL, proxy and PII checks to @aihot/contracts/provenance (D2). */
export function scanPackSafety(pack: IndustryPack, raw: string): string[] {
  const errors: string[] = [];
  const cms = pack.slot3Sources.registeredCmsQueryKeys;
  for (const surface of [raw, decodeRepeated(raw)]) {
    for (const m of surface.matchAll(/https?:\/\/[^\s"'<>\\\]]+/gi)) {
      const inspected = inspectCanonicalSourceUrl(m[0], cms);
      if (!inspected.ok && inspected.code === 'PROXY_REDIRECT_URL_FORBIDDEN') {
        errors.push(`PROXY_REDIRECT_URL_FORBIDDEN: ${m[0]}`);
      }
    }
  }
  if (pack.slot2Strategy.l2EvidenceAndRedlines.zeroPiiRequired) {
    for (const hit of scanDecodedPii(raw)) {
      errors.push(`PII_LEAKAGE_DETECTED (${hit.kind})`);
    }
  }
  for (const src of pack.slot3Sources.verifiedPrimarySources) {
    const inspected = inspectCanonicalSourceUrl(src.url, cms);
    if (!inspected.ok) {
      errors.push(`${inspected.code} (${src.id}): ${src.url}`);
    }
  }
  // Cross-brand contamination check for non-chipshow packs.
  if (pack.packId !== 'chipshow') {
    const ledCross = /\b(?:chipshow|chipshowledusa|c-slim|c-max-a|unishineled)\b/i;
    // Allow cross-brand rules ONLY inside internalBrandLeakPattern / complianceRedlines pattern definitions.
    const sanitizedForCross = JSON.stringify({
      displayName: pack.displayName,
      brandName: pack.brandName,
      slot1Identity: pack.slot1Identity,
      l0: pack.slot2Strategy.l0BrandSoul,
      l1: pack.slot2Strategy.l1BuyerPainMap,
      l3: pack.slot2Strategy.l3ParameterSlots,
      lanes: pack.slot2Strategy.strategicLanes,
      personas: pack.slot2Strategy.defaultGeoPersonas,
      sources: pack.slot3Sources,
      editorial: pack.slot4Editorial,
      delivery: pack.slot5Delivery,
    });
    if (ledCross.test(sanitizedForCross)) {
      errors.push(`CROSS_BRAND_CONTAMINATION: pack "${pack.packId}" contains Chipshow/LED brand tokens outside redline blockers`);
    }
  }
  return errors;
}

/** Single authoritative receipt verification shared by demo build and release packager (D4). */
export function assertVerifiedSourceReceipt(
  source: VerifiedPrimarySource,
  pack: IndustryPack,
  receipts: readonly VerifiedSourceReceipt[],
): VerifiedSourceReceipt {
  const matches = receipts.filter(row => row.packId === pack.packId && row.id === source.id);
  const [r] = matches;
  const ok = matches.length === 1 && r !== undefined
    && r.http_status === 200
    && r.url === source.url
    && r.url === r.canonical_url + (r.locator ?? '')
    && r.title === source.title
    && r.publisher === source.publisher
    && Boolean(r.page_title.trim())
    && r.body_excerpt.replace(/\s+/g, ' ').includes(source.anchor_quote.replace(/\s+/g, ' '))
    && /^[a-f0-9]{64}$/.test(r.body_sha256)
    && !/^(.)\1+$/.test(r.body_sha256)
    && inspectCanonicalSourceUrl(r.canonical_url, pack.slot3Sources.registeredCmsQueryKeys).ok
    && r.content_sha256 === source.content_sha256
    && r.anchor_quotes[0] === source.anchor_quote
    && r.source_published_at === source.source_published_at
    && r.editorial_verified_at === source.editorial_verified_at;
  if (!ok) throw new Error('Verified source mismatch: ' + source.id);
  return r;
}

/** Require full regenerated Studio projection parity, not just declared pack hashes (D4 / N2). */
export function verifyStudioBundleSync(bundleJson: string): ReturnType<typeof studioBundle> {
  const parsed = JSON.parse(bundleJson);
  const expected = studioBundle();
  if (JSON.stringify(parsed) !== JSON.stringify(expected)) {
    throw new Error('行业包投影已变更，请先重新执行 export-studio。');
  }
  return expected;
}

export function renderSelectedPackModule(pack: IndustryPack, sha256: string): string {
  return [
    '// AUTO-GENERATED by scripts/aihot-pack.ts from packs/' + pack.packId + '/pack.json.',
    '// DO NOT EDIT BY HAND. Writable authority is packs/' + pack.packId + '/pack.json.',
    `import type { ActivePackManifest } from '@aihot/contracts/industry-pack';`,
    `export { industryFor } from '../${pack.slot3Sources.editorialSourceIds.length ? 'packs/' + pack.packId + '/' : ''}industry/profile.ts';`,
    `export const ACTIVE_PACK_ID = ${JSON.stringify(pack.packId)};`,
    `export const PACK_SOURCE_SHA256 = ${JSON.stringify(sha256)};`,
    `export const ACTIVE_PACK: ActivePackManifest = ${JSON.stringify(pack, null, 2)};`,
    '',
  ].join('\n');
}

export function selectPack(packId: string) {
  const { raw, sha256, pack } = readPackRaw(packId);
  const safety = scanPackSafety(pack, raw);
  if (safety.length) throw new Error(`Pack "${packId}" failed safety validation:\n- ${safety.join('\n- ')}`);
  writeFileSync(SELECTED_PACK_FILE, renderSelectedPackModule(pack, sha256), 'utf8');
  return { packId: pack.packId, sha256 };
}

export function verifySelectedPackSync(): { ok: boolean; packId: string; expected: string; actual: string; fullBodyMatches: boolean } {
  if (!existsSync(SELECTED_PACK_FILE)) {
    throw new Error(`Missing generated projection ${SELECTED_PACK_FILE}`);
  }
  const text = readFileSync(SELECTED_PACK_FILE, 'utf8').replace(/\r\n/g, '\n');
  const idMatch = /export const ACTIVE_PACK_ID = "([^"]+)"/.exec(text);
  const shaMatch = /export const PACK_SOURCE_SHA256 = "([a-f0-9]{64})"/.exec(text);
  if (!idMatch || !shaMatch) throw new Error('Malformed site/selected-pack.ts header');
  const { sha256, pack } = readPackRaw(idMatch[1]!);
  const expectedModule = renderSelectedPackModule(pack, sha256);
  const fullBodyMatches = sha256Text(text) === sha256Text(expectedModule);
  return { ok: shaMatch[1] === sha256 && fullBodyMatches, packId: idMatch[1]!, expected: sha256, actual: shaMatch[1]!, fullBodyMatches };
}

const TEXT_EXTENSIONS = new Set([
  '.ts', '.tsx', '.js', '.mjs', '.cjs', '.jsx', '.json', '.md', '.txt', '.css', '.html', '.svg', '.sql', '.yml', '.yaml', '.xml',
]);

export function computeKernelHash(rootDir = REPO_ROOT): { sha256: string; fileCount: number } {
  const packagesDir = path.join(rootDir, 'packages');
  const files: string[] = [];
  function walk(dir: string) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist' || e.name === 'build') continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.isFile()) files.push(path.relative(rootDir, full).split(path.sep).join('/'));
    }
  }
  walk(packagesDir);
  files.sort();
  const h = createHash('sha256');
  for (const rel of files) {
    const rawBuf = readFileSync(path.join(rootDir, rel));
    const ext = path.extname(rel).toLowerCase();
    const isBinary = !TEXT_EXTENSIONS.has(ext) || rawBuf.includes(0);
    const fileHash = isBinary
      ? createHash('sha256').update(rawBuf).digest('hex')
      : sha256Text(rawBuf.toString('utf8').replace(/\r\n/g, '\n'));
    h.update(rel + '\0' + fileHash + '\n');
  }
  return { sha256: h.digest('hex'), fileCount: files.length };
}

/** A citation supports this quotation, never all commercial terms on the page. */
export function sourceQuotation(source: VerifiedPrimarySource) {
  if (!source.evidence_scope) throw new Error('Missing citation scope: ' + source.id);
  return {
    '@type': 'Quotation', text: source.anchor_quote, description: source.evidence_scope,
    citation: { '@type': 'CreativeWork', name: source.title, url: source.url,
      publisher: { '@type': 'Organization', name: source.publisher } },
  };
}

export function studioBundle() {
  const ids = listPackIds();
  const packs: Record<string, unknown> = {};
  const packHashes: Record<string, string> = {};
  for (const id of ids) {
    const { raw, sha256, pack } = readPackRaw(id);
    const safety = scanPackSafety(pack, raw);
    if (safety.length) throw new Error(`Pack "${id}" failed export safety:\n- ${safety.join('\n- ')}`);
    packHashes[id] = sha256;
    // Only the public profile and the policy fields read by the browser gate leave this module.
    packs[id] = {
      packId: pack.packId,
      sourceSha256: sha256,
      displayName: pack.displayName,
      brandName: pack.brandName,
      industryLabel: pack.industryLabel,
      industryLabelEn: pack.industryLabelEn,
      deliveryMode: pack.slot5Delivery.deliveryMode,
      ownedSites: pack.slot1Identity.ownedSites.map(s => ({ releaseKey: s.releaseKey, geoKey: s.geoKey, ownedDomain: s.ownedDomain, label: s.label })),
      independentWritingSites: pack.slot1Identity.independentWritingSites,
      l0BrandSoul: pack.slot2Strategy.l0BrandSoul,
      l1BuyerPainMap: pack.slot2Strategy.l1BuyerPainMap,
      l3ParameterSlots: pack.slot2Strategy.l3ParameterSlots,
      strategicLanes: pack.slot2Strategy.strategicLanes.map(({ key, label, shortLabel, strategy }) => ({ key, label, shortLabel, strategy })),
      complianceRedlines: pack.slot2Strategy.l2EvidenceAndRedlines.complianceRedlines,
      zeroPiiRequired: pack.slot2Strategy.l2EvidenceAndRedlines.zeroPiiRequired,
      internalBrandLeakPattern: pack.slot2Strategy.l2EvidenceAndRedlines.internalBrandLeakPattern,
      registeredCmsQueryKeys: pack.slot3Sources.registeredCmsQueryKeys,
      structuredSyncEndpoints: pack.slot2Strategy.l2EvidenceAndRedlines.structuredSyncEndpoints,
      verifiedPrimarySources: pack.slot3Sources.verifiedPrimarySources,
      aiStudioDemo: pack.slot5Delivery.aiStudioDemo,
    };
  }
  return {
    schemaVersion: 'aihot-studio-demo-bundle/1',
    mode: 'OFFLINE_SANDBOX',
    apiBindingPlaceholder: '/api/admin/studio/seo-geo/v4/',
    packOrder: ids,
    packHashes,
    bundleSha256: sha256Text(JSON.stringify(packHashes)),
    packs,
  };
}

export function exportStudioBundle(outPath: string) {
  const bundle = studioBundle();
  mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
  writeFileSync(outPath, JSON.stringify(bundle, null, 2) + '\n', 'utf8');
  return { outPath, packCount: bundle.packOrder.length, bundleSha256: bundle.bundleSha256, packHashes: bundle.packHashes };
}

if (import.meta.main) {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'list') {
    console.log(JSON.stringify(listPackIds(), null, 2));
  } else if (cmd === 'validate') {
    const ids = !arg || arg === '--all' ? listPackIds() : [arg];
    let failed = false;
    for (const id of ids) {
      const { raw, sha256, pack } = readPackRaw(id);
      const errors = scanPackSafety(pack, raw);
      console.log(JSON.stringify({ packId: id, sha256, ok: errors.length === 0, errors }));
      if (errors.length) failed = true;
    }
    if (failed) process.exitCode = 1;
  } else if (cmd === 'select') {
    if (!arg) throw new Error('Usage: select <packId>');
    console.log(JSON.stringify(selectPack(arg), null, 2));
  } else if (cmd === 'verify-sync') {
    const res = verifySelectedPackSync();
    console.log(JSON.stringify(res, null, 2));
    if (!res.ok) process.exitCode = 1;
  } else if (cmd === 'kernel-hash') {
    console.log(JSON.stringify(computeKernelHash(), null, 2));
  } else if (cmd === 'export-studio') {
    if (!arg) throw new Error('Usage: export-studio <outFile>');
    console.log(JSON.stringify(exportStudioBundle(arg), null, 2));
  } else {
    console.error('Usage: node scripts/aihot-pack.ts <list|validate|select|verify-sync|kernel-hash|export-studio>');
    process.exitCode = 1;
  }
}
