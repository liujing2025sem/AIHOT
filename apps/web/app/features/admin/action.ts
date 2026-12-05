// Client-side admin commands: same-origin fetch to /api/admin/* with the session's CSRF token,
// canonical payload-derived Idempotency-Key retention, synchronous double-click protection,
// per-command concurrent pending tracking, bounded timeout, and 3-state outcome recovery.
import { useCallback, useMemo, useRef, useState } from "react";
import { useRevalidator, useRouteLoaderData } from "react-router";
import type { AdminMe } from "@aihot/contracts/admin";
import { toast } from "./toast";

export type AdminActionMethod = "POST" | "PATCH" | "PUT" | "DELETE";
export type AdminActionOutcomeStatus = "saved" | "rejected" | "unknown";
export type AdminActionReason =
  | "ok"
  | "http_error"
  | "gateway_error"
  | "unauthorized"
  | "html_response"
  | "truncated_json"
  | "timeout"
  | "network";

export interface AdminActionOutcome {
  status: AdminActionOutcomeStatus;
  reason: AdminActionReason;
  label: string;
  method: AdminActionMethod;
  path: string;
  httpStatus: number | null;
  message: string | null;
  idempotencyKey: string | null;
  authExpired?: boolean;
  reauthUrl?: string;
}

export interface AdminActionOptions {
  onUnprocessable?: (data: unknown) => void;
  success?: string;
  label?: string;
  revalidate?: boolean;
  timeoutMs?: number;
  redirectOn401?: boolean;
  signal?: AbortSignal;
}

export interface ResponseLike {
  ok: boolean;
  status: number;
  redirected?: boolean;
  url?: string;
  headers: { get(name: string): string | null };
}

export type ParsedAdminResponse =
  | { outcome: "saved"; data: unknown; httpStatus: number }
  | { outcome: "rejected"; reason: "unauthorized" | "html_response" | "http_error"; httpStatus: number; message: string; authExpired?: boolean; validation?: unknown }
  | { outcome: "unknown"; reason: "truncated_json" | "gateway_error"; httpStatus: number; message: string };

export interface AdminActionRunnerDeps {
  getCsrf: () => string;
  revalidate: () => void;
  toast: (text: string, tone?: "ok" | "error" | "info") => void;
  fetchImpl?: typeof fetch;
  getCurrentPath?: () => string;
  redirect?: (url: string) => void;
  newKey?: () => string;
  onPendingChange?: (pendingLabels: readonly string[]) => void;
  onOutcomeChange?: (outcome: AdminActionOutcome) => void;
}

export interface AdminActionRunner {
  run: <T = unknown>(
    method: AdminActionMethod,
    path: string,
    body?: unknown,
    opts?: AdminActionOptions,
  ) => Promise<T | null>;
  isPending: (label: string) => boolean;
  getPendingLabels: () => readonly string[];
  getLastOutcome: () => AdminActionOutcome | null;
}

export const DEFAULT_ADMIN_ACTION_TIMEOUT_MS = 20_000;

const UNAUTHORIZED_MESSAGE = "登录已过期，请先保存本地草稿或在新标签重新登录";
const HTML_LOGIN_MESSAGE = "登录可能已过期或网关返回了网页，未确认保存；请先保留当前输入并在新标签重新登录";
const TRUNCATED_JSON_MESSAGE = "暂未确认保存结果（服务端已响应但返回内容不完整），请先刷新或回读列表核对后再决定是否重试";

/** Stable canonical JSON serialization so logically identical payloads share one submission identity. */
export function stableSerialize(value: unknown, seen = new WeakSet<object>()): string {
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (typeof value === "bigint") return JSON.stringify(value.toString());
  if (typeof value !== "object") return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (seen.has(value)) return '"[Circular]"';
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return `[${value.map((item) => (item === undefined ? "null" : stableSerialize(item, seen))).join(",")}]`;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key], seen)}`).join(",")}}`;
  } finally {
    seen.delete(value);
  }
}

/**
 * Canonical submission identity derived from actual request inputs (method + path + canonical body).
 * Label is for UI pending/display tracking only and never alters payload identity.
 */
