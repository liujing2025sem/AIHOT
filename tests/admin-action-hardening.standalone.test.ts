// Standalone verification for P0-4 admin action hardening: canonical payload identity,
// synchronous in-flight double-click guard, per-command concurrent pending tracking,
// bounded timeout + 3-state outcome recovery (saved / rejected / unknown), safe non-JSON
// response parsing, and non-destructive 401 handling.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

type ToastCall = { text: string; tone?: string };

// Stub only the React JSX toast module so Node 24 can execute the real action.ts module directly.
const toastCalls: ToastCall[] = [];
(globalThis as Record<string, unknown>).__adminActionTestToast = (text: string, tone?: string) => {
  toastCalls.push({ text, tone });
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "./toast" && context.parentURL?.endsWith("/features/admin/action.ts")) {
      return {
        shortCircuit: true,
        url: "data:text/javascript,export const toast = (text, tone) => globalThis.__adminActionTestToast?.(text, tone);",
      };
    }
    return nextResolve(specifier, context);
  },
});

const actionUrl = new URL("../apps/web/app/features/admin/action.ts", import.meta.url).href;
const actionMod = (await import(actionUrl)) as {
  DEFAULT_ADMIN_ACTION_TIMEOUT_MS: number;
  stableSerialize: (value: unknown) => string;
  submissionIdentity: (method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown) => string;
  newIdempotencyKey: () => string;
  parseAdminResponse: (
    res: { ok: boolean; status: number; redirected?: boolean; url?: string; headers: { get(name: string): string | null } },
    rawText: string,
  ) =>
    | { outcome: "saved"; data: unknown; httpStatus: number }
    | { outcome: "rejected"; reason: string; httpStatus: number; message: string; authExpired?: boolean }
    | { outcome: "unknown"; reason: string; httpStatus: number; message: string };
  createAdminActionRunner: (deps: {
    getCsrf: () => string;
    revalidate: () => void;
    toast: (text: string, tone?: "ok" | "error" | "info") => void;
    fetchImpl?: typeof fetch;
    getCurrentPath?: () => string;
    redirect?: (url: string) => void;
    newKey?: () => string;
    onPendingChange?: (pendingLabels: readonly string[]) => void;
    onOutcomeChange?: (outcome: {
      status: "saved" | "rejected" | "unknown";
      reason: string;
      label: string;
      method: string;
      path: string;
      httpStatus: number | null;
      message: string | null;
      idempotencyKey: string | null;
      authExpired?: boolean;
      reauthUrl?: string;
    }) => void;
  }) => {
    run: <T = unknown>(
      method: "POST" | "PATCH" | "PUT" | "DELETE",
      path: string,
      body?: unknown,
      opts?: {
        success?: string;
        label?: string;
        revalidate?: boolean;
        timeoutMs?: number;
        redirectOn401?: boolean;
        signal?: AbortSignal;
      },
    ) => Promise<T | null>;
    isPending: (label: string) => boolean;
    getPendingLabels: () => readonly string[];
    getLastOutcome: () => {
      status: "saved" | "rejected" | "unknown";
      reason: string;
      label: string;
      method: string;
      path: string;
      httpStatus: number | null;
      message: string | null;
      idempotencyKey: string | null;
      authExpired?: boolean;
      reauthUrl?: string;
    } | null;
  };
};

