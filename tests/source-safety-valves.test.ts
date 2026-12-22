import {readFile} from 'node:fs/promises';
// P0-3 safety-valve verification: when COLLECT_ENABLED is false (or unset), every manual source
// preview, fetch, icon probe, studio source collect, material extract, content presentation/extract
// rerun, forced collectSource, and scheduler entry point refuses/skips with 0 outbound HTTP requests
// and 0 queued crawl jobs.
import { tag } from "./setup.ts";
import assert from "node:assert/strict";
import http from "node:http";
import { after, test } from "node:test";
import Fastify from "fastify";
import { config } from "@aihot/backend/config";
import { closeDb, sql } from "@aihot/backend/db";
import { stopBoss } from "@aihot/backend/jobs/queue";
import { collectSource, scheduleDueSources } from "@aihot/backend/sources/collect";
import { refreshSourceIcons } from "@aihot/backend/sources/icons";
import { COLLECT_DISABLED_MESSAGE, CollectDisabledError } from "@aihot/backend/sources/valve";
import { identityKeyForUrl } from "@aihot/backend/lib/url";
import { upsertMaterial } from "@aihot/backend/content/materials";
import { extractArticleBody } from "@aihot/backend/content/extract";
import { queueProcessing } from "@aihot/backend/jobs/content";
import { importLink } from "@aihot/backend/studio/studio-pitch-research";
import { registerAdmin } from "../apps/api/src/routes/admin.ts";
import { registerAdminStudioSeoGeo } from '../apps/api/src/routes/admin-studio-seo-geo.ts';
import { registerAdminStudio } from "../apps/api/src/routes/admin-studio.ts";

const T = tag();
const probeHits: Array<{ method: string; url: string }> = [];

const probeServer = http.createServer((req, res) => {
  const url = req.url ?? "/";
  probeHits.push({ method: req.method ?? "GET", url });
  if (url === "/feed.xml") {
    res.writeHead(200, { "content-type": "application/rss+xml; charset=utf-8" });
    res.end(
      `<rss version="2.0"><channel><title>Valve Probe</title>`
      + `<item><title>Outdoor LED Probe ${T}</title><link>${base}/post/1</link>`
      + `<pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`,
    );
    return;
  }
  if (url === "/favicon.ico") {
    res.writeHead(404);
    res.end();
    return;
  }
  res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
  res.end(
    `<!doctype html><html><head><title>Probe Page</title><link rel="icon" href="/favicon.ico"></head>`
    + `<body><article><h1>Outdoor LED Probe ${T}</h1><p>${"Measured commercial LED cabinet engineering specification. ".repeat(12)}</p></article></body></html>`,
  );
});

await new Promise<void>((resolve) => probeServer.listen(0, "127.0.0.1", () => resolve()));
const base = `http://127.0.0.1:${(probeServer.address() as { port: number }).port}`;
const prevPrivateFetch = config.allowPrivateNetworkFetch;
config.allowPrivateNetworkFetch = true;

after(async () => {
  config.allowPrivateNetworkFetch = prevPrivateFetch;
  await new Promise<void>((resolve) => probeServer.close(() => resolve()));
  await stopBoss();
  await closeDb();
});

async function countQueuedJobs(): Promise<number> {
  const [{ exists }] = await sql<{ exists: string | null }[]>`SELECT to_regclass('pgboss.job')::text AS exists`;
  if (!exists) return 0;
  const [{ count }] = await sql<{ count: number }[]>`SELECT count(*)::int AS count FROM pgboss.job`;
  return count;
}