export function submissionIdentity(method: AdminActionMethod, path: string, body?: unknown): string {
  return `${method.toUpperCase()} ${path} ${body === undefined ? "<empty>" : stableSerialize(body)}`;
}

/** Generates a URL/header-safe idempotency key strictly matching /^[\w-]{8,80}$/. */
export function newIdempotencyKey(): string {
  const randomPart = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID().replace(/-/g, "").slice(0, 16)
    : `${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`.slice(0, 16);
  return `adm-${Date.now().toString(36)}-${randomPart}`;
}

function extractProblemDetail(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object") return null;
  const record = parsed as Record<string, unknown>;
  for (const field of ["detail", "message", "error", "errorCode"] as const) {
    const value = record[field];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

/** Safe response classification covering JSON/problem+json, 204, HTML 502/503, 200 login HTML, and truncated JSON. */
export function parseAdminResponse(res: ResponseLike, rawText: string): ParsedAdminResponse {
  if (res.status === 401) {
    return {
      outcome: "rejected",
      reason: "unauthorized",
      httpStatus: 401,
      message: UNAUTHORIZED_MESSAGE,
      authExpired: true,
    };
  }

  const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
  const trimmed = rawText.trim();
  const isHtml = contentType.includes("text/html") || /^<(?:!doctype|html)\b/i.test(trimmed);
  const isJsonLike = contentType.includes("application/json") || contentType.includes("+json") || trimmed.startsWith("{") || trimmed.startsWith("[");

  if (res.ok) {
    if (res.status === 204 || res.status === 205) {
      return { outcome: "saved", data: {}, httpStatus: res.status };
    }
    if (trimmed === "") {
      return {
        outcome: "unknown",
        reason: "truncated_json",
        httpStatus: res.status,
        message: TRUNCATED_JSON_MESSAGE,
      };
    }
    if (isHtml) {
      return {
        outcome: "rejected",
        reason: "html_response",
        httpStatus: res.status,
        message: HTML_LOGIN_MESSAGE,
        authExpired: true,
      };
    }
    try {
      const parsed = JSON.parse(trimmed);
      return { outcome: "saved", data: parsed ?? {}, httpStatus: res.status };
    } catch {
      return {
        outcome: "unknown",
        reason: "truncated_json",
        httpStatus: res.status,
        message: TRUNCATED_JSON_MESSAGE,
      };
    }
  }

  if (!isHtml && isJsonLike && trimmed !== "") {
    try {
      const parsed = JSON.parse(trimmed);
      const detail = extractProblemDetail(parsed);
      if (detail) {
        return { outcome: "rejected", reason: "http_error", httpStatus: res.status, message: detail,
          ...(res.status === 422 && { validation: parsed }) };
      }
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
    }
  }

  if (res.status === 502 || res.status === 503 || res.status === 504) {
    return {
      outcome: "unknown",
      reason: "gateway_error",
      httpStatus: res.status,
      message: `暂未确认保存结果（网关返回 ${res.status}），请先刷新或回读列表核对是否已生效，再决定是否重试`,
    };
  }
  if (res.status === 403) {
    return {
      outcome: "rejected",
      reason: "http_error",
      httpStatus: 403,
      message: "权限校验未通过或令牌已失效（403），请先保留输入并刷新页面后再试",
    };
  }
  return {
    outcome: "rejected",
    reason: "http_error",
    httpStatus: res.status,
    message: `请求失败（${res.status}）`,
  };
}

/** Stateful, React-independent runner for admin commands so every concurrency and recovery invariant is standalone-testable. */
export function createAdminActionRunner(deps: AdminActionRunnerDeps): AdminActionRunner {
  const keys = new Map<string, string>();
  const inFlightLabels = new Set<string>();
  const inFlightIdentities = new Set<string>();
  let pendingOrder: string[] = [];
  let lastOutcome: AdminActionOutcome | null = null;
  let csrfOverride: string | null = null;
  let needsSessionRefresh = false;

  const notifyPending = () => {
    deps.onPendingChange?.([...pendingOrder]);
  };
  const setOutcome = (outcome: AdminActionOutcome) => {
    lastOutcome = outcome;
    deps.onOutcomeChange?.(outcome);
  };
  const buildReauthUrl = () => {
    const current = deps.getCurrentPath
      ? deps.getCurrentPath()
      : (typeof window !== "undefined" ? window.location.pathname + window.location.search : "/admin");
    return `/api/auth/login?return=${encodeURIComponent(current)}`;
  };
  const refreshSessionCsrf = async (fetchFn: typeof fetch, signal: AbortSignal): Promise<string | null> => {
    try {
      const res = await fetchFn("/api/admin/me", { method: "GET", credentials: "same-origin", signal });
      if (!res.ok) return null;
      const parsed = JSON.parse(await res.text()) as { csrf?: unknown };
      if (typeof parsed?.csrf === "string" && parsed.csrf.trim()) {
        csrfOverride = parsed.csrf.trim();
        needsSessionRefresh = false;
        return csrfOverride;
      }
    } catch (error) {
      // Network and malformed refresh responses leave the original CSRF rejection available.
      if (signal.aborted || !(error instanceof TypeError || error instanceof SyntaxError)) throw error;
    }
    return null;
  };

  const run = async <T = unknown>(
    method: AdminActionMethod,
    path: string,
    body?: unknown,
    opts: AdminActionOptions = {},
  ): Promise<T | null> => {
    const label = opts.label ?? `${method} ${path}`;
    const identity = submissionIdentity(method, path, body);

    // Synchronous in-flight guard blocks rapid double-clicks before React renders a disabled state.
    if (inFlightLabels.has(label) || inFlightIdentities.has(identity)) {
      return null;
    }

    inFlightLabels.add(label);
    inFlightIdentities.add(identity);

    // Retain pending idempotency keys per canonical submission identity until saved (no arbitrary eviction).
    let key = keys.get(identity);
    if (!key) {
      key = (deps.newKey ?? newIdempotencyKey)();
      keys.set(identity, key);
    }

    pendingOrder = [...pendingOrder, label];
    notifyPending();

    const timeoutMs = typeof opts.timeoutMs === "number" && Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
      ? opts.timeoutMs
      : DEFAULT_ADMIN_ACTION_TIMEOUT_MS;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    const onExternalAbort = () => controller.abort();
    if (opts.signal) {
      if (opts.signal.aborted) controller.abort();
      else opts.signal.addEventListener("abort", onExternalAbort, { once: true });
    }

    try {
      const fetchFn = deps.fetchImpl ?? fetch;
      const sendWithCsrf = async (csrf: string) => {
        const res = await fetchFn(path, {
          method,
          credentials: "same-origin",
          // A JSON content type with no body is refused, so commands without a body send neither.
          headers: {
            ...(body === undefined ? {} : { "content-type": "application/json" }),
            "x-csrf-token": csrf,
            "idempotency-key": key,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const rawText = await res.text();
        return { res, parsed: parseAdminResponse(res, rawText) };
      };

      let csrf = csrfOverride ?? deps.getCsrf();
      if (needsSessionRefresh) {
        const refreshed = await refreshSessionCsrf(fetchFn, controller.signal);
        if (refreshed) csrf = refreshed;
      }

      let { parsed } = await sendWithCsrf(csrf);
      // If a new tab re-authenticated and rotated the CSRF token, refresh /api/admin/me once and retry safely with the same idempotency key.
      if (parsed.outcome === "rejected" && parsed.httpStatus === 403) {
        const refreshed = await refreshSessionCsrf(fetchFn, controller.signal);
        if (refreshed && refreshed !== csrf) {
          ({ parsed } = await sendWithCsrf(refreshed));
        }
      }

      if (parsed.outcome === "saved") {
        keys.delete(identity);
        needsSessionRefresh = false;
        setOutcome({
          status: "saved",
          reason: "ok",
          label,
          method,
          path,
          httpStatus: parsed.httpStatus,
          message: opts.success ?? null,
          idempotencyKey: key,
        });
        if (opts.success) deps.toast(opts.success, "ok");
        if (opts.revalidate !== false) deps.revalidate();
        return parsed.data as T;
      }

      if (parsed.outcome === "unknown") {
        setOutcome({
          status: "unknown",
          reason: parsed.reason,
          label,
          method,
          path,
          httpStatus: parsed.httpStatus,
          message: parsed.message,
          idempotencyKey: key,
        });
        deps.toast(parsed.message, "error");
        return null;
      }

      if (parsed.validation !== undefined) opts.onUnprocessable?.(parsed.validation);
      if (parsed.authExpired) {
        needsSessionRefresh = true;
        csrfOverride = null;
      }
      const reauthUrl = parsed.authExpired ? buildReauthUrl() : undefined;
      setOutcome({
        status: "rejected",
        reason: parsed.reason,
        label,
        method,
        path,
        httpStatus: parsed.httpStatus,
        message: parsed.message,
        idempotencyKey: key,
        ...(parsed.authExpired ? { authExpired: true, reauthUrl } : {}),
      });
      deps.toast(parsed.message, "error");
      if (parsed.reason === "unauthorized" && opts.redirectOn401 && reauthUrl) {
        if (deps.redirect) deps.redirect(reauthUrl);
        else if (typeof window !== "undefined") window.location.href = reauthUrl;
      }
      return null;
    } catch (error) {
      const aborted = timedOut || (error instanceof Error && error.name === "AbortError");
      const reason: AdminActionReason = timedOut ? "timeout" : "network";
      const message = timedOut
        ? "暂未确认保存结果（请求超时），请先刷新或回读列表核对是否已生效，再决定是否重试"
        : aborted
          ? "暂未确认保存结果（请求已中止），请先刷新或回读列表核对是否已生效，再决定是否重试"
          : "暂未确认保存结果（网络连接中断），请先刷新或回读列表核对是否已生效，再决定是否重试";
      setOutcome({
        status: "unknown",
        reason,
        label,
        method,
        path,
        httpStatus: null,
        message,
        idempotencyKey: key,
      });
      deps.toast(message, "error");
      return null;
    } finally {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener("abort", onExternalAbort);
      inFlightLabels.delete(label);
      inFlightIdentities.delete(identity);
      const index = pendingOrder.indexOf(label);
      if (index >= 0) {
        pendingOrder = [...pendingOrder.slice(0, index), ...pendingOrder.slice(index + 1)];
        notifyPending();
      }
    }
  };

  return {
    run,
    isPending: (label: string) => inFlightLabels.has(label),
    getPendingLabels: () => [...pendingOrder],
    getLastOutcome: () => lastOutcome,
  };
}

function useAdminMe(): AdminMe {
  return (useRouteLoaderData("admin-layout") as { me: AdminMe } | undefined)?.me ?? { name: "", csrf: "", dev: false };
}

export function useAdminAction() {
  const me = useAdminMe();
  const revalidator = useRevalidator();
  const [pendingLabels, setPendingLabels] = useState<readonly string[]>([]);
  const [lastOutcome, setLastOutcome] = useState<AdminActionOutcome | null>(null);

  const liveDeps = useRef({ csrf: me.csrf, revalidate: () => revalidator.revalidate() });
  liveDeps.current.csrf = me.csrf;
  liveDeps.current.revalidate = () => revalidator.revalidate();

  const runnerRef = useRef<AdminActionRunner | null>(null);
  if (!runnerRef.current) {
    runnerRef.current = createAdminActionRunner({
      getCsrf: () => liveDeps.current.csrf,
      revalidate: () => liveDeps.current.revalidate(),
      toast,
      onPendingChange: setPendingLabels,
      onOutcomeChange: setLastOutcome,
    });
  }

  const run = useCallback(
    <T = unknown>(
      method: AdminActionMethod,
      path: string,
      body?: unknown,
      opts: AdminActionOptions = {},
    ): Promise<T | null> => runnerRef.current!.run<T>(method, path, body, opts),
    [],
  );

  const pendingSet = useMemo(() => new Set(pendingLabels), [pendingLabels]);
  const isPending = useCallback((label: string) => pendingSet.has(label), [pendingSet]);
  const pending = pendingLabels.length > 0 ? pendingLabels[pendingLabels.length - 1]! : null;

  const getLastOutcome = useCallback(() => runnerRef.current!.getLastOutcome(), []);

  return {
    run,
    pending,
    pendingSet,
    isPending,
    busy: pendingLabels.length > 0 || revalidator.state === "loading",
    lastOutcome,
    getLastOutcome,
  };
}
