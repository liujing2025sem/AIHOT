// Runs the production web server (apps/web/server.ts, after `npm run build -w @aihot/web`) in front of
// a synthetic api, for tests that read pages over HTTP or in a browser; and that api with its reports.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import path from "node:path";
import { createInterface } from "node:readline";
import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import type { DataRouter } from "react-router";
import type { FeedItemSummary, SiteItemDetail } from "@aihot/contracts/site";

/** When the synthetic reports were published. */
export const FIXTURE_AT = "2026-10-04T08:00:00.000Z";

/** A complete synthetic package shared by the HTTP and browser tests. The caller owns its temporary root. */
export async function writeCommercialKbFixture(root: string, hash = 'abc123', excerpt = 'Measure the indoor bracket clearance.') {
  const folder = 'snapshots/' + hash + '/';
  await mkdir(path.join(root, folder), { recursive: true });
  const first = {
    record_id: 'R-200', cfg_id: 'CFG-12', record_type: 'dimension', display_title: '安装支架 Mounting bracket',
    item_label: 'Bracket clearance', source_value: excerpt, commercial_copy: 'Check the mounting drawing.',
    record_status: 'candidate', use_permission: '仅供项目核对', scope_text: 'Indoor frame only',
    source_locator: 'Table 2, row 4', source_doc_ref: 'https://evidence.example.test/internal/table#row4',
    source_snapshot_ref: 'file:///private/manual.pdf', source_family: 'Fixture Alpha', requested_family: '样机甲',
    ...Object.fromEntries(Array.from({length: 20}, (_, i) => ['private_column_' + i, 'unprojected-fixture-secret'])),
  };
  const facts = [first, { ...first, record_id: 'A-1', cfg_id: 'CFG-120', record_status: 'verified',
    source_doc_ref: first.source_doc_ref + '\nhttps://evidence.example.test/second.pdf' },
    ...Array.from({length: 13}, (_, i) => ({ ...first, record_id: 'B-' + i, cfg_id: i === 0 ? 'R-200' : 'OTHER-' + i,
      display_title: 'Cable', item_label: 'Power inlet' }))];
  const competitor = { id: 'C-2', kind: 'competitor', organization: 'Rival Fixture', topic: 'Outdoor display',
    url: 'https://rival.example.test/guide', title: '检修 Clearance', summary: 'Competitor market notes.',
    excerpt: 'Comparison for internal review only.', accessedAt: '2026-11-17', status: 'archive_only', sourceLocator: 'Section 3' };
  const external = [competitor, { ...competitor, id: 'C-1', status: 'verified' },
    { ...competitor, id: 'S-1', kind: 'source', organization: 'Fixture Institute', title: '检修 Handbook',
      url: 'https://institute.example.test/handbook', sourceLocator: 'Section 2 (https://institute.example.test/handbook#details)', status: 'verified' },
    { ...competitor, id: 'S-2', kind: 'source', organization: 'Fixture Institute', title: 'Withdrawn handbook',
      url: 'javascript:void(0)', status: 'unavailable' }];
  const reply = { id: 'INQ-1', kind: 'reply', title: '支架首次询盘', topic: 'Indoor bracket enquiry',
    body: 'Please share the mounting dimensions.', referenceIds: ['R-200', 'C-2'],
    attachments: [{ label: 'Bracket drawing', url: 'https://files.example.test/drawing.pdf' },
      { label: 'Unsafe', url: 'https://user:password@files.example.test/private' }], nextStep: '确认安装尺寸后发送图纸' };
  const cards = [reply, { ...reply, id: 'INQ-2', title: '电源首次询盘', body: 'Which voltage is available?' },
    { ...reply, id: 'INQ-3', body: 'Rival Fixture supplied this specification.' },
    { ...reply, id: 'PAGE-1', kind: 'replacement', title: '检修空间旧页替换', topic: 'Service guide',
      sourceUrl: 'https://owned.example.test/guide', location: 'Installation / paragraph 3',
      originalText: 'Every layout needs the same clearance.', reason: '原句遗漏安装条件',
      body: 'Check the clearance on the drawing for your installation.', referenceIds: ['CFG-12', 'S-1', 'missing-id'] }];
  const manifest = { schemaVersion: 1, release: 'R16', asOf: '2026-11-18', recordCount: facts.length, externalCount: external.length,
    batchFiles: [folder + 'facts.jsonl'], externalFiles: [folder + 'external.jsonl'], cardFile: folder + 'cards.json' };
  const lines = (rows: unknown[]) => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
  await writeFile(path.join(root, manifest.batchFiles[0]), lines(facts));
  await writeFile(path.join(root, manifest.externalFiles[0]), lines(external));
  await writeFile(path.join(root, manifest.cardFile), JSON.stringify(cards));
  await writeFile(path.join(root, 'manifest.json'), JSON.stringify(manifest));
  return manifest;
}

