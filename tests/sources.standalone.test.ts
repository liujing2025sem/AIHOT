// Listing parsers on the page shapes Jina returns for real sites: card links that wrap an image, a title
// attribute, http links under https prefixes, and navigation that is no post. Also what made articles
// flip between versions: in-page anchors of an HTML listing and
// promotions a feed rotates inside its posts. A Next.js flight payload whose posts carry arrays of their
// own (LMSYS "categories":["sglang"]) was cut at the first "]" and read as no posts. A site that negotiates
// its language (Cursor) sent our default Chinese preference to its translation: a source's own language
// must reach every read of it.
import "./setup.ts";
import assert from "node:assert/strict";
import http from "node:http";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";
import { config } from "@aihot/backend/config";
import { extractFromUrl, pageRules } from "@aihot/backend/content/extract";
import { sanitizeBody, trimTrailingChrome } from "@aihot/backend/content/sanitize";
import { unsupportedConfig } from "@aihot/backend/sources/config-keys";
import { fetchDetail, fetchWebList, fromHtml, fromMarkdown } from "@aihot/backend/sources/web-list";
import { enrichDetails, listingEntries } from "@aihot/backend/sources/collect";
import { fetchRss } from "@aihot/backend/sources/rss";
import { fetchJsonList } from "@aihot/backend/sources/json-list";
import { noiseFiltered } from "@aihot/backend/sources/filters";
import type { SourceRow } from "@aihot/backend/sources/types";

const source = (config: Record<string, unknown>) => ({ id: "test-list", config }) as never;

const ledSourceIds = new Set(["web-macroblock-news", "web-kinglight-news", "web-nationstar-product-news"]);
const ledSources = (JSON.parse(readFileSync(new URL("../packs/chipshow/industry/sources.json", import.meta.url), "utf8")).sources as Array<SourceRow & { site_fulltext: boolean; syndicate_fulltext: boolean }>).filter(s => ledSourceIds.has(s.id));

test("crawl preflight refuses incomplete or duplicate evidence before writing a report", () => {
  const read = (name: string) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));
  const sourceSnapshot = read("packs/chipshow/industry/sources.json");
  const ledIds = new Set(read("docs/crawl-quality/2026-11-06-preflight.json").scope.led_runtime_ids);
  sourceSnapshot.sources = sourceSnapshot.sources.filter((s: {id: string}) => ledIds.has(s.id));
  const original = {
    sources: sourceSnapshot, plan: read("packs/chipshow/industry/led-source-plan.json"),
    preview: read("tests/fixtures/editorial-preview-20261103.json"),
    verification: readFileSync(new URL("../docs/led-source-verification.md", import.meta.url), "utf8"),
  };
  const cases: Array<[string, (input: typeof original) => void]> = [
    ["Missing configured LED source", i => { i.sources.sources = i.sources.sources.filter((s: {id: string}) => s.id !== "web-kinglight-news"); }],
    ["Missing preview evidence", i => { i.preview.previews = i.preview.previews.filter((p: {id: string}) => p.id !== "web-kinglight-news"); }],
    ["duplicate source ID", i => { i.sources.sources.push(i.sources.sources[0]); }],
    ["duplicate candidate ID", i => { i.plan.candidates.push(i.plan.candidates[0]); }],
    ["duplicate candidate entry", i => { i.plan.candidates.push({...i.plan.candidates[0], id: "duplicate-entry-test"}); }],
    ["duplicate existing source reference", i => { i.plan.existing_source_refs.push(i.plan.existing_source_refs[0]); }],
    ["duplicate preview source ID", i => { i.preview.previews.push(i.preview.previews[0]); }],
    ["Preview sample count mismatch", i => { i.preview.previews[0].output.items.pop(); }],
    ["Missing verification counts", i => { i.verification = i.verification.split("\n").filter(line => !line.startsWith("| web-kinglight-news |")).join("\n"); }],
    ["duplicate verification source ID", i => { i.verification += "\n" + i.verification.split("\n").find(line => line.startsWith("| web-kinglight-news |")); }],
  ];
  for (const [expected, mutate] of [["", () => {}] as [string, (input: typeof original) => void], ...cases]) {
    const dir = mkdtempSync(path.join(tmpdir(), "aihot-preflight-"));
    try {
      const input = structuredClone(original); mutate(input);
      for (const name of ["scripts", "packs/chipshow/industry", "tests/fixtures", "docs"]) mkdirSync(path.join(dir, name), {recursive: true});
      copyFileSync(new URL("../scripts/crawl-quality-baseline.mjs", import.meta.url), path.join(dir, "scripts/crawl-quality-baseline.mjs"));
      for (const [name, value] of [["packs/chipshow/industry/sources.json", input.sources], ["packs/chipshow/industry/led-source-plan.json", input.plan], ["tests/fixtures/editorial-preview-20261103.json", input.preview]] as const) writeFileSync(path.join(dir, name), JSON.stringify(value));
      writeFileSync(path.join(dir, "docs/led-source-verification.md"), input.verification);
      const result = spawnSync(process.execPath, [path.join(dir, "scripts/crawl-quality-baseline.mjs")], {encoding: "utf8", timeout: 10_000});
      assert.equal(result.error, undefined);
      if (expected) {
        assert.notEqual(result.status, 0, expected);
        assert.ok(result.stderr.includes(expected), result.stderr);
        assert.equal(existsSync(path.join(dir, "docs/crawl-quality")), false, "invalid evidence must not produce a report");
      } else {
        assert.equal(result.status, 0, result.stderr);
        const report = JSON.parse(readFileSync(path.join(dir, "docs/crawl-quality/2026-11-06-preflight.json"), "utf8"));
        assert.equal(report.status, "PREFLIGHT_ONLY_L0_NOT_COMPLETE");
        assert.equal(report.collection_runs, 0);
      }
    } finally { rmSync(dir, {recursive: true, force: true}); }
  }
});