test("existing pitch links use the chosen release section and canonical identity without fetching again", async t => {
  const previous = process.env.COLLECT_ENABLED;
  process.env.COLLECT_ENABLED = "false";
  t.after(() => {
    if (previous === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = previous;
  });
  const sourceId = "pitch-link-" + T;
  await sql`INSERT INTO sources(id,name,kind,enabled) VALUES (${sourceId},'Release fixture','web_list',false)`;
  const add = (url: string) => upsertMaterial({
    sourceId, url, via: "fetch", title: "Supplier release", bodyText: "A recorded item for " + url, bodyStatus: "ok",
    identityKey: identityKeyForUrl(url, { keepFragment: true })!,
  });
  const first = await add(base + "/notes#older");
  const latest = await add(base + "/notes#current");
  const article = await add(base + "/summary/?utm_medium=source");
  await add(base + "/summary?model=a/");
  const requests = probeHits.length;
  assert.notEqual(first.articleId, latest.articleId);
  assert.equal(await importLink(base + "/notes#current", "fixture"), latest.articleId);
  assert.equal(await importLink(base + "/notes?utm_source=test#older", "fixture"), first.articleId);
  assert.equal(await importLink(base + "/summary", "fixture", "discovery"), article.articleId);
  await assert.rejects(importLink(base + "/summary?model=a", "fixture"), CollectDisabledError);
  assert.equal(probeHits.length, requests);
});

test("COLLECT_ENABLED=false (and unset) blocks all manual preview/fetch/icon/extract endpoints with 0 outbound requests and 0 queued jobs", async (t) => {
  const rssId = `valve-rss-${T}`;
  const mpId = `valve-mp-${T}`;
  const app = Fastify();
  t.after(() => app.close());
  registerAdmin(app);
  registerAdminStudio(app);
  registerAdminStudioSeoGeo(app);

  const prevAdmin = config.devAdmin;
  const prevCollect = process.env.COLLECT_ENABLED;
  t.after(() => {
    config.devAdmin = prevAdmin;
    if (prevCollect === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = prevCollect;
  });
  config.devAdmin = { displayName: "Safety Valve QA" };
  const headers = { "x-csrf-token": "dev" };

  await sql`INSERT INTO sources (id, name, kind, config, tier, participation_mode, enabled, next_fetch_at)
    VALUES (${rssId}, 'Valve RSS Probe', 'rss', ${sql.json({ feedUrl: `${base}/feed.xml` })}, 'T2', 'editorial', true, now() - interval '1 hour')`;
  await sql`INSERT INTO sources (id, name, kind, config, tier, participation_mode, enabled, next_fetch_at)
    VALUES (${mpId}, 'Valve MP Probe', 'mp_account', ${sql.json({ ghid: `gh_${T}` })}, 'T2', 'editorial', true, now() - interval '1 hour')`;

  const { articleId } = await upsertMaterial({
    sourceId: rssId,
    url: `${base}/post/1`,
    title: `Probe Article ${T}`,
    via: "fetch",
  });

  const jobsBefore = await countQueuedJobs();
  probeHits.length = 0;

  for (const valveValue of ["false", undefined] as const) {
    if (valveValue === undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED = valveValue;
    const probe = (payload:object) => app.inject({method:'POST',url:'/api/admin/studio/seo-geo/tender-probe',headers,payload});
    const blocked = await probe({mode:'online',url:'https://ted.europa.eu/en/notice/1',portal:'TED',confirmed:true});
    assert.equal(blocked.statusCode,409);
    assert.equal(blocked.json().status,409);
    for (const [file, expected] of [
      ['oregon-metro-4683.html','Dec 8, 2026 2:00PM'], ['canadabuys-bcs25-tl-01.html','2024/10/07 19:00 EDT'],
      ['find-a-tender-040716-2025.ocds.json','2025-07-28T12:00:00+01:00'], ['sam-b8b927e49b424f9eaa40119f3f0ca523.csv','2026-12-18T10:00:00-05:00'],
      ['ted-143640-2026.search.json',undefined],
    ] as const) {
      const sample=await readFile(new URL('./fixtures/tender-portals/'+file,import.meta.url),'utf8');
      const multiLot=file.startsWith('find-a-tender');
      if(multiLot) assert.equal((await probe({mode:'offline',text:sample})).statusCode,422);
      const result=await probe({mode:'offline',text:sample,...(multiLot?{lot:'1'}:{})});
      assert.equal(result.statusCode,200,file+': '+result.body);
      assert.equal(result.json().clauses.deadline,expected);
      assert.ok(result.json().clauses.scope);
    }
    const shell=await readFile(new URL('./fixtures/tender-portals/sam-b8b927e49b424f9eaa40119f3f0ca523.shell.html',import.meta.url),'utf8');
    for (const text of [shell,'Lot: east\nLot: west']) {
      const response=await probe({mode:'offline',text});
      assert.equal(response.statusCode,422);
      assert.equal(response.json().status,422);
      assert.match(response.json().detail,/粘贴/);
    }
    assert.equal(config.collectEnabled, false);

    // 1. Draft preview endpoint
    const draftPreview = await app.inject({
      method: "POST",
      url: "/api/admin/sources/preview",
      headers,
      payload: { id: "draft-probe", kind: "rss", config: { feedUrl: `${base}/feed.xml` } },
    });
    assert.equal(draftPreview.statusCode, 409, draftPreview.body);
    assert.equal(draftPreview.json<{ detail: string }>().detail, COLLECT_DISABLED_MESSAGE);

    // 2. Stored source preview endpoint
    const storedPreview = await app.inject({
      method: "POST",
      url: `/api/admin/sources/${encodeURIComponent(rssId)}/preview`,
      headers,
    });
    assert.equal(storedPreview.statusCode, 409, storedPreview.body);
    assert.equal(storedPreview.json<{ detail: string }>().detail, COLLECT_DISABLED_MESSAGE);

    // 3. Manual fetchNow endpoints (RSS + WeChat mp_account)
    for (const id of [rssId, mpId]) {
      const fetchRes = await app.inject({
        method: "POST",
        url: `/api/admin/sources/${encodeURIComponent(id)}/fetch`,
        headers,
      });
      assert.equal(fetchRes.statusCode, 409, fetchRes.body);
      assert.equal(fetchRes.json<{ detail: string }>().detail, COLLECT_DISABLED_MESSAGE);
    }

    // 4. Studio manual source collect & manual material extract endpoints
    const studioCollect = await app.inject({
      method: "POST",
      url: `/api/admin/studio/sources/${encodeURIComponent(rssId)}/collect`,
      headers,
    });
    assert.equal(studioCollect.statusCode, 409, studioCollect.body);
    assert.equal(studioCollect.json<{ detail: string }>().detail, COLLECT_DISABLED_MESSAGE);

    const studioExtract = await app.inject({
      method: "POST",
      url: `/api/admin/studio/materials/${encodeURIComponent(articleId)}/extract`,
      headers,
    });
    assert.equal(studioExtract.statusCode, 409, studioExtract.body);
    assert.equal(studioExtract.json<{ detail: string }>().detail, COLLECT_DISABLED_MESSAGE);

    // 5. Content rerun presentation / extract endpoints
    const rerunPresentation = await app.inject({
      method: "POST",
      url: `/api/admin/content/${encodeURIComponent(articleId)}/rerun`,
      headers: { ...headers, "idempotency-key": `valve-pres-${valveValue ?? "unset"}-${T.slice(0, 8)}` },
      payload: { step: "presentation", preview: true },
    });
    assert.equal(rerunPresentation.statusCode, 409, rerunPresentation.body);

    const rerunExtract = await app.inject({
      method: "POST",
      url: `/api/admin/content/${encodeURIComponent(articleId)}/rerun`,
      headers: { ...headers, "idempotency-key": `valve-ext-${valveValue ?? "unset"}-${T.slice(0, 8)}` },
      payload: { step: "extract" },
    });
    assert.equal(rerunExtract.statusCode, 409, rerunExtract.body);

    // 6. Favicon / source icon refresh guard
    await assert.rejects(
      refreshSourceIcons(),
      (err: unknown) => err instanceof CollectDisabledError && err.statusCode === 409 && err.code === "conflict",
    );

    // 7. Direct collectSource({ force: true }), scheduleDueSources, importLink, extractArticleBody & queueProcessing(extract) must NOT bypass master valve
    const forced = await collectSource(rssId, { force: true });
    assert.equal(forced.status, "skipped");
    assert.equal(forced.error, COLLECT_DISABLED_MESSAGE);
    assert.deepEqual(await scheduleDueSources(), { enqueued: 0, shards: 0 });
    await assert.rejects(
      importLink(`${base}/pitch-new-link`, `test:valve:${T}`),
      (err: unknown) => err instanceof CollectDisabledError && err.statusCode === 409 && err.code === "conflict",
    );
    assert.equal(await extractArticleBody(articleId), "skipped");
    assert.equal(await queueProcessing(articleId, { step: "extract" }), null);
  }

  assert.deepEqual(probeHits, [], "COLLECT_ENABLED=false must guarantee 0 outbound HTTP requests");
  assert.equal(await countQueuedJobs(), jobsBefore, "COLLECT_ENABLED=false must guarantee 0 queued crawl jobs");
  const [{ runCount }] = await sql<{ runCount: number }[]>`SELECT count(*)::int AS "runCount" FROM fetch_runs WHERE source_id = ${rssId}`;
  assert.equal(runCount, 0, "COLLECT_ENABLED=false must record 0 fetch runs");

  // Positive control: explicitly opening COLLECT_ENABLED=true lets the exact same endpoints work.
  process.env.COLLECT_ENABLED = "true";
  assert.equal(config.collectEnabled, true);

  const priorHits = probeHits.length;
  const previewBody = { id: "draft-probe", kind: "rss", config: { feedUrl: `${base}/feed.xml` } };
  for (const bad of [{ config:null }, { config:[] }, { kind:"constructor" }, { kind:"external", config:{} }, { participation_mode:"invalid" }]) {
    const rejected = await app.inject({
      method: "POST", url: "/api/admin/sources/preview", headers, payload: { ...previewBody, ...bad },
    });
    assert.equal(rejected.statusCode, 400, rejected.body);
  }
  assert.equal(probeHits.length, priorHits, "a rejected preview cannot fetch a URL");

  const liveDraftPreview = await app.inject({
    method: "POST",
    url: "/api/admin/sources/preview",
    headers,
    payload: { id: "draft-probe", kind: "rss", config: { feedUrl: `${base}/feed.xml` } },
  });
  assert.equal(liveDraftPreview.statusCode, 200, liveDraftPreview.body);
  assert.equal(liveDraftPreview.json<{ count: number }>().count, 1);
  assert.ok(probeHits.length >= 1, "positive control confirms probe server actually received preview fetch");

  const liveStoredPreview = await app.inject({
    method: "POST",
    url: `/api/admin/sources/${encodeURIComponent(rssId)}/preview`,
    headers,
  });
  assert.equal(liveStoredPreview.statusCode, 200, liveStoredPreview.body);
  assert.equal(liveStoredPreview.json<{ count: number }>().count, 1);

  const liveFetch = await app.inject({
    method: "POST",
    url: `/api/admin/sources/${encodeURIComponent(rssId)}/fetch`,
    headers,
  });
  assert.equal(liveFetch.statusCode, 200, liveFetch.body);
  assert.ok(liveFetch.json<{ jobId: string | null }>().jobId, "opening COLLECT_ENABLED=true queues manual fetch job");
  assert.ok((await countQueuedJobs()) > jobsBefore);
});

test('tender verifier reads one confirmed portal only and never writes sources or questions', async () => {
  const {verifyTenderNotice}=await import('@aihot/backend/sources/tender-probe');
  const urls = {'TED':'https://ted.europa.eu/en/notice/1','Find a Tender':'https://www.find-tender.service.gov.uk/Notice/1',
    'SAM.gov':'https://sam.gov/opp/1','Oregon Metro':'https://bidlocker.us/a/oregonmetro/details/1','CanadaBuys':'https://canadabuys.canada.ca/en/tender-opportunities/1'};
  const body=Buffer.from('<html><dl><dt>Deadline</dt><dd>25 Nov 14:00 PST</dd><dt>Electrical requirements</dt><dd>240 V</dd></dl></html>');
  let calls=0;
  const stub:typeof import('@aihot/backend/lib/http-fetch').guardedFetch=async (url,options)=>{
    calls++;assert.equal(options?.maxRedirects,0);
    return {status:200,url,headers:new Headers(),body,text:()=>body.toString(),truncated:false};
  };
  const counts=()=>sql`SELECT (SELECT count(*) FROM sources)::int AS sources, (SELECT count(*) FROM studio_questions)::int AS questions`;
  const before=await counts(), previous=process.env.COLLECT_ENABLED;
  try {
    process.env.COLLECT_ENABLED='false';
    assert.equal((await verifyTenderNotice({mode:'offline',text:body.toString()},stub)).clauses.electrical,'240 V');
    for(const [portal,url] of Object.entries(urls))
      await assert.rejects(verifyTenderNotice({mode:'online',portal,url,confirmed:true},stub),CollectDisabledError);
    assert.equal(calls,0);
    process.env.COLLECT_ENABLED='true';
    await assert.rejects(verifyTenderNotice({mode:'online',portal:'TED',url:urls.TED},stub));
    await assert.rejects(verifyTenderNotice({mode:'online',portal:'TED',url:urls['CanadaBuys'],confirmed:true},stub));
    await assert.rejects(verifyTenderNotice({mode:'online',portal:'Oregon Metro',url:'https://bidlocker.us/a/other/details/1',confirmed:true},stub));
    assert.equal(calls,0);
    for(const [portal,url] of Object.entries(urls))
      assert.equal((await verifyTenderNotice({mode:'online',portal,url,confirmed:true},stub)).clauses.deadline,'25 Nov 14:00 PST');
    assert.equal(calls,5);
    assert.deepEqual(await counts(),before);
  } finally {
    if(previous===undefined) delete process.env.COLLECT_ENABLED;
    else process.env.COLLECT_ENABLED=previous;
  }
});