function mockResponse(opts: {
  status: number;
  body?: string;
  contentType?: string;
  redirected?: boolean;
  url?: string;
}): Response {
  const headers = new Headers();
  if (opts.contentType) headers.set("content-type", opts.contentType);
  const ok = opts.status >= 200 && opts.status < 300;
  return {
    ok,
    status: opts.status,
    redirected: opts.redirected ?? false,
    url: opts.url ?? "",
    headers,
    text: async () => opts.body ?? "",
  } as unknown as Response;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test("canonical submission identity is stable across key order, ignores undefined fields, and separates changed payloads", () => {
  const a = actionMod.submissionIdentity("POST", "/api/admin/items", {
    b: 2,
    a: 1,
    nested: { z: true, y: [1, undefined, { d: 4, c: 3 }] },
    omitted: undefined,
  });
  const b = actionMod.submissionIdentity("POST", "/api/admin/items", {
    a: 1,
    b: 2,
    nested: { y: [1, null, { c: 3, d: 4 }], z: true },
  });
  const changed = actionMod.submissionIdentity("POST", "/api/admin/items", {
    a: 1,
    b: 3,
    nested: { y: [1, null, { c: 3, d: 4 }], z: true },
  });
  const differentMethod = actionMod.submissionIdentity("PATCH", "/api/admin/items", { a: 1, b: 2 });
  const emptyBody = actionMod.submissionIdentity("POST", "/api/admin/sources/s1/fetch");

  assert.equal(a, b);
  assert.notEqual(a, changed);
  assert.notEqual(a, differentMethod);
  assert.ok(emptyBody.includes("POST /api/admin/sources/s1/fetch"));
  assert.match(actionMod.newIdempotencyKey(), /^[\w-]{8,80}$/, "generated idempotency keys must satisfy rerun regex");
  assert.equal(actionMod.DEFAULT_ADMIN_ACTION_TIMEOUT_MS, 20_000);
});

test("retrying the exact same failed payload reuses idempotency-key; changing payload generates a fresh key", async () => {
  const sentKeys: string[] = [];
  let seq = 0;
  let shouldFail = true;
  const toasts: ToastCall[] = [];
  let revalidations = 0;

  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-1",
    revalidate: () => { revalidations += 1; },
    toast: (text, tone) => { toasts.push({ text, tone }); },
    newKey: () => `test-key-000${++seq}`,
    fetchImpl: (async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      sentKeys.push(headers["idempotency-key"]!);
      if (shouldFail) {
        return mockResponse({
          status: 500,
          contentType: "application/problem+json",
          body: JSON.stringify({ detail: "后端暂时异常" }),
        });
      }
      return mockResponse({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true }),
      });
    }) as typeof fetch,
  });

  // Attempt 1 with payload V1 fails.
  const first = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes", { url: "https://chipshow.com/a", version: 1 }, { label: "save-outcome" });
  assert.equal(first, null);
  assert.equal(runner.getLastOutcome()?.status, "rejected");
  assert.equal(sentKeys.length, 1);

  // Attempt 2 retries exact same payload (even with different object key order) -> reuses key.
  const retrySame = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes", { version: 1, url: "https://chipshow.com/a" }, { label: "save-outcome" });
  assert.equal(retrySame, null);
  assert.equal(sentKeys[1], sentKeys[0], "retrying identical payload must reuse idempotency-key");

  // Attempt 3 modifies payload -> MUST generate a brand-new idempotency-key.
  shouldFail = false;
  const changed = await runner.run<{ ok: boolean }>("POST", "/api/admin/studio/seo-geo/outcomes", { url: "https://chipshow.com/b", version: 1 }, { label: "save-outcome", success: "已保存" });
  assert.deepEqual(changed, { ok: true });
  assert.notEqual(sentKeys[2], sentKeys[0], "changed payload must generate a fresh idempotency-key");
  assert.equal(runner.getLastOutcome()?.status, "saved");
  assert.equal(revalidations, 1);

  // Attempt 4 after success with same payload -> fresh key because previous key was consumed on success.
  await runner.run("POST", "/api/admin/studio/seo-geo/outcomes", { url: "https://chipshow.com/b", version: 1 }, { label: "save-outcome" });
  assert.notEqual(sentKeys[3], sentKeys[2], "new submission after success must get a fresh key");
  assert.equal(toasts.at(-1)?.tone, "ok");
});

test("synchronous in-flight guard blocks rapid double-click before React re-renders", async () => {
  const gate = deferred<Response>();
  let fetchCount = 0;
  const toasts: ToastCall[] = [];

  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-1",
    revalidate: () => {},
    toast: (text, tone) => { toasts.push({ text, tone }); },
    fetchImpl: (async () => {
      fetchCount += 1;
      return gate.promise;
    }) as typeof fetch,
  });

  const p1 = runner.run<{ id: string }>("POST", "/api/admin/items", { name: "x" }, { label: "create-item", success: "创建成功" });
  const p2 = runner.run<{ id: string }>("POST", "/api/admin/items", { name: "x" }, { label: "create-item", success: "创建成功" });

  assert.equal(fetchCount, 1, "rapid double-click must not fire a second fetch");
  assert.equal(await p2, null, "duplicate in-flight click returns null immediately");
  assert.equal(runner.isPending("create-item"), true, "duplicate click must not clear active pending state");
  assert.equal(toasts.length, 0, "duplicate click must not flash an error toast");

  gate.resolve(mockResponse({ status: 200, contentType: "application/json", body: JSON.stringify({ id: "i1" }) }));
  assert.deepEqual(await p1, { id: "i1" });
  assert.equal(runner.isPending("create-item"), false);
  assert.equal(fetchCount, 1);
});