const pages: Record<string, () => string> = {
  // A news site's feed: a teaser that ends in "Read the full story", next to a post whose feed carries it whole.
  "/teaser.xml": () =>
    `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom">` +
    `<entry><title>AMD is acquiring World Labs</title><link rel="alternate" href="https://example.org/amd-world-labs"/><published>2026-09-28T17:31:35-04:00</published>` +
    `<summary type="html">AMD announced today that it's acquiring World Labs.</summary>` +
    `<content type="html"><![CDATA[<p>${"AMD announced today that it is acquiring World Labs in an all-stock deal. ".repeat(8)}</p><p>Read the full story at Example News.</p>]]></content></entry>` +
    `<entry><title>A whole post</title><link rel="alternate" href="https://example.org/whole"/><published>2026-09-28T10:00:00Z</published>` +
    `<content type="html"><![CDATA[<p>${"The feed carries this post whole, paragraph after paragraph. ".repeat(30)}</p>]]></content></entry></feed>`,
  // A podcast whose feed summary is the whole episode note, in RSS and in Atom.
  "/notes.xml": () =>
    `<?xml version="1.0"?><rss version="2.0"><channel><title>Show</title><item><title>Episode 42</title><link>https://example.org/episodes/42</link>` +
    `<pubDate>Wed, 30 Sep 2026 00:00:00 GMT</pubDate><description>How leaders build confidence with their team.</description></item></channel></rss>`,
  "/notes.atom": () =>
    `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Episode 42</title><link rel="alternate" href="https://example.org/episodes/42"/>` +
    `<published>2026-09-30T00:00:00Z</published><summary type="html">How leaders build confidence with their team.</summary></entry></feed>`,
  // A list API that gives wall-clock times without a zone, and a page whose metadata does too.
  "/zoneless.json": () => JSON.stringify({ result: [{ id: "a", title: "采购公告", publishDate: "2026-09-30 17:43:58" }, { id: "b", title: "Zoned", publishDate: "2026-09-30T17:43:58Z" }, { id: "c", title: "Abbreviated zone", publishDate: "Wed, 30 Sep 2026 17:43:58 EST" }] }),
  "/zoneless-post": () => `<html><head><meta property="article:published_time" content="2026-09-30 17:43:58"></head><body><p>Post</p></body></html>`,
  // A Next.js page whose embedded posts hold arrays and brackets of their own.
  "/flight": () => `<html><body><script>self.__next_f.push([1,${JSON.stringify(`5:["$","div",null,{"children":[],"posts":${JSON.stringify([
    { slug: "first", title: "First [draft] post", categories: ["sglang", "news"] }, { slug: "second", title: "Second post", meta: { tags: [["a"]] } },
  ])},"after":["x"]}]\n`)}])</script></body></html>`,
  // A list API that gives calendar days as yyyymmdd.
  "/days.json": () => JSON.stringify({ data: { list: [{ seq: 695, ttl: "MCFlow", day: "20260922" }, { seq: 1, ttl: "Bad day", day: "20260230" }] } }),
  // Google Developers Blog: no date in the feed or in meta tags, only in JSON-LD.
  "/ld-post": () =>
    `<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite","name":"Blog"},` +
    `{"@type":"BlogPosting","headline":"Turn REST APIs into MCP tools","datePublished":"2026-09-24"}]}</script></head><body><p>Post</p></body></html>`,
  // A site that negotiates its language: the article at /en/post, its translation at /zh/post.
  "/en/blog": () => `<a class="row" href="/en/post"><p>Improved token efficiency</p><time>Sep 23, 2026</time></a>`,
  "/en/post": () => article("Improved token efficiency", "Agents now finish longer runs with fewer tokens. ".repeat(8)),
  "/zh/post": () => article("提升 token 效率", "智能体现在能用更少的 token 完成更长的运行。".repeat(12)),
  "/en/feed.xml": () => `<rss version="2.0"><channel><item><title>Improved token efficiency</title><link>${site}/en/post</link><pubDate>Wed, 23 Sep 2026 12:00:00 GMT</pubDate></item></channel></rss>`,
  "/en/items.json": () => JSON.stringify([{ title: "Improved token efficiency", url: `${site}/en/post` }]),
};
function article(title: string, text: string) {
  return `<html><head><title>${title}</title><meta property="article:published_time" content="2026-09-23T12:00:00Z"></head><body><article><h1>${title}</h1><p>${text}</p></article></body></html>`;
}
const languages: Array<{ path: string; language: string | undefined }> = [];
const server = http.createServer((req, res) => {
  const path = req.url ?? "";
  languages.push({ path, language: req.headers["accept-language"] });
  if (path === "/en/post" && /^zh/.test(req.headers["accept-language"] ?? "")) {
    res.writeHead(307, { location: "/zh/post" });
    return res.end();
  }
  const found = Object.hasOwn(pages, path);
  res.writeHead(found ? 200 : 404, { "content-type": "text/html; charset=utf-8" });
  res.end(found ? pages[path]!() : "");
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const site = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
config.allowPrivateNetworkFetch = true;
after(() => new Promise<void>((resolve) => server.close(() => resolve())));

test("Jina card links become posts with their own titles", () => {
  const md = [
    "[Skip to main content](http://example.org/blog/#main)",
    "[![Image 1: hero](https://cdn.example.org/a.jpg) ##### 智元发布GE-Act 2.0 新闻资讯 | 2026-09-20](https://example.org/blog/220.html \"智元发布GE-Act 2.0\")",
    "[![Image 2](https://cdn.example.org/b.png) ##### 小米18 Pro Max 测评 尾巴视频](http://example.org/blog/784.html)",
    "[![Image 3](https://cdn.example.org/c.png)](https://example.org/blog/carousel.html)",
    "# [Introducing v6](http://example.org/blog/introducing-v6)",
    "[2026](http://example.org/blog/2026) [Algorithms & Theory](http://example.org/blog/label/algorithms) [Next page](http://example.org/blog/page/2)",
  ].join("\n\n");
  const out = fromMarkdown(md, "https://example.org", source({ url: "https://r.jina.ai/http://example.org/blog/", allowUrlPrefixes: ["https://example.org/blog/"] }));
  assert.deepEqual(out, [
    { url: "https://example.org/blog/220.html", title: "智元发布GE-Act 2.0" },
    { url: "https://example.org/blog/784.html", title: "小米18 Pro Max 测评 尾巴视频" },
    { url: "https://example.org/blog/introducing-v6", title: "Introducing v6" },
  ]);
});

test("anchors into the listing page itself are navigation, not posts", () => {
  // mimo.xiaomi.com links its own sections (#paper, #blog, #join): all one address once the fragment goes.
  const html = [
    '<a href="/#paper">Paper</a>', '<a href="/#blog">Blog</a>', '<a href="https://example.org/#join">Join Us</a>',
    '<a href="/">Home</a>', '<a href="/blog/mimo-v2-6-tool-call">Diagnosing Tool-Call Repetition</a>',
  ].join("");
  const out = fromHtml(html, "https://example.org/", source({ url: "https://example.org/" }));
  assert.deepEqual(out.map((c) => c.url), ["https://example.org/blog/mimo-v2-6-tool-call"]);
});

test("posts addressed by a query on the listing's path are posts, its pages and filters are not", () => {
  // WordPress plain permalinks: every post is /?p=N on the listing's own path.
  const links: [string, string][] = [
    ["/?p=123", "First research announcement"], ["/?p=456&lang=en", "Second research announcement"],
    ["/?utm_source=nav", "Home with tracking"], ["/?paged=2", "Older posts page"], ["/?cat=3", "Research category"], ["/#about", "About this site"],
  ];
  const html = links.map(([href, text]) => `<a href="${href}">${text}</a>`).join("");
  const md = links.map(([href, text]) => `[${text}](https://example.org${href})`).join("\n\n");
  const posts = ["https://example.org/?p=123", "https://example.org/?p=456&lang=en"];
  assert.deepEqual(fromHtml(html, "https://example.org/", source({ url: "https://example.org/" })).map((c) => c.url), posts);
  assert.deepEqual(fromMarkdown(md, "https://example.org/", source({ url: "https://r.jina.ai/https://example.org/" })).map((c) => c.url), posts);
  // The listing's own query in another order, with tracking and a page number, is still the listing.
  const filtered = source({ url: "https://example.org/news?lang=en&kind=ai" });
  const out = fromHtml('<a href="/news?kind=ai&lang=en&utm_medium=x&page=2">Next page of news</a><a href="/news?kind=ai&lang=en&id=7">A news post</a>', "https://example.org/", filtered);
  assert.deepEqual(out.map((c) => c.url), ["https://example.org/news?kind=ai&lang=en&id=7"]);
  // Hosts still compare as written: www is another host.
  assert.equal(fromHtml('<a href="https://www.example.org/">Home on www</a>', "https://example.org/", source({ url: "https://example.org/" })).length, 1);
});

test("promotions a feed rotates inside its posts are left out of the body", () => {
  // Microsoft Research's feed puts a different podcast or product promotion into each post on every load.
  const promo = (label: string, name: string) =>
    `<div class="border-bottom border-top mt-5 mb-5 msr-promo text-center alignwide" data-bi-aN="promo">` +
    `<p class="msr-promo__label text-uppercase"><span>${label}</span></p><div class="row"><div class="msr-promo__content">` +
    `<h2 class="h4">${name}</h2><p>Join Microsoft researchers.</p><a href="https://example.org/podcast">Listen now</a></div></div></div>`;
  const post = (p: string) => `<p>Skala is now available in the tools scientists use.</p>${p}<p>From community release to native integration.</p>`;
  const a = sanitizeBody(post(promo("PODCAST SERIES", "Ideas")), "https://example.org/post");
  const b = sanitizeBody(post(promo("", "Foundry Labs")), "https://example.org/post");
  assert.equal(a, b, "the same post whichever promotion it carried");
  assert.ok(!/PODCAST SERIES|Ideas|Foundry Labs|Listen now/.test(a));
  assert.ok(a.includes("native integration"), "the post's own text stays");
});

test("a listing that links other articles in its teasers takes only the links that begin a line", () => {
  // A news listing through Jina: each headline stands on its own line; its teaser links older stories inline.
  const md = [
    "### [Amodei critics target Trump with hit piece before White House dinner](https://example.org/2026/09/27/amodei)",
    "[![Image 3: Scoop](https://example.org/a.jpg)](https://example.org/2026/09/27/dinner)",
    "[Scoop: Anthropic's Dario Amodei to have White House dinner](https://example.org/2026/09/27/dinner)",
    "[How Ed Sheeran's U.S. tour went off the rails in 3 weeks](https://example.org/2026/09/25/sheeran)[![Image 12: Ed Sheeran](https://example.org/b.jpg)](https://example.org/2026/09/25/sheeran)",
    "Ed Sheeran's two Gillette Stadium shows were canceled Friday, capping a [chaotic three weeks](https://example.org/2026/09/15/sheeran-loop).",
    "**Why it matters:** AI is energy-hungry. [Political divides](https://example.org/2026/09/24/climate-politics) can slow progress.",
    "[Go deeper (3 min. read)](https://example.org/2026/09/25/sheeran)",
  ].join("\n\n");
  const config = { url: "https://r.jina.ai/https://example.org/technology", allowUrlPrefixes: ["https://example.org/2"], linksStartLine: true };
  assert.deepEqual(fromMarkdown(md, "https://example.org", source(config)).map((c) => c.title), [
    "Amodei critics target Trump with hit piece before White House dinner",
    "Scoop: Anthropic's Dario Amodei to have White House dinner",
    "How Ed Sheeran's U.S. tour went off the rails in 3 weeks",
  ]);
  assert.equal(fromMarkdown(md, "https://example.org", source({ ...config, linksStartLine: undefined })).length, 5, "without the option prose links count");
});

test("feed text that only teases the article is a summary: the page is fetched before judging", async () => {
  const read = await fetchRss({ id: "test-feed", config: { feedUrl: `${site}/teaser.xml` }, participation_mode: "editorial", cursor: null } as never, { force: true });
  const [teaser, whole] = read.candidates;
  assert.equal(teaser!.bodyStatus, "pending");
  assert.equal(teaser!.bodyText, null);
  assert.equal(teaser!.excerpt, "AMD announced today that it's acquiring World Labs.");
  assert.equal(whole!.bodyStatus, "ok");
  assert.ok(whole!.bodyText!.length > 1200);
  // Discussion sources only need what the feed says.
  const signal = await fetchRss({ id: "test-feed", config: { feedUrl: `${site}/teaser.xml` }, participation_mode: "hot_signal", cursor: null } as never, { force: true });
  assert.equal(signal.candidates[0]!.bodyStatus, "ok");
});

test("a source that declares its feed summary the body keeps a short one, in RSS and Atom; a teaser is still a summary", async () => {
  const note = "How leaders build confidence with their team.";
  const read = async (path: string, summaryIsBody?: boolean) =>
    (await fetchRss({ id: "test-feed", config: { feedUrl: `${site}${path}`, ...(summaryIsBody ? { summaryIsBody } : {}) }, participation_mode: "editorial", cursor: null } as never, { force: true })).candidates;
  for (const path of ["/notes.xml", "/notes.atom"]) {
    const [plain] = await read(path);
    assert.deepEqual([plain!.bodyStatus, plain!.bodyText, plain!.excerpt], ["pending", null, note], `${path}: a short summary sends the item to its page`);
    const [declared] = await read(path, true);
    assert.deepEqual([declared!.bodyStatus, declared!.bodyText, declared!.excerpt], ["ok", note, note], `${path}: declared, it is the body`);
  }
  assert.equal((await read("/teaser.xml", true))[0]!.bodyStatus, "pending", "a teaser still asks for the page");
});

test("hidden page parts are dropped whole, and a news page's closing blocks are trimmed", () => {
  // microsoft.ai posts carry <template> blocks of base64 that became 330,000 characters of "body".
  const html = sanitizeBody(
    `<p>MAI-Transcribe-2 is our most capable transcription model.</p><template><div><p>${"QUFB".repeat(500)}</p></div></template>` +
      `<svg><text>chart label</text></svg><p>Energy <math><mi>E</mi><annotation encoding="application/x-tex">E=mc^2</annotation></math> matters.</p>`,
    "https://example.org/post",
  );
  assert.ok(!/QUFB|chart label|mc\^2/.test(html), html);
  assert.ok(html.includes("most capable transcription model") && html.includes("Energy E matters"));
  // A linked chart in a paragraph of its own survives, also when a translation is cleaned again.
  const chart = '<p><a href="https://example.org/chart.png"><img src="https://example.org/chart.png" alt="B200 prices"></a></p>';
  assert.ok(sanitizeBody(sanitizeBody(`<p>Prices doubled.</p>${chart}<p> </p>`)).includes('alt="B200 prices"'));
  assert.equal(sanitizeBody("<p>Text.</p><p> <br></p><p><a href=\"https://example.org/\"></a></p>"), "<p>Text.</p>");
  // A newsletter wraps each picture in a link to its full size, with the picture inside a frame and icon buttons beside it.
  const figure =
    '<div class="captioned-image-container"><figure><a class="image-link" href="https://cdn.example.org/full.jpeg">' +
    '<div class="image2-inset"><picture><source type="image/webp" srcset="https://cdn.example.org/w_424.webp 424w">' +
    '<img src="https://cdn.example.org/w_1456.jpeg" width="500" height="625" alt=""></picture>' +
    '<div class="image-link-expand"><div><button type="button"><svg viewBox="0 0 20 20"><path d="M2 7"></path></svg></button></div></div>' +
    '</div></a><figcaption>Agents claimed an improvement.</figcaption></figure></div>';
  const kept = sanitizeBody(`<p>Results below.</p>${figure}<p>Next section.</p>`, "https://example.org/p/post");
  // The frame is not a paragraph: Markdown cannot hold one inside a link.
  assert.equal(kept, '<p>Results below.</p><figure><a href="https://cdn.example.org/full.jpeg"><picture><img src="https://cdn.example.org/w_1456.jpeg" width="500" height="625" alt=""></picture></a>' +
    "<figcaption>Agents claimed an improvement.</figcaption></figure><p>Next section.</p>");
  assert.equal(sanitizeBody(kept, "https://example.org/p/post"), kept, "cleaning again keeps it");
  assert.ok(sanitizeBody('<a href="https://example.org/t"><div>Title</div><div>Teaser</div></a>').includes("<p>Title</p><p>Teaser</p>"), "text in a link keeps its lines");
  // Links with nothing to show inside still go, however deep: an empty frame, an icon, a tracking pixel.
  for (const empty of ['<a href="https://example.org/a"><div><span> </span></div></a>', '<a href="https://example.org/b"><div><svg><path d="M1 1"></path></svg></div></a>', '<a href="https://example.org/c"><div><img src="https://example.org/px.gif" width="1" height="1"></div></a>']) {
    assert.equal(sanitizeBody(`<p>Text.</p><p>${empty}</p>`), "<p>Text.</p>", empty);
  }
  // A news site ends every article the same way.
  const article = "<p>MongoDB’s shares dropped by more than 17%.</p><h2>Topics</h2><p>More on the deal.</p><p>Subscribe to our plan to get the API.</p>";
  assert.equal(trimTrailingChrome(`${article}<p>Topics</p><p>Subscribe for the industry’s biggest tech news</p><h2>Latest in AI</h2>`), article);
  assert.equal(trimTrailingChrome(article), article);
});

test("noise words match whatever their case", () => {
  // 笔记本 is noise, but the lower-case exemption agent keeps a post about an Agent product.
  const source = { config: { ingestNoiseFilter: { dropMarkers: ["笔记本", "iphone"], keepIfMatches: ["agent"] } } } as never;
  const c = (title: string, excerpt: string) => ({ url: "https://example.org/a", title, excerpt }) as never;
  assert.equal(noiseFiltered(c("Manus：正组建团队开发面向国内市场的产品", "与笔记本厂商合作的 Agent 产品"), source), false);
  assert.equal(noiseFiltered(c("新款笔记本开售", "首发价 4999 元"), source), true);
  assert.equal(noiseFiltered(c("iPhone 18 开售", ""), source), true);
});

test("a time without a zone is read in the source's offset, in JSON lists and in detail page metadata", async () => {
  const list = async (extra: Record<string, unknown> = {}) => (await fetchJsonList({ id: "test-json", config: { url: `${site}/zoneless.json`, itemsPath: "result", titlePaths: ["title"], urlTemplate: "https://example.org/p/{id}", publishedAtPath: "publishDate", ...extra } } as never))
    .map((c) => c.publishedAt?.toISOString());
  assert.deepEqual(await list(), ["2026-09-30T09:43:58.000Z", "2026-09-30T17:43:58.000Z", "2026-09-30T22:43:58.000Z"], "+08:00 by default, as list pages; a time with its zone keeps it");
  assert.deepEqual(await list({ publishedAtUtcOffset: "+00:00" }), ["2026-09-30T17:43:58.000Z", "2026-09-30T17:43:58.000Z", "2026-09-30T22:43:58.000Z"]);
  const detail = async (offset?: string) => (await fetchDetail(`${site}/zoneless-post`, { id: "test-feed", config: { detail: { maxFetches: 20, publishedAtUtcOffset: offset } } } as never, { date: true, title: false, summary: false, body: false })).publishedAt?.toISOString();
  assert.deepEqual([await detail(), await detail("+00:00")], ["2026-09-30T09:43:58.000Z", "2026-09-30T17:43:58.000Z"]);
});

test("posts embedded in a flight payload keep their own arrays and brackets inside strings", async () => {
  const posts = await fetchJsonList({ id: "test-json", config: { url: `${site}/flight`, mode: "html_json_key", jsonKey: "posts", titlePaths: ["title"], urlTemplate: "https://example.org/blog/{slug}" } } as never);
  assert.deepEqual(posts.map((c) => [c.title, c.url]), [["First [draft] post", "https://example.org/blog/first"], ["Second post", "https://example.org/blog/second"]]);
});

test("dates in yyyymmdd and in JSON-LD are read", async () => {
  const days = await fetchJsonList({ id: "test-json", config: { url: `${site}/days.json`, itemsPath: "data.list", titlePaths: ["ttl"], urlTemplate: "https://example.org/blog/view?seq={seq}", publishedAtPath: "day", publishedAtUnit: "yyyymmdd" } } as never);
  assert.deepEqual(days.map((c) => c.publishedAt?.toISOString() ?? null), ["2026-09-21T16:00:00.000Z", null], "calendar days use the source offset; February 30 is no date");
  const got = await fetchDetail(`${site}/ld-post`, { id: "test-feed", config: { detail: { maxFetches: 20 } } } as never, { date: true, title: false, summary: false, body: false });
  assert.equal(got.publishedAt?.toISOString(), "2026-09-23T16:00:00.000Z");
  assert.equal(got.publicationTime, "2026-09-24");
});

test("a source's language reaches its listing, detail page and article body, which stay in that language", async () => {
  const EN = "en-US,en;q=0.9";
  const sent = (path: string) => languages.filter((hit) => hit.path === path).at(-1)?.language;
  const listing = { url: `${site}/en/blog`, parseMode: "html", itemSelector: "a.row", titleSelector: "p", publishedAtSelector: "time", publishedAtUtcOffset: "+00:00" };
  const web = source({ ...listing, acceptLanguage: EN, detail: { publishedAtSelector: "meta[property='article:published_time']" } });
  const [item] = await fetchWebList(web);
  assert.equal(sent("/en/blog"), EN);
  assert.equal(item?.url, `${site}/en/post`, "the article keeps its own address");
  const detail = await fetchDetail(item!.url, web, { date: true, title: false, summary: false, body: true });
  assert.match(detail.body?.text ?? "", /^Agents now finish/);
  const body = await extractFromUrl(item!.url, "article:fixture", pageRules({ acceptLanguage: EN }));
  assert.match(body?.text ?? "", /^Agents now finish/);
  assert.equal(languages.some((hit) => hit.path === "/zh/post"), false, "no read was sent to the translation");
  await fetchRss(source({ feedUrl: `${site}/en/feed.xml`, acceptLanguage: EN }));
  assert.equal(sent("/en/feed.xml"), EN);
  await fetchJsonList(source({ url: `${site}/en/items.json`, titlePaths: ["title"], urlTemplate: "{raw:url}", acceptLanguage: EN }));
  assert.equal(sent("/en/items.json"), EN);

  // Without one, the default Chinese preference stays.
  await fetchWebList(source(listing));
  assert.match(sent("/en/blog") ?? "", /^zh-CN/);
  assert.match((await extractFromUrl(item!.url, "article:fixture", pageRules({})))?.text ?? "", /^智能体/);
});

test("a source's language is an Accept-Language value, refused by kinds that read no pages", () => {
  for (const kind of ["rss", "web_list", "json_list"] as const) {
    assert.deepEqual(unsupportedConfig(kind, { acceptLanguage: "en-US,en;q=0.9" }), [], kind);
    for (const acceptLanguage of ["", " ", 1, null, ["en"], "en\r\nx-injected: 1"]) {
      assert.deepEqual(unsupportedConfig(kind, { acceptLanguage }), ["acceptLanguage"], `${kind} ${JSON.stringify(acceptLanguage)}`);
    }
  }
  for (const kind of ["x_search", "mp_account", "external"] as const) assert.deepEqual(unsupportedConfig(kind, { acceptLanguage: "en" }), ["acceptLanguage"], kind);
});

test("LED seed enables verified news, version baselines and search discovery while pausing date repair", () => {
  const { sources } = JSON.parse(readFileSync(new URL("../packs/chipshow/industry/sources.json", import.meta.url), "utf8"));
  const dated = new Set([
    "web-kinglight-news", "web-nationstar-product-news", "web-meanwell-new-products",
    "web-colorlight-news", "web-huidu-news", "rss-ledinside-news",
    "web-huidu-hdplayer", "web-colorlight-software", "web-colorlight-ledvision", "web-colorlight-firmware", "rss-led-search-components", "rss-led-search-micro-led", "rss-led-search-control", "rss-led-search-projects", "rss-led-search-virtual-production", "rss-led-search-dooh", "rss-led-search-consumer", "rss-led-search-near-eye",
  ]);
  const enabled = sources.filter((s: SourceRow) => s.enabled);
  assert.deepEqual(new Set(enabled.map((s: SourceRow) => s.id)), dated);
  for (const s of sources) {
    assert.deepEqual(unsupportedConfig(s.kind, s.config), [], s.id);
    assert.ok(["T1", "T1_5", "T2", "EXCLUDE_MP"].includes(s.tier), s.id);
    assert.equal(s.site_fulltext, false, s.id);
    assert.equal(s.syndicate_fulltext, false, s.id);
  }
});

test("LED source configs read article cards, exclude navigation and keep date precision", () => {
  // Structural excerpts checked against the official pages on 2026-10-27; titles and slugs below
  // are synthetic. No vendor article body or image is redistributed with the fixture.
  const fixtures = [
    {
      id: "web-macroblock-news", path: "/en/news/detail/fixture-driver", day: null,
      html: `<a href="/en/news">News</a><ul><li class="alldata"><div class="news_box">
        <div class="mmdd"><h4>21</h4><h5>September</h5></div><div class="txt"><p>Fixture driver update</p>
        <div class="btn"><a href="/en/news/detail/fixture-driver"><p>More details</p></a></div></div></div></li></ul>`,
    },
    {
      id: "web-kinglight-news", path: "/blog/fixture-driver.html", day: "2026-10-23",
      html: `<a href="/blog/navigation.html">Navigation</a><section id="news-page"><div class="top">
        <div class="left"><a href="/blog/fixture-driver.html"><img alt="Teaser"></a></div>
        <div class="right"><a href="/blog/fixture-driver.html"><div class="top-news-con">
        <h2>Fixture driver update</h2><p class="time news">2026-10-23</p></div></a></div></div>
        <div class="bottom"><div class="list"><div class="con"><a href="/blog/fixture-driver.html">
        <h2>Duplicate card</h2><p class="time news">2026-10-23</p></a></div></div></div></section>`,
    },
    {
      id: "web-nationstar-product-news", path: "/nationstar/content/fixture-driver", day: "2026-05-15",
      html: `<a href="/nationstar/content/navigation">Navigation</a><ul class="mar_list"><li class="item clearfix">
        <div class="info fr"><a class="title" href="/nationstar/content/fixture-driver">Fixture driver update</a>
        <div class="bot"><span class="tag">Published: 2026-05-15</span><span class="tag">Views: 557</span>
        <a class="more" href="/nationstar/content/fixture-driver">Read more</a></div></div></li></ul>`,
    },
  ];
  for (const fixture of fixtures) {
    const s = ledSources.find((entry) => entry.id === fixture.id)!;
    const rows = fromHtml(fixture.html, s.config.url, s);
    assert.equal(rows.length, 1, s.id);
    assert.equal(rows[0]!.url, new URL(fixture.path, s.config.url).href, s.id);
    assert.equal(rows[0]!.title, "Fixture driver update", s.id);
    assert.equal(rows[0]!.publicationTime, fixture.day, s.id);
    if (fixture.day === null) assert.equal(rows[0]!.publishedAt, null, "month/day without a year must stay unknown");
    else assert.equal(rows[0]!.publishedAt?.toISOString(), new Date(`${fixture.day}T00:00:00+08:00`).toISOString(), s.id);

    const undated = fromHtml(fixture.html.replaceAll(fixture.day ?? "September", "Date unavailable"), s.config.url, s);
    assert.equal(undated[0]!.publishedAt, null, s.id);
    assert.equal(undated[0]!.publicationTime, null, s.id);
  }
});

test("Macroblock detail takes the publication day from JSON-LD and does not substitute update time", async () => {
  const s = ledSources.find((entry) => entry.id === "web-macroblock-news")!;
  const head = `<html><head><meta property="article:modified_time" content="2026-10-27T10:00:00Z"></head><body>`;
  const title = `<h1>Vendor brand</h1><article class="news_title"><h4>21</h4><p>2026.September</p><h5>Fixture driver update</h5></article>`;
  pages["/led-driver-dated"] = () => `${head}${title}<script type="application/ld+json">{"@type":"Article","datePublished":"2026-09-21","dateModified":"2026-10-27"}</script></body></html>`;
  pages["/led-driver-undated"] = () => `${head}${title}<script type="application/ld+json">{"@type":"Article","dateModified":"2026-10-27"}</script></body></html>`;
  const need = { date: true, title: true, summary: false, body: false };
  const dated = await fetchDetail(`${site}/led-driver-dated`, s, need);
  assert.equal(dated.title, "Fixture driver update");
  assert.equal(dated.publicationTime, "2026-09-21");
  assert.equal(dated.publishedAt?.toISOString(), "2026-09-20T16:00:00.000Z");
  const undated = await fetchDetail(`${site}/led-driver-undated`, s, need);
  assert.equal(undated.publishedAt, null);
  assert.equal(undated.publicationTime, null);
});

test("Kinglight pinned listing dates give way to the article's original publication day", async () => {
  // Live check 2026-10-29: the pinned card said 2026-10-23, its article byline 2024-03-20.
  const configured = ledSources.find(entry => entry.id === "web-kinglight-news")!;
  const s = { ...configured, config: { ...configured.config, allowUrlPrefixes: [site] } };
  pages["/led-kinglight-pinned"] = () => `<html><body><section id="newsshow"><div class="top">
    <h1 class="news-tit">Fixture service announcement</h1><div class="tnh"><span>2024-03-20</span></div>
    </div></section></body></html>`;
  pages["/led-kinglight-undated"] = () => `<html><head><meta property="article:modified_time" content="2026-10-23T00:00:00Z"></head>
    <body><section id="newsshow"><div class="top"><div class="tnh"><span>Date unavailable</span></div></div></section></body></html>`;
  const candidates = await listingEntries(s, [{ url: `${site}/led-kinglight-pinned`, title: "Fixture service...",
    publishedAt: new Date("2026-10-22T16:00:00Z"), publicationTime: "2026-10-23" }]);
  const listedPublishedAt = candidates[0]!.publishedAt;
  assert.equal(listedPublishedAt, null, "a promoted card cannot establish publication time");
  const reads = await enrichDetails(candidates, s, new Map(), { budget: 1, datedOut: {}, admits: () => true });
  assert.equal(reads.attempts, 1, "the already dated listing must still read the byline");
  assert.equal(candidates[0]!.title, "Fixture service announcement", "a shortened card uses the full article heading");
  assert.equal(candidates[0]!.publicationTime, "2024-03-20");
  assert.equal(candidates[0]!.publishedAt?.toISOString(), "2024-03-19T16:00:00.000Z");
  const undated = await fetchDetail(`${site}/led-kinglight-undated`, s, { date: true, title: false, summary: false });
  assert.equal(undated.publishedAt, null, "an update time cannot replace a missing publication byline");
});
