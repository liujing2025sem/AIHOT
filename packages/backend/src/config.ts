// Runtime configuration. Secrets are loaded per group (models, collectors, integrations, auth)
// from dotenv files, and only by the backend processes that need them.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { DEPLOYMENT, SITE } from "@aihot/site";
import { ACTIVE_PACK } from "@aihot/site/pack";

export const REPO_ROOT = path.resolve(import.meta.dirname, "../../..");

const env = process.env;
let modelCallsOverride: boolean | undefined;

function str(name: string, fallback?: string): string {
  const value = env[name];
  if (value !== undefined && value !== "") return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required environment variable ${name}`);
}

function int(name: string, fallback: number): number {
  const value = env[name];
  if (value === undefined || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) throw new Error(`Environment variable ${name} must be an integer`);
  return parsed;
}

/** On only when set to true, like every switch read straight from the environment. */
function bool(name: string, fallback: boolean): boolean {
  const value = env[name];
  if (value === undefined || value === "") return fallback;
  return value === "true";
}

export const isProduction = env.NODE_ENV === "production";

/** AIHOT_CREDENTIALS_DIR, else the site's own default (relative to the repository). */
const credentialsDir = env.AIHOT_CREDENTIALS_DIR || DEPLOYMENT.credentialsDir;

const dataDir = str("AIHOT_DATA_DIR", path.join(REPO_ROOT, ".data"));
const analyticsRoot = process.platform === "win32"
  ? `D:/${ACTIVE_PACK.slot1Identity.organization.analyticsFolder}`
  : path.resolve(REPO_ROOT, dataDir);

export const config = {
  databaseUrl: str("DATABASE_URL", "postgres://127.0.0.1:5432/aihot"),
  apiPort: int("API_PORT", 3001),
  // Every generated absolute link uses this address, whatever Host a request arrives with.
  siteUrl: str("SITE_URL", SITE.defaultUrl).replace(/\/+$/, ""),
  egressProxyUrl: env.EGRESS_PROXY_URL || null,
  allowPrivateNetworkFetch: bool("ALLOW_PRIVATE_NETWORK_FETCH", false),
  /** Whole host names of self-hosted feed services on private addresses; only listing fetches use them. */
  privateFeedHosts: (env.PRIVATE_FEED_HOSTS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean),
  feishuContentPushEnabled: bool("FEISHU_CONTENT_PUSH_ENABLED", false),
  get feishuInternalEnabled(): boolean { return bool("FEISHU_INTERNAL_ENABLED", false); },
  get wpDraftPushEnabled(): boolean { return bool("WP_DRAFT_PUSH_ENABLED", false); },
  /** Deployment capability. WordPress writes require explicit deployment configuration. */
  get studioDeliveryMode(): 'manual' | 'wordpress' {
    const value = env.STUDIO_DELIVERY_MODE?.trim();
    if (!value || value === 'manual') return 'manual';
    if (value === 'wordpress') return 'wordpress';
    throw new Error('STUDIO_DELIVERY_MODE must be manual or wordpress');
  },
  indexNowSubmitEnabled: bool("INDEXNOW_SUBMIT_ENABLED", false),
  /** IndexNow key (32 hex characters); without one nothing is submitted and no key file is served. */
  indexNowKey: /^[0-9a-f]{32}$/.test(env.INDEXNOW_KEY ?? "") ? env.INDEXNOW_KEY! : null,
  /** Optional directory of per-group dotenv files (models.env, collectors.env, …); normally everything is in .env. */
  credentialsDir: credentialsDir ? path.resolve(REPO_ROOT, credentialsDir) : null,
  dataDir,
  get camosRoot() { return str("AIHOT_CAMOS_ROOT", "").trim(); },
  // Retain the installed Windows collector's output directory, also used by the daily scripts.
  supervisionRoot: path.resolve(REPO_ROOT, str("STUDIO_SUPERVISION_ROOT", path.join(analyticsRoot, "supervision_v1"))),
  analyticsRoot,
  // Name of this deployment in alerts ("production" sends them without a prefix).
  environmentName: str("AIHOT_ENVIRONMENT", isProduction ? "production" : "development"),
  // External-action valves: off unless the environment turns them on.
  get collectEnabled(): boolean {
    const raw = env.COLLECT_ENABLED;
    if (raw !== undefined && raw !== "") return raw === "true";
    return credential("collectors", "COLLECT_ENABLED") === "true";
  },
  get modelCallsEnabled(): boolean { return modelCallsOverride ?? (channelCredential("MODEL_CALLS_ENABLED") === "true"); },
  set modelCallsEnabled(value: boolean) { modelCallsOverride = value; },
  devAdmin: env.DEV_AUTH_ROLE === "admin" ? { displayName: env.DEV_AUTH_DISPLAY_NAME || "Dev Admin" } : null,
  /** Optional account name; unset deployments retain password-only sign-in. */
  adminUsername: env.ADMIN_USERNAME?.trim() || null,
  /** The admin password (at least 11 characters). Feishu sign-in below is optional. */
  adminPassword: env.ADMIN_PASSWORD || null,
  adminUnionIds: (env.ADMIN_FEISHU_UNION_IDS || "").split(",").map((v) => v.trim()).filter(Boolean),
  adminEmails: (env.ADMIN_EMAILS || "").split(",").map((v) => v.trim().toLowerCase()).filter(Boolean),
};

export type CredentialGroup = "models" | "collectors" | "integrations" | "auth";

const groupCache = new Map<CredentialGroup, Record<string, string>>();

/** The file a group is kept in, under AIHOT_CREDENTIALS_DIR: the site's name for it, else <group>.env. */
function groupFile(group: CredentialGroup): string {
  return DEPLOYMENT.credentialFiles[group] ?? `${group}.env`;
}

/**
 * Loads one credential group from an optional dotenv file (AIHOT_CREDENTIALS_DIR/<group>.env). Values
 * in the environment always win; a normal deployment only uses environment variables (.env).
 */
export function credentials(group: CredentialGroup): Record<string, string> {
  const cached = groupCache.get(group);
  if (cached) return cached;
  const file = config.credentialsDir ? path.join(config.credentialsDir, groupFile(group)) : null;
  const parsed: Record<string, string> = file && existsSync(file) ? (parseEnv(readFileSync(file, "utf8")) as Record<string, string>) : {};
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) merged[key] = env[key] ?? value;
  groupCache.set(group, merged);
  return merged;
}

export function credential(group: CredentialGroup, name: string): string | null {
  const value = env[name] ?? credentials(group)[name];
  return value && value.trim() !== "" ? value : null;
}

/** Channel keys stay in the existing models dotenv file, or the deployment's original .env. */
export function modelCredentialFile(): string {
  return config.credentialsDir ? path.join(config.credentialsDir, groupFile("models")) : path.join(REPO_ROOT, ".env");
}

/** Read the file each time so a separate worker sees saved or cleared keys without restarting. */
export function channelCredential(name: string): string | null {
  const file = modelCredentialFile();
  const parsed = existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const value = Object.hasOwn(parsed, name) ? parsed[name] : credential("models", name);
  return value?.trim() || null;
}

export function channelCredentialSource(name: string): "environment" | "credential-file" | "missing" {
  if (!channelCredential(name)) return "missing";
  const file = modelCredentialFile();
  return existsSync(file) && Object.hasOwn(parseEnv(readFileSync(file, "utf8")), name) ? "credential-file" : "environment";
}

/** A blank assignment deliberately shadows old process.env values after an explicit key deletion. */
export async function saveChannelCredential(name: string, value: string): Promise<void> {
  if (!/^[A-Z][A-Z0-9_]*$/.test(name) || /[\r\n\0]/.test(value) || (value.includes("'") && value.includes('"'))) {
    throw Object.assign(new Error("密钥格式不支持换行或同时包含两种引号"), { statusCode: 400 });
  }
  const file = modelCredentialFile();
  await mkdir(path.dirname(file), { recursive: true });
  const original = await readFile(file, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return "";
    throw error;
  });
  const quote = value.includes("'") ? '"' : "'";
  const assignment = `${name}=${quote}${value}${quote}`;
  const pattern = new RegExp(`^(?:export\\s+)?${name}\\s*=.*$`, "gm");
  const next = pattern.test(original) ? original.replace(pattern, () => assignment) : `${original}${original.endsWith("\n") || !original ? "" : "\n"}${assignment}\n`;
  const temporary = `${file}.${randomBytes(8).toString("hex")}.tmp`;
  try {
    await writeFile(temporary, next, { mode: 0o600 });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch((error: NodeJS.ErrnoException) => { if (error.code !== "ENOENT") throw error; });
  }
  groupCache.delete("models");
}

const PLACEHOLDER = /^(changeme|placeholder|dummy|test|xxx+|your[-_ ].*|<.*>)$/i;

/** Production refuses to start with missing or placeholder critical secrets, or dev-login bypasses. */
export function assertProductionSecrets(names: ReadonlyArray<readonly [CredentialGroup, string]>): void {
  if (!isProduction) return;
  const problems: string[] = [];
  for (const [group, name] of names) {
    const value = credential(group, name);
    if (!value || PLACEHOLDER.test(value) || value.length < 8) problems.push(name);
  }
  for (const key of Object.keys(env)) if (key.startsWith("DEV_AUTH_")) problems.push(`${key} (dev login bypass)`);
  if (config.allowPrivateNetworkFetch) problems.push("ALLOW_PRIVATE_NETWORK_FETCH");
  if (problems.length > 0) throw new Error(`Refusing to start in production: ${problems.join(", ")}`);
}
