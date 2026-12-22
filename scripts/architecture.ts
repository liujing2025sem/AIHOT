// Repository-relative import graph used by the architecture tests and the local handoff.
import { createRequire } from "node:module";
import { parse } from "@babel/parser";
import { traverseFast } from "@babel/types";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(import.meta.dirname, "..");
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
    if (spec.startsWith("@aihot/")) return path.relative(ROOT, resolve(spec)).split(path.sep).join("/");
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
  return { edges, cycles };
}

export function inspectProject() {
  const files = [...production(), ...sources("site"), ...sources("industry"), ...sources("scripts"), ...sources("deployment")];
  const facts = new Map(files.map(source => [source.file, inspectSource(source)]));
  const graph = dependencyGraph(new Map([...facts].map(([file, info]) => [file, info.imports])));
  return { facts, ...graph };
}

if (import.meta.main) {
  const { edges, cycles } = inspectProject();
  console.log(JSON.stringify({ edges: Object.fromEntries(edges), cycles }, null, 2));
  if (cycles.length) process.exitCode = 1;
}