test("concurrent independent commands track pending state per command without clearing each other", async () => {
  const gateA = deferred<Response>();
  const gateB = deferred<Response>();
  const snapshots: string[][] = [];

  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-1",
    revalidate: () => {},
    toast: () => {},
    onPendingChange: (labels) => snapshots.push([...labels]),
    fetchImpl: (async (input) => {
      if (String(input).endsWith("/a")) return gateA.promise;
      return gateB.promise;
    }) as typeof fetch,
  });

  const pA = runner.run("POST", "/api/admin/items/a", { a: 1 }, { label: "cmd-a" });
  const pB = runner.run("POST", "/api/admin/items/b", { b: 2 }, { label: "cmd-b" });

  assert.equal(runner.isPending("cmd-a"), true);
  assert.equal(runner.isPending("cmd-b"), true);
  assert.deepEqual(runner.getPendingLabels(), ["cmd-a", "cmd-b"]);

  // B finishes first: A MUST stay pending!
  gateB.resolve(mockResponse({ status: 204 }));
  assert.deepEqual(await pB, {});
  assert.equal(runner.isPending("cmd-b"), false);
  assert.equal(runner.isPending("cmd-a"), true, "completing cmd-b must not clear cmd-a pending");
  assert.deepEqual(runner.getPendingLabels(), ["cmd-a"]);

  gateA.resolve(mockResponse({ status: 200, contentType: "application/json", body: '{"done":true}' }));
  assert.deepEqual(await pA, { done: true });
  assert.equal(runner.isPending("cmd-a"), false);
  assert.deepEqual(runner.getPendingLabels(), []);
  assert.ok(snapshots.length >= 4);
});

test("timeout and network drop produce explicit unknown outcome, read-back guidance toast, and preserve idempotency key", async () => {
  const sentKeys: string[] = [];
  const toasts: ToastCall[] = [];
  let seq = 0;
  let mode: "hang" | "drop" | "ok" = "hang";

  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-1",
    revalidate: () => {},
    toast: (text, tone) => { toasts.push({ text, tone }); },
    newKey: () => `timeout-key-00${++seq}`,
    fetchImpl: (async (_input, init) => {
      const headers = init?.headers as Record<string, string>;
      sentKeys.push(headers["idempotency-key"]!);
      if (mode === "drop") throw new TypeError("Failed to fetch");
      if (mode === "ok") return mockResponse({ status: 200, contentType: "application/json", body: '{"saved":true}' });
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          reject(err);
        });
      });
    }) as typeof fetch,
  });

  const timedOut = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes/o1/citation", { query: "led weight" }, { label: "cite", timeoutMs: 35 });
  assert.equal(timedOut, null);
  assert.equal(runner.getLastOutcome()?.status, "unknown");
  assert.equal(runner.getLastOutcome()?.reason, "timeout");
  assert.equal(runner.getLastOutcome()?.idempotencyKey, "timeout-key-001");
  assert.match(toasts.at(-1)!.text, /暂未确认保存结果.*超时.*回读|核对/);
  assert.equal(runner.isPending("cite"), false);

  // Network drop also produces unknown and reuses same key for identical retry.
  mode = "drop";
  const dropped = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes/o1/citation", { query: "led weight" }, { label: "cite" });
  assert.equal(dropped, null);
  assert.equal(runner.getLastOutcome()?.status, "unknown");
  assert.equal(runner.getLastOutcome()?.reason, "network");
  assert.equal(sentKeys[1], sentKeys[0], "retry after unknown timeout must preserve idempotency key");
  assert.match(toasts.at(-1)!.text, /暂未确认保存结果.*网络|中断.*回读|核对/);

  // Eventual retry succeeds with the preserved key.
  mode = "ok";
  const ok = await runner.run<{ saved: boolean }>("POST", "/api/admin/studio/seo-geo/outcomes/o1/citation", { query: "led weight" }, { label: "cite" });
  assert.deepEqual(ok, { saved: true });
  assert.equal(sentKeys[2], sentKeys[0]);
  assert.equal(runner.getLastOutcome()?.status, "saved");
});

