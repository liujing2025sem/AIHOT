// Repository-relative import graph used by the architecture tests and the local handoff.
import { createRequire } from "node:module";
import { parse } from "@babel/parser";
import { traverseFast } from "@babel/types";
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
const REAL_ROOT = realpathSync(ROOT);
export const BACKEND = "packages/backend/src";

/**
 * The source files under a folder, each named by its path from the repository root with "/" between the
 * parts on every system (path.relative gives backslashes on Windows): the rules compare and join these
 * names as POSIX paths.
 */
export function sources(dir: string, kind = /\.(?:[cm]?[jt]s|[jt]sx)$/): Array<{ file: string; text: string }> {
  const out: Array<{ file: string; text: string }> = [];
  for (const entry of readdirSync(path.join(ROOT, dir), { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !kind.test(entry.name)) continue;
    const full = path.join(entry.parentPath, entry.name);
    const file = path.relative(ROOT, full).split(path.sep).join("/");
    if (/\/(node_modules|build|\.react-router)\//.test(file)) continue;
    out.push({ file, text: readFileSync(full, "utf8") });
  }
  return out;
}

const PRODUCTION = ["packages/backend/src", "packages/contracts/src", "apps/api/src", "apps/worker/src", "apps/web/app"];
/** The site's modules (modules/<name>/), their tests and local tools left out. */
export const modules = (kind?: RegExp) => (existsSync(path.join(ROOT, "modules")) ? sources("modules", kind).filter(({ file }) => !/\/(tests|scripts)\//.test(file)) : []);
export const production = () => [...PRODUCTION.flatMap((dir) => sources(dir)), { file: "apps/web/server.ts", text: readFileSync(path.join(ROOT, "apps/web/server.ts"), "utf8") }, ...modules()];

// Contract imports can close a dependency loop even if TypeScript erases them at runtime.
export function inspectSource({ file, text }: { file: string; text: string }) {
  const tree = parse(text, {
    sourceType: "unambiguous",
    sourceFilename: file,
    createImportExpressions: true,
    plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"],
    attachComment: false,
  });
  const imports = new Set<string>();
  const runtime = new Set<string>();
  function record(spec: string, typeOnly = false) {
    imports.add(spec);
    if (!typeOnly) runtime.add(spec);
  }
  const drive = /^(?:file:\/{2,3})?[a-z]:[\\/]/i;
  let localRoot = false;
  let inlineDigest = false;
  traverseFast(tree, node => {
    switch (node.type) {
      case "StringLiteral":
        localRoot ||= drive.test(node.value);
        break;
      case "TemplateLiteral":
        localRoot ||= drive.test(node.quasis[0]!.value.raw);
        break;
      case "ImportDeclaration":
        record(node.source.value, node.importKind === "type" ||
          (node.specifiers.length > 0 && node.specifiers.every(s => s.type === "ImportSpecifier" && s.importKind === "type")));
        break;
      case "ExportAllDeclaration":
      case "ExportNamedDeclaration":
        if (node.source) record(node.source.value, node.exportKind === "type" ||
          (node.type === "ExportNamedDeclaration" && node.specifiers.length > 0 &&
            node.specifiers.every(s => s.type === "ExportSpecifier" && s.exportKind === "type")));
        break;
      case "ImportExpression":
        if (node.source.type === "StringLiteral") record(node.source.value);
        if (node.source.type === "TemplateLiteral" && !node.source.expressions.length)
          record(node.source.quasis[0]!.value.raw);
        break;
      case "TSImportType":
        imports.add(node.argument.value);
        break;
      case "TSExternalModuleReference":
        record(node.expression.value);
        break;
      case "CallExpression":
        if (node.callee.type === "MemberExpression" && node.callee.object.type === "CallExpression") {
          const { callee, arguments: args } = node.callee.object;
          if (callee.type === "Identifier" && callee.name === "createHash" &&
            args[0]?.type === "StringLiteral" && args[0].value === "sha256") inlineDigest = true;
        }
        if (node.callee.type === "Identifier" && node.callee.name === "require" && node.arguments[0]?.type === "StringLiteral")
          record(node.arguments[0].value);
    }
  });
  return { imports: [...imports], runtime, localRoot, inlineDigest };
}

export function dependencyGraph(files: Map<string, string[]>) {
  const visiting = new Set<string>(), done = new Set<string>(), cycles: string[] = [];
  const resolve = createRequire(import.meta.url).resolve;
  function local(file: string, spec: string) {
    if (spec.startsWith("@aihot/")) {
      const resolved = realpathSync(resolve(spec));
      const rel = path.relative(REAL_ROOT, resolved).split(path.sep).join("/");
      if (rel.startsWith("..") || path.isAbsolute(rel)) {
        throw new Error(`Workspace specifier ${spec} in ${file} resolved outside repository root: ${resolved}`);
      }
      return rel;
    }
    if (!spec.startsWith(".") && !spec.startsWith("~/")) return;
    const base = spec.startsWith("~/") ? "apps/web/app" : path.posix.dirname(file);
    const target = path.posix.join(base, spec.replace(/^~\//, "").split("?")[0]!);
    const baseName = target.replace(/\.jsx?$/, "");
    return [target, baseName + ".ts", baseName + ".tsx", target + "/index.ts", target + "/index.tsx"].find(p => files.has(p));
  }
  const edges = new Map<string, string[]>();
  for (const [file, specs] of files) {
    const dependencies = new Set<string>();
    for (const spec of specs) {
      const target = local(file, spec);
      if (target && files.has(target)) dependencies.add(target);
    }
    edges.set(file, [...dependencies].sort());
  }
  function visit(file: string) {
    if (done.has(file)) return;
    if (visiting.has(file)) {
      const chain = [...visiting];
      cycles.push([...chain.slice(chain.indexOf(file)), file].join(" → "));
      return;
    }
    visiting.add(file);
    for (const dependency of edges.get(file)!) visit(dependency);
    visiting.delete(file);
    done.add(file);
  }
  for (const file of files.keys()) visit(file);
  return { edges, cycles, resolveLocal: local };
}

export function inspectProject() {
  const packFiles = existsSync(path.join(ROOT, "packs")) ? sources("packs") : [];
  const files = [...production(), ...sources("site"), ...sources("industry"), ...packFiles, ...sources("scripts"), ...sources("deployment")];
  const facts = new Map(files.map(source => [source.file, inspectSource(source)]));
  const graph = dependencyGraph(new Map([...facts].map(([file, info]) => [file, info.imports])));
  return { facts, edges: graph.edges, cycles: graph.cycles, resolveLocal: graph.resolveLocal };
}

/** Transitive runtime reachability from browser entry points (apps/web/app and modules web surfaces). */
export function browserNodeViolations(project: ReturnType<typeof inspectProject>): string[] {
  const entries = [...project.facts.keys()].filter(file =>
    (file.startsWith("apps/web/app/") || /^modules\/[^/]+\/web(?:\.|\/)/.test(file)) &&
    !file.endsWith(".server.ts") && !file.endsWith(".server.tsx") && file !== "apps/web/app/entry.server.tsx",
  );
  const seen = new Set<string>();
  const stack = [...entries];
  const bad: string[] = [];
  while (stack.length) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const info = project.facts.get(file);
    if (!info) continue;
    for (const spec of info.runtime) {
      if (spec.startsWith("node:")) {
        bad.push(`${file} → ${spec}`);
        continue;
      }
      const target = project.resolveLocal(file, spec);
      if (target && project.facts.has(target) && !target.endsWith(".server.ts") && !seen.has(target)) {
        stack.push(target);
      }
    }
  }
  return bad.sort();
}

const CORE_BRAND_HARDCODING_RE = /chipshow|unishine|齐普|hemao|禾茂|mingpu|明普|us10009589b2|c-slim|cslim|c-max|cmax|c-smart|c-lite|c-easy|c-alloy|c-shine|c-carbon|novastar|nationstar|colorlight|linsn|huidu|novalct|viplex|ledvision|hdplayer|\babsen\b|unilumin|daktronics|leyard|liantronics|roe\s*visual|\bcoex\b|mx40|cs-geo-|led\s+display|commercial\s+led|led\s*商显|户外屏|灯珠|zhufu|祝福物流|中远海运|\bcosco\b|640x480|640×480|d1-fixed-3c8f80a13b57d97c7c28/i;
// A single occurrence per established wire key, route or pre-pack database owner.
// These literals identify existing contracts. A second copy does not inherit permission.
const legacyLiterals: Record<string, string[]> = {
  "site/pack.ts": ["chipshow"],
  "apps/web/app/features/admin/geo-v5-panels.tsx": ["firstPartyChipshow"],
  "apps/api/src/routes/admin-studio-seo-geo.ts": [
    "outdoorCslim", "/outdoor-cslim-pack", "/outdoor-cslim-tco-diff", "cmax4k", "/cmax-4k-pack", "/cmax-4k-inquiry",
  ],
};
const PROXY_REDIRECT_URL_RE = /vertexaisearch\.cloud\.google\.com\/grounding-api-redirect|(?:^|\/\/)(?:www\.)?google\.[a-z.]+\/url\?|bing\.com\/ck\/a\b/i;
const JINA_PROXY_URL_RE = /https?:\/\/r\.jina\.ai\//i;
const JINA_PROVIDER_FILES = new Set([
  "packages/backend/src/providers/jina.ts",
  "packages/backend/src/sources/collect.ts",
  "packages/backend/src/studio/studio.ts",
]);

/** Enforce zero brand/industry business literal hardcoding inside shared packages/, site/site.ts, and apps/. */
export function coreHardcodingViolations(): string[] {
  const hits: string[] = [];
  const scanFile = (file: string, text: string) => {
    const compatibility = new Set(legacyLiterals[file]);
    const tree = parse(text, {
      sourceType: "unambiguous",
      sourceFilename: file,
      createImportExpressions: true,
      plugins: file.endsWith("x") ? ["typescript", "jsx"] : ["typescript"],
      attachComment: false,
    });
    traverseFast(tree, node => {
      let value: string | null = null;
      if (node.type === "StringLiteral") value = node.value;
      else if (node.type === "JSXText") value = node.value;
      else if (node.type === "TemplateElement") value = node.value.raw;
      else if (node.type === "RegExpLiteral") value = node.pattern;
      if (!value || !CORE_BRAND_HARDCODING_RE.test(value)) return;
      if (compatibility.delete(value)) return;
      if (value.startsWith("@aihot/") || value.startsWith("./") || value.startsWith("../")) return;
      hits.push(`${file}:${node.loc?.start.line ?? 0} → ${JSON.stringify(value.slice(0, 80))}`);
    });
  };
  for (const dir of ["packages", "site", "industry", "apps/api/src", "apps/web/app", "apps/worker/src"]) {
    for (const { file, text } of sources(dir)) {
      // The generated projection is compared byte-for-byte with the selected pack in its own test.
      if (file !== "site/selected-pack.ts") scanFile(file, text);
    }
  }
  return hits;
}

/** Enforce zero search/grounding proxy redirect URLs in production code and packs (except regex definitions). */
export function proxyRedirectViolations(): string[] {
  const dirs = ["packages", "site", "industry", "apps", ...(existsSync(path.join(ROOT, "packs")) ? ["packs"] : [])];
  const hits: string[] = [];
  for (const dir of dirs) {
    for (const { file, text } of sources(dir, /\.(?:[cm]?[jt]s|[jt]sx|json)$/)) {
      if (file.endsWith("provenance.ts")) continue;
      for (const [idx, line] of text.split(/\r?\n/).entries()) {
        if (PROXY_REDIRECT_URL_RE.test(line)) hits.push(`${file}:${idx + 1}`);
        if (!JINA_PROVIDER_FILES.has(file) && JINA_PROXY_URL_RE.test(line)) hits.push(`${file}:${idx + 1}`);
      }
    }
  }
  return hits;
}

if (import.meta.main) {
  const { edges, cycles } = inspectProject();
  const coreHardcoding = coreHardcodingViolations();
  const proxyRedirects = proxyRedirectViolations();
  console.log(JSON.stringify({ edges: Object.fromEntries(edges), cycles, coreHardcoding, proxyRedirects }, null, 2));
  if (cycles.length || coreHardcoding.length || proxyRedirects.length) process.exitCode = 1;
}