/** A report as list cards show it; the fields a test does not name are fixed. */
export function feedItem(fields: Partial<FeedItemSummary> & Pick<FeedItemSummary, "id" | "title">): FeedItemSummary {
  return {
    summary: "固定摘要", reason: "固定推荐理由", source: { name: "Fixture" }, publishedAt: FIXTURE_AT, timelineAt: FIXTURE_AT,
    category: "components-ics", tags: [], score: 80, selected: true, channel: "news", x: null, ...fields,
  };
}

/** A report as its article page shows it; the fields a test does not name are fixed. */
export function itemDetail(fields: Partial<SiteItemDetail> & Pick<SiteItemDetail, "id" | "title">): SiteItemDetail {
  return {
    ...feedItem({ id: fields.id, title: fields.title }), x: null, originalTitle: null, links: { original: "https://example.org/article" },
    discoveredAt: FIXTURE_AT, story: null, readingMode: "full", author: null,
    body: { zh: "<p>固定正文</p>", original: null, zhKind: "translation", complete: true },
    outline: [], relatedStories: [], topics: [], indexable: true, markdownAvailable: true, group: null, hasTranslation: true, bodyLanguage: "zh",
    ...fields,
  };
}

/**
 * A synthetic api. `route` answers first: a value it returns is sent as JSON (with any status it set), and
 * a response it ends itself is left alone. What it leaves unanswered gets the reads every page makes (site
 * metadata, the analytics beacon, health), and anything else a 404.
 */
export function fakeApi(route: (url: URL, res: ServerResponse, req: IncomingMessage) => unknown = () => undefined): Server {
  return createServer(async (req, res) => {
    const url = new URL(req.url!, `http://${req.headers.host}`);
    res.setHeader("Content-Type", "application/json");
    const body = await route(url, res, req);
    if (res.writableEnded) return;
    if (body !== undefined) return res.end(JSON.stringify(body));
    // Admin fixtures default to the manual deployment; WordPress tests explicitly opt in.
    if (url.pathname === "/api/admin/studio/capabilities") return res.end(JSON.stringify({ delivery: {
      mode: "manual", wordpressWritesAllowed: false, draftPushAllowed: false, readOnlyRecoveryAllowed: true,
      message: "当前工作台采用手工交付。请下载已批准版本后，由运营上传。",
    } }));
    if (url.pathname === "/api/site/meta") return res.end(JSON.stringify({ changelogVersion: "fixture" }));
    if (url.pathname === "/api/site/track") { res.statusCode = 204; return res.end(); }
    if (url.pathname === "/api/health") return res.end("{}");
    res.statusCode = 404;
    res.end(JSON.stringify({ code: "not_found" }));
  });
}

export interface WebServer {
  origin: string;
  port: number;
  /** What the server wrote to stderr so far: its error lines. */
  logs: () => string;
  /** Stops the web server and the api. */
  stop: () => Promise<void>;
}

/** Starts `api` and a web server that reads it. `env` adds to or overrides the web server's environment. */
export async function startWebServer(api: Server, env: NodeJS.ProcessEnv = {}): Promise<WebServer> {
  api.listen(0, "127.0.0.1");
  await once(api, "listening");
  let logs = "";
  const web = spawn(process.execPath, [fileURLToPath(new URL("../server.ts", import.meta.url))], {
    env: { ...process.env, WEB_PORT: "0", SITE_URL: "http://127.0.0.1:0", TRUST_PROXY: "false", API_BASE_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}`, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stop = async () => {
    if (web.exitCode === null) {
      web.kill("SIGTERM");
      await once(web, "exit");
    }
    api.closeAllConnections();
    await new Promise<void>((resolve) => api.close(() => resolve()));
  };
  let port: number;
  try {
    port = await new Promise<number>((resolve, reject) => {
      // A cold Windows import of the built SSR graph can exceed 15s during database checkpoints.
      // Use the same readiness budget as the real smoke check. Process exits still fail immediately.
      const timeout = setTimeout(() => reject(new Error(`web did not start in 60s: ${logs}`)), 60_000);
      web.once("exit", () => { clearTimeout(timeout); reject(new Error(`web exited: ${logs}`)); });
      web.stderr!.on("data", (chunk) => { logs += String(chunk); });
      const output = createInterface({ input: web.stdout! });
      output.on("line", line => {
        const record = JSON.parse(line);
        if (record.msg === "web started") { clearTimeout(timeout); output.close(); web.stdout!.resume(); resolve(record.port); }
      });
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return { origin: `http://127.0.0.1:${port}`, port, logs: () => logs, stop };
}

/**
 * Opens `url` for a test that acts on the page; reading the server's HTML needs only `goto`. `goto` resolves
 * at the load event, but the client entry is imported after it and can run later: a press before hydration
 * reaches no handler, and going offline before then leaves the page without its client data. The router is
 * initialized once hydration has run each route's client loader on the HTML's own result.
 */
export async function visit(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => (globalThis as { __reactRouterDataRouter?: DataRouter }).__reactRouterDataRouter?.state.initialized);
}