test("response parser safely handles HTML 502/503, login 200 HTML, truncated 200 JSON, problem+json, and 204 without raw SyntaxError", () => {
  const html502 = actionMod.parseAdminResponse(
    mockResponse({ status: 502, contentType: "text/html; charset=utf-8" }),
    "<html><body><h1>502 Bad Gateway</h1></body></html>",
  );
  assert.equal(html502.outcome, "unknown");
  assert.equal(html502.reason, "gateway_error");
  assert.equal(html502.httpStatus, 502);
  assert.match(html502.message, /502/);

  const html503 = actionMod.parseAdminResponse(
    mockResponse({ status: 503, contentType: "text/html" }),
    "<!doctype html><html><body>Service Unavailable</body></html>",
  );
  assert.equal(html503.outcome, "unknown");
  assert.equal(html503.reason, "gateway_error");
  assert.match(html503.message, /503/);

  const empty200Json = actionMod.parseAdminResponse(
    mockResponse({ status: 200, contentType: "application/json" }),
    "",
  );
  assert.equal(empty200Json.outcome, "unknown");
  assert.equal(empty200Json.reason, "truncated_json");

  const empty200Html = actionMod.parseAdminResponse(
    mockResponse({ status: 200, contentType: "text/html" }),
    "",
  );
  assert.equal(empty200Html.outcome, "unknown");
  assert.equal(empty200Html.reason, "truncated_json");

  const login200Html = actionMod.parseAdminResponse(
    mockResponse({ status: 200, contentType: "text/html; charset=utf-8", redirected: true, url: "http://localhost:3000/admin/login" }),
    "<!doctype html><html><title>登录</title></html>",
  );
  assert.equal(login200Html.outcome, "rejected");
  if (login200Html.outcome === "rejected") {
    assert.equal(login200Html.reason, "html_response");
    assert.equal(login200Html.authExpired, true);
  }

  const truncated200 = actionMod.parseAdminResponse(
    mockResponse({ status: 200, contentType: "application/json" }),
    '{"id":"geo-1","status":',
  );
  assert.equal(truncated200.outcome, "unknown");
  assert.equal(truncated200.reason, "truncated_json");
  assert.match(truncated200.message, /暂未确认保存结果/);

  const problem409 = actionMod.parseAdminResponse(
    mockResponse({ status: 409, contentType: "application/problem+json" }),
    JSON.stringify({ status: 409, code: "conflict", detail: "采集安全阀已关闭（COLLECT_ENABLED=false）" }),
  );
  assert.equal(problem409.outcome, "rejected");
  assert.equal(problem409.message, "采集安全阀已关闭（COLLECT_ENABLED=false）");

  const empty204 = actionMod.parseAdminResponse(mockResponse({ status: 204 }), "");
  assert.equal(empty204.outcome, "saved");
  if (empty204.outcome === "saved") assert.deepEqual(empty204.data, {});
});

test("runner preserves idempotency key on truncated 200 JSON and omits content-type on empty-body commands", async () => {
  const sentHeaders: Record<string, string>[] = [];
  const toasts: ToastCall[] = [];
  let seq = 0;
  let revalidations = 0;
  let attempt = 0;

  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-token",
    revalidate: () => { revalidations += 1; },
    toast: (text, tone) => { toasts.push({ text, tone }); },
    newKey: () => `trunc-key-000${++seq}`,
    fetchImpl: (async (_input, init) => {
      attempt += 1;
      sentHeaders.push({ ...(init?.headers as Record<string, string>) });
      if (attempt === 1) {
        return mockResponse({ status: 200, contentType: "application/json", body: '{"partial":' });
      }
      return mockResponse({ status: 502, contentType: "text/html", body: "<html>502 Bad Gateway</html>" });
    }) as typeof fetch,
  });

  const first = await runner.run("POST", "/api/admin/sources/s1/fetch", undefined, { label: "fetch-s1" });
  assert.equal(first, null);
  assert.equal(sentHeaders[0]!["content-type"], undefined, "empty body must omit content-type");
  assert.equal(runner.getLastOutcome()?.status, "unknown");
  assert.equal(runner.getLastOutcome()?.reason, "truncated_json");
  assert.equal(revalidations, 0, "unknown truncated response must not pretend save succeeded");

  const second = await runner.run("POST", "/api/admin/sources/s1/fetch", undefined, { label: "fetch-s1" });
  assert.equal(second, null);
  assert.equal(sentHeaders[1]!["idempotency-key"], sentHeaders[0]!["idempotency-key"], "truncated 200 JSON must preserve key on retry");
  assert.equal(runner.getLastOutcome()?.status, "unknown");
  assert.equal(runner.getLastOutcome()?.reason, "gateway_error");
  assert.equal(runner.getLastOutcome()?.httpStatus, 502);
  assert.match(toasts.at(-1)!.text, /502/);
});

test("A -> B -> A unknown sequence retains A's original idempotency key and 401/re-login refreshes CSRF without reload", async () => {
  const sent: Array<{ path: string; method: string; key?: string; csrf?: string }> = [];
  let seq = 0;
  let step = 0;
  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "stale-csrf-1",
    revalidate: () => {},
    toast: () => {},
    newKey: () => `k-${++seq}`,
    fetchImpl: (async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      sent.push({ path: url, method: init?.method ?? "GET", key: headers["idempotency-key"], csrf: headers["x-csrf-token"] });
      if (url === "/api/admin/me") {
        return mockResponse({ status: 200, contentType: "application/json", body: JSON.stringify({ name: "Op", csrf: "fresh-csrf-2", dev: false }) });
      }
      step += 1;
      if (step <= 2) return mockResponse({ status: 502, contentType: "text/html", body: "<html>502</html>" });
      if (step === 3) return mockResponse({ status: 401, contentType: "application/problem+json", body: JSON.stringify({ detail: "expired" }) });
      return mockResponse({ status: 200, contentType: "application/json", body: JSON.stringify({ ok: true }) });
    }) as typeof fetch,
  });

  await runner.run("POST", "/api/admin/items", { title: "A" }, { label: "save" });
  await runner.run("POST", "/api/admin/items", { title: "B" }, { label: "save" });
  await runner.run("POST", "/api/admin/items", { title: "A" }, { label: "save" });
  const saved = await runner.run<{ ok: boolean }>("POST", "/api/admin/items", { title: "A" }, { label: "save" });

  assert.deepEqual(saved, { ok: true });
  const posts = sent.filter((r) => r.method === "POST");
  assert.equal(posts[0]!.key, "k-1");
  assert.equal(posts[1]!.key, "k-2");
  assert.equal(posts[2]!.key, "k-1", "retrying A after B must keep A's original idempotency key");
  assert.equal(posts[3]!.key, "k-1");
  assert.equal(posts[3]!.csrf, "fresh-csrf-2", "retry after 401 must refresh CSRF from /api/admin/me");
});

test("HTTP 401 preserves unsaved form state by default with clear re-auth toast and only redirects when redirectOn401 is true", async () => {
  const redirects: string[] = [];
  const toasts: ToastCall[] = [];
  const runner = actionMod.createAdminActionRunner({
    getCsrf: () => "csrf-1",
    revalidate: () => {},
    toast: (text, tone) => { toasts.push({ text, tone }); },
    getCurrentPath: () => "/admin/studio/seo-geo?tab=outcomes",
    redirect: (url) => { redirects.push(url); },
    fetchImpl: (async () => mockResponse({
      status: 401,
      contentType: "application/problem+json",
      body: JSON.stringify({ status: 401, code: "unauthorized", detail: "Sign in to the admin first." }),
    })) as typeof fetch,
  });

  // Default: no destructive redirect, clear plain-Chinese warning toast, exposes reauthUrl.
  const res1 = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes", { draftId: "d1" }, { label: "save-draft" });
  assert.equal(res1, null);
  assert.equal(redirects.length, 0, "401 must not discard unsaved form state by redirecting automatically");
  assert.equal(runner.getLastOutcome()?.status, "rejected");
  assert.equal(runner.getLastOutcome()?.reason, "unauthorized");
  assert.equal(runner.getLastOutcome()?.authExpired, true);
  assert.equal(runner.getLastOutcome()?.reauthUrl, "/api/auth/login?return=%2Fadmin%2Fstudio%2Fseo-geo%3Ftab%3Doutcomes");
  assert.match(toasts.at(-1)!.text, /登录已过期.*保存本地草稿|新标签重新登录/);

  // Explicit opt-in redirectOn401: true redirects cleanly.
  const res2 = await runner.run("POST", "/api/admin/studio/seo-geo/outcomes", { draftId: "d1" }, { label: "save-draft", redirectOn401: true });
  assert.equal(res2, null);
  assert.deepEqual(redirects, ["/api/auth/login?return=%2Fadmin%2Fstudio%2Fseo-geo%3Ftab%3Doutcomes"]);
});
