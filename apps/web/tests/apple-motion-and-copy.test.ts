// Ticket 05: Apple-Grade State-Change Motion Polish & Operator Copy Upgrade E2E verification.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { after, before, test } from "node:test";
import { chromium, expect } from "@playwright/test";
import {
  buildCadConversionCalloutEn,
  buildLlmsTxtEntry,
  CHIPSHOW_CRM_WIN_BASELINE,
  CHIPSHOW_DEFAULT_GEO_PERSONAS,
  CHIPSHOW_STRATEGIC_LANES,
  evaluateCommercialConversionReadiness,
  evaluateSeoGeoReadiness,
  summarizeGlobalStudioReceipts,
  type SeoGeoBoardResponse,
} from "@aihot/contracts/studio-seo-geo";
import {
  CATALOG_CATEGORIES,
  SOURCE_CATALOG_SCHEMA_VERSION,
  sourceCatalogFileSchema,
  type SourceCatalogResponse,
} from "@aihot/contracts/source-catalog";
import { fakeApi, startWebServer, visit, type WebServer } from "./web-server.ts";

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch {
    return await chromium.launch({ channel: "msedge" });
  }
}

const realCatalog = sourceCatalogFileSchema.parse(
  JSON.parse(readFileSync(path.resolve(import.meta.dirname, "../../../packs/chipshow/industry/source-catalog.json"), "utf8")),
);

function buildCatalogFixture(tab: "sites" | "tenders"): SourceCatalogResponse {
  const byRegion = { EU: 0, NA: 0, GLOBAL: 0 };
  const byCustomerColumn = { 项目机会: 0, 采购与选型: 0, 经营与维护: 0 };
  const byEvidenceIdentity = {
    FIRST_PARTY_MEASURED: 0,
    SPEC_CATALOG_BOUND: 0,
    UPSTREAM_SUPPLIER_REF: 0,
    EXTERNAL_AUTHORITY_REF: 0,
    BENCHMARK_ONLY: 0,
  };
  const byCategory: Record<string, number> = {};
  for (const w of realCatalog.websites) {
    byRegion[w.region] += 1;
    byCustomerColumn[w.customerColumn] += 1;
    byEvidenceIdentity[w.evidenceIdentity] += 1;
    byCategory[w.category] = (byCategory[w.category] ?? 0) + 1;
  }

  return {
    schema: SOURCE_CATALOG_SCHEMA_VERSION,
    asOfLocal: realCatalog.asOfLocal,
    timezone: realCatalog.timezone,
    readOnly: true,
    outboundNetworkCalls: 0,
    filters: { q: "", region: "", category: "", customerColumn: "", stage: "", verificationStatus: "", tab },
    categories: [...CATALOG_CATEGORIES].filter((c) => (byCategory[c] ?? 0) > 0),
    summary: {
      totalWebsites: realCatalog.websites.length,
      filteredWebsites: realCatalog.websites.length,
      totalBusinessSources: realCatalog.businessSources.length,
      filteredBusinessSources: realCatalog.businessSources.length,
      euTenderPortals: realCatalog.businessSources.filter((b) => b.subGroup === "eu_tender").length,
      naTenderPortals: realCatalog.businessSources.filter((b) => b.subGroup === "na_tender").length,
      commercialIntelSources: realCatalog.businessSources.filter((b) => b.subGroup === "commercial_intel").length,
      totalProcurementExamples: realCatalog.procurementExamples.length,
      filteredProcurementExamples: realCatalog.procurementExamples.length,
      activeProcurementExamples: realCatalog.procurementExamples.filter((e) => e.activeOpportunity).length,
      competitorWebsites: realCatalog.websites.filter((w) => w.evidenceIdentity === "BENCHMARK_ONLY").length,
      upstreamWebsites: realCatalog.websites.filter((w) => w.evidenceIdentity === "UPSTREAM_SUPPLIER_REF").length,
      crawlLinkedWebsites: realCatalog.websites.filter((w) => w.crawlLinked).length,
      byRegion,
      byCustomerColumn,
      byEvidenceIdentity,
      byCategory,
    },
    websites: realCatalog.websites,
    businessSources: realCatalog.businessSources,
    procurementExamples: realCatalog.procurementExamples,
    contentPlans: realCatalog.contentPlans,
  };
}

function buildSeoGeoBoardFixture(): SeoGeoBoardResponse {
  const draft = {
    draftId: "draft-oregon-1",
    taskId: "task-oregon-1",
    version: 3,
    status: "in_review" as const,
    updatedAt: "2026-11-24T09:00:00Z",
    titleEn: "Outdoor LED Billboard Structural Load and Pre-Bid Submittal Guide",
    titleZh: "户外 LED 广告牌钢构荷载与投标前资料准备指南",
    metaDescriptionEn: "Practical structural load, UL 48 listing scope, and CAD layout submittal guide for outdoor LED billboard contractors.",
    bodyEn: [
      "## Quick Decision Summary",
      "For a 6m x 3m outdoor LED billboard retrofit, verify cabinet net weight, wind-load stamp scope, and front-service clearance on the CAD layout before issuing a quotation.",
      "## Key Submittal & Site Interface Checks",
      "| Parameter | Target Check | Owner |",
      "| --- | --- | --- |",
      "| Cabinet & Steel Load | Confirm cabinet weight per sqm and local PE wind-load stamp | Structural Engineer |",
      "| Electrical & Safety | Confirm supply voltage, breaker size, and UL 48 / UL 1433 scope | Local Electrical Contractor |",
      "| Local Stock | Check US/EU warehouse availability for standard outdoor cabinets | Project Logistics |",
    ].join("\n\n"),
    keywordHypothesis: "outdoor led billboard structural load guide",
    sourceUrl: "https://oregonbuys.gov/bso/external/bidDetail.sdo?docId=S-10700-00014683",
    sourcePublishedAt: "2026-11-20",
    evidence: [],
    figures: [],
  };
  const audit = { ...draft, ...evaluateSeoGeoReadiness(draft) };
  const readiness = evaluateCommercialConversionReadiness({
    titleEn: draft.titleEn,
    bodyEn: draft.bodyEn,
    sourceUrl: draft.sourceUrl,
    evidenceIdentities: ["EXTERNAL_AUTHORITY_REF"],
  });
  const ledger = summarizeGlobalStudioReceipts([], {
    draftIds: new Set([draft.draftId]),
    tasks: new Map(),
    recommendations: new Map(),
  });
  return {
    geoPersonas: [...CHIPSHOW_DEFAULT_GEO_PERSONAS],
    geoPersonasCustomized: false,
    draftOptions: [{ draftId: draft.draftId, titleEn: draft.titleEn, titleZh: draft.titleZh, version: draft.version, status: draft.status }],
    selectedDraftPersonaInput: draft,
    personaJudgments: [],
    baselineSeedPresent: false,
    demand: { recordCount: 12, groupCount: 4, roleCount: 4, batchCount: 2 },
    questions: {
      totalQuestions: 8,
      activeQuestions: 6,
      boundExistingUrlCount: 3,
      geoGapCount: 3,
      byLane: { defend_lead: 2, direct_tutorial: 2, blue_ocean: 1, component_selection: 1 },
    },
    recommendations: {
      pendingCount: 3,
      weeklyLimit: 10,
      lookbackDays: 30,
      adoptedCount: 2,
      rejectedCount: 1,
      adoptionRate: 0.67,
      updateOpportunityCount: 2,
      updatesCompletedCount: 1,
      manualTotalCount: 3,
    },
    drafts: { totalCount: 2, draftCount: 0, inReviewCount: 1, approvedCount: 1, wordpressShadowDeliveredCount: 0 },
    social: { totalCount: 4, linkedinCount: 2, facebookCount: 2, approvedCount: 2, enCount: 4, zhCount: 0 },
    connectors: [
      { id: "gsc_api", label: "Google Search Console API", state: "pending_auth", badgeText: "待鉴权（当前使用 CSV 快照导入）", importedBatches: 1, importedRows: 12 },
      { id: "ga4_api", label: "GA4", state: "not_connected", badgeText: "未接入（待配置鉴权与结果回流）", importedBatches: 0, importedRows: 0 },
      { id: "bing_api", label: "Bing Webmaster API", state: "not_connected", badgeText: "未接入（待配置鉴权与结果回流）", importedBatches: 0, importedRows: 0 },
    ],
    gscPanel: {
      totalRows: 1,
      latestPeriod: "2026-11",
      strikingDistanceCount: 1,
      lowCtrHighImpressionCount: 1,
      rows: [{
        id: "gsc-oregon-1",
        query: "outdoor led billboard cabinet weight",
        lane: "defend_lead",
        ownership: "own",
        page: "https://www.chipshow.com/guides/outdoor-led-billboard-weight/",
        position: 5,
        impressions: 680,
        clicks: 18,
        ctr: 0.0265,
        opportunityKind: "striking_distance",
        lowCtrHighImpression: true,
        period: "2026-11",
        matchedQuestionId: null,
        matchedRecommendationId: null,
      }],
      batches: [],
    },
    semrushPanel: {
      totalRows: 0,
      latestPeriod: null,
      competitorGapCount: 0,
      rows: [],
      batches: [],
      lanes: CHIPSHOW_STRATEGIC_LANES.map((l) => ({
        ...l,
        ownSignalCount: 1,
        competitorGapCount: 2,
        totalQuestionCount: 2,
        blankGapQuestionCount: 1,
      })),
    },
    draftAudits: [audit],
    conversionReadiness: readiness,
    llmsTxtEntry: buildLlmsTxtEntry({ titleEn: draft.titleEn, summaryEn: draft.metaDescriptionEn }),
    cadConversionCalloutEn: buildCadConversionCalloutEn({ titleEn: draft.titleEn }),
    d6ComplianceSummary: readiness.d6ComplianceSummary,
    outcomesPanel: {
      origin:"isolated_fixture",window:{windowStart:"2026-11-01",windowEnd:"2026-11-30"},
      summary: {
        registeredCount: 1,
        versionDriftCount: 1,
        citationDistribution: { cited: 1, mentioned: 0, absent: 0, unmeasured: 3 },
        totalCitationChecks: 1,
        measuredInquiryPages: 1,
        unmeasuredInquiryPages: 0,
        qualifiedInquiriesTotal: 4,
      },
      outcomes: [{
        id: "out-oregon-1", origin:"isolated_fixture",publicationState:"unverified_registration",
        googleOrganicClicks:null, clickObservation:null,versionAttribution:"single_version",
        confirmationIds:["crm-oregon"],inquiryCoverage:"covered",
        draftId: draft.draftId,
        draftVersion: 2,
        publishedUrl: "https://www.chipshow.com/guides/outdoor-led-billboard-load/",
        site: "global",
        publishedAt: "2026-11-22",
        whatsappShortcode: "CS-WA-OR4683",
        cadHookEnabled: true,
        targetGeoTopicId: "CS-GEO-041",
        linkedSeries: ["C-Lite"],
        citations: [{
          id: "cit-1",sampleCount:1,
          platform: "perplexity",
          query: "6x3m outdoor LED billboard wind load checklist",
          status: "cited",
          citedUrl: "https://www.chipshow.com/guides/outdoor-led-billboard-load/",
          competitorCited: null,
          checkedAt: "2026-11-24",
          notes: "Cited structural load table.",
        }],
        qualifiedInquiriesCount: 4,
        latestApprovedDraftVersion: 3,
        needsRepublishSync: true,
        draftTitleEn: draft.titleEn,
        draftTitleZh: draft.titleZh,
        platformStatus: { chatgpt: "unmeasured", perplexity: "cited", google_aio: "unmeasured", gemini: "unmeasured" },
      }],
      crmBaseline: CHIPSHOW_CRM_WIN_BASELINE,
    },
    receiptLedger: ledger,
  };
}

let web: WebServer;
let promotion: Promise<void> | undefined;

before(async () => {
  const board = buildSeoGeoBoardFixture();
  const api = fakeApi(async (url, _res, req) => {
    if (url.pathname === "/api/admin/me") return { name: "Operator", csrf: "fixture", dev: false };
    if (url.pathname === "/api/admin/nav-counts") return { drafts: 2 };
    if (url.pathname === "/api/admin/studio/capabilities") return { delivery: { ready: false, mode: "manual" } };
    if (url.pathname === "/api/admin/studio/pitches") {
      return { rows: [{ id: "pitch-1", title: "北美户外广告牌如何核对荷载与风载？", version: 1, status: "ready", task_id: null }] };
    }
    if (url.pathname === "/api/admin/studio") {
      return {
        rows: [],
        total: 0,
        page: 1,
        stats: { materials: 0, body_ready: 0 },
        sources: [],
        tasks: [],
        generation: { ready: false, reason: "模型总开关未开启" },
        drafts: [{
          id: "draft-oregon-1",
          title_zh: "户外 LED 广告牌钢构荷载与投标前资料准备指南",
          title_en: "Outdoor LED Billboard Structural Load and Pre-Bid Submittal Guide",
          status: "in_review",
          version: 3,
          updated_at: "2026-11-24T09:00:00Z",
        }],
      };
    }
    if (url.pathname === "/api/admin/sources") {
      return {
        page: 1,
        totals: { total: 24, enabled: 22, failing: 1, degraded: 1 },
        rows: [{
          id: "src-1",
          name: "LEDinside Global",
          kind: "rss",
          enabled: true,
          interval_minutes: 60,
          tier: "tier_1",
          participation_mode: "editorial",
          first_party: false,
          health: "ok",
          fail_count: 0,
          last_ok_at: "2026-11-24T08:00:00Z",
          last_error: null,
          items_7d: 14,
          selected_30d: 6,
        }],
      };
    }
    if (url.pathname === "/api/admin/sources/catalog") {
      const tab = url.searchParams.get("tab") === "sites" ? "sites" : "tenders";
      return buildCatalogFixture(tab);
    }
    if (url.pathname === "/api/admin/sources/catalog/promote" && req.method === "POST") {
      if (promotion) await promotion;
      return {
        id: "rec-oregon-4683",
        input_key: "procurement_example:oregonbuys-s-10700-00014683",
        question_id: null,
        status: "pending",
        task_id: null,
        created: true,
        origin: "catalog",
        title: "Oregon State Fairgrounds Exterior LED Marquee Upgrade",
        catalog_refs: [],
      };
    }
    if (url.pathname === "/api/admin/studio/seo-geo") {
      const view = url.searchParams.get("view") || "discover";
      return {
        ...board,
        view,
        gscBatches: [],
        semrushBatches: [],
      };
    }
  });
  web = await startWebServer(api);
});

after(() => web.stop());

test("Popovers, mobile #studio-sidebar, disclosure chevron and #editorial-links toggle smoothly with native CSS transitions", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());

  // Desktop 1440px: popovers + #editorial-links disclosure + chevron transform
  const desktopCtx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "no-preference" });
  const page = await desktopCtx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

  await visit(page, web.origin + "/admin/workbench");

  // 1. 新手 4 步指南 popover open -> Escape close -> rapid reopen
  const guideBtn = page.getByRole("button", { name: "新手 4 步指南" });
  const guidePopover = page.locator("#operator-guide-popover");
  await expect(guidePopover).toBeHidden();
  await guideBtn.click();
  await expect(guidePopover).toBeVisible();
  const guideStyle = await guidePopover.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      opacity: cs.opacity,
      transitionBehavior: cs.transitionBehavior,
      transitionProperty: cs.transitionProperty,
    };
  });
  assert.match(guideStyle.transitionBehavior, /allow-discrete/);
  assert.match(guideStyle.transitionProperty, /opacity/);
  assert.match(guideStyle.transitionProperty, /transform/);

  await page.keyboard.press("Escape");
  await page.waitForTimeout(40);
  await guideBtn.click();
  await expect(guidePopover).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guidePopover).toBeHidden();

  // 2. 系统管理 popover open & Escape close
  const sysBtn = page.getByRole("button", { name: "系统管理", exact: true });
  const sysPopover = page.locator("#admin-system-popover");
  await sysBtn.click();
  await expect(sysPopover).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sysPopover).toBeHidden();

  // 3. #editorial-links disclosure toggle + chevron transform rotation (0deg -> 180deg)
  const nav = page.getByRole("navigation", { name: "工作台导航", exact: true });
  const editorialTrigger = nav.getByRole("button", { name: "更多采编动作", exact: true });
  const editorialBody = page.locator("#editorial-links");
  const chevron = editorialTrigger.locator(".disclosure-chevron");

  await expect(editorialTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(editorialBody).toHaveAttribute("data-open", "false");
  await expect(editorialBody).toBeHidden();
  await expect(nav.getByRole("link")).toHaveCount(5);

  await editorialTrigger.click();
  await expect(editorialTrigger).toHaveAttribute("aria-expanded", "true");
  await expect(editorialBody).toHaveAttribute("data-open", "true");
  await expect(editorialBody).toBeVisible();
  await expect(nav.getByRole("link")).toHaveCount(9);

  await expect.poll(async () => {
    const tf = await chevron.evaluate((el) => getComputedStyle(el).transform);
    // rotate(180deg) resolves to matrix(-1, 0, 0, -1, 0, 0) (or near -1 on diagonal)
    const match = tf.match(/^matrix\(([^,]+),/);
    return match ? Number(match[1]) : 1;
  }).toBeLessThan(-0.95);

  await editorialTrigger.click();
  await expect(editorialTrigger).toHaveAttribute("aria-expanded", "false");
  await expect(editorialBody).toHaveAttribute("data-open", "false");
  await expect(editorialBody).toBeHidden();
  await expect(nav.getByRole("link")).toHaveCount(5);

  assert.deepEqual(errors, []);
  await desktopCtx.close();

  // Mobile 390px: #studio-sidebar slide drawer open, backdrop & Escape close
  const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "no-preference" });
  const mPage = await mobileCtx.newPage();
  const mErrors: string[] = [];
  mPage.on("pageerror", (e) => mErrors.push(e.message));
  mPage.on("console", (msg) => { if (msg.type() === "error") mErrors.push(msg.text()); });

  await visit(mPage, web.origin + "/admin/workbench");
  const sidebar = mPage.locator("#studio-sidebar");
  await expect(sidebar).toBeHidden();

  await mPage.getByRole("button", { name: "打开工作台导航" }).click();
  await expect(sidebar).toBeVisible();
  await expect.poll(async () => sidebar.evaluate((el) => {
    const cs = getComputedStyle(el);
    const opacity = Number(cs.opacity);
    const tx = cs.transform === "none" ? 0 : new DOMMatrixReadOnly(cs.transform).m41;
    return opacity > 0.99 && Math.abs(tx) < 0.5;
  })).toBe(true);
  const mobileSidebarStyle = await sidebar.evaluate((el) => {
    const cs = getComputedStyle(el);
    const tx = cs.transform === "none" ? 0 : new DOMMatrixReadOnly(cs.transform).m41;
    return { transitionBehavior: cs.transitionBehavior, transform: cs.transform, tx };
  });
  assert.match(mobileSidebarStyle.transitionBehavior, /allow-discrete/);
  assert.ok(
    Math.abs(mobileSidebarStyle.tx) < 0.5,
    `expected settled mobile sidebar transform, got ${mobileSidebarStyle.transform}`,
  );

  // Close and immediately reopen mid-exit -> remains open cleanly
  await mPage.getByRole("button", { name: "关闭导航" }).click();
  await mPage.waitForTimeout(50);
  await mPage.getByRole("button", { name: "打开工作台导航" }).click();
  await expect(sidebar).toBeVisible();
  await mPage.keyboard.press("Escape");
  await expect(sidebar).toBeHidden();

  assert.deepEqual(mErrors, []);
  await mobileCtx.close();
});

test("CopyActionButton morphs Copy -> Check ✓ without width jump, handles rapid re-click, and preserves pure English output", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());

  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
    reducedMotion: "no-preference",
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

  await visit(page, web.origin + "/admin/studio/seo-geo?view=preflight");

  // Heading & refined copy check
  await expect(page.getByRole("heading", { name: "基于 CRM 历史结构的转化内容建议" })).toBeVisible();

  await expect(page.getByRole("heading", { name: "项目投标材料核对" })).toBeVisible();
  const checklistBtn = page.getByRole("button", { name: "复制英文投标与进场核对清单" });
  await expect(checklistBtn).toBeVisible();
  await expect(checklistBtn).toHaveAttribute("data-copy-state", "idle");

  const widthBefore = (await checklistBtn.boundingBox())!.width;
  await checklistBtn.click();
  await expect(checklistBtn).toHaveAttribute("data-copy-state", "copied");
  await expect(checklistBtn.getByText("已复制 ✓")).toBeVisible();
  const widthDuring = (await checklistBtn.boundingBox())!.width;
  assert.ok(Math.abs(widthDuring - widthBefore) < 1, `copy button width jumped: ${widthBefore} -> ${widthDuring}`);

  const copiedChecklist = await page.evaluate(() => navigator.clipboard.readText());
  assert.ok(copiedChecklist.length > 40, "checklist should copy substantial English content");
  assert.doesNotMatch(copiedChecklist, /[\u3400-\u9fff]|AIHOT|Unishine|Hemao/i);

  // Rapid re-click interruptibility: re-click at +700ms resets the 1500ms hold timer
  await page.waitForTimeout(700);
  await checklistBtn.click();
  await expect(checklistBtn).toHaveAttribute("data-copy-state", "copied");
  // Wait 1000ms (1700ms since first click, past original 1500ms expiry, but only 1000ms since second click)
  await page.waitForTimeout(1000);
  await expect(checklistBtn).toHaveAttribute("data-copy-state", "copied");
  // Wait remaining hold window -> cleanly returns to idle
  await expect(checklistBtn).toHaveAttribute("data-copy-state", "idle", { timeout: 2000 });

  // Verify RFI, llms.txt, CAD hook, JSON-LD, and AuditTable JSON-LD copy buttons
  for (const [btnName, statusText] of [
    ["复制英文 RFI 澄清块", "已复制英文 RFI 澄清块 ✓"],
    ["复制 llms.txt 词条", "已复制 llms.txt 词条 ✓"],
    ["复制英文 CAD 排布与荷载说明", "已复制英文 CAD 排布与荷载说明 ✓"],
    ["复制 JSON-LD", "已复制 JSON-LD ✓"],
    ["复制本稿 JSON-LD", "已复制本稿 JSON-LD ✓"],
  ] as const) {
    const btn = page.getByRole("button", { name: btnName });
    await btn.click();
    await expect(btn).toHaveAttribute("data-copy-state", "copied");
    await expect(page.getByText(statusText, { exact: true })).toBeVisible();
    const clip = await page.evaluate(() => navigator.clipboard.readText());
    assert.doesNotMatch(clip, /[\u3400-\u9fff]|AIHOT|Unishine|Hemao/i, `${btnName} leaked CJK or internal codename`);
  }

  assert.deepEqual(errors, []);
  await ctx.close();
});

test("/admin/sources 92-site catalog tabs, busy button width lock, max-3 Toaster, and /admin/studio/seo-geo view transitions + tabular-nums", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());

  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    permissions: ["clipboard-read", "clipboard-write"],
    reducedMotion: "no-preference",
  });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

  // 1. /admin/sources crawl -> 92-site catalog tab switch
  await visit(page, web.origin + "/admin/sources");
  const catalogTab = page.getByRole("tab", { name: /行业信源库与欧美招投标/ });
  await catalogTab.click();
  await expect(catalogTab).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".studio-view-enter").first()).toBeVisible();
  await expect(page.getByText("仅本地只读 · 零外联")).toBeVisible();

  // Verify busy Button locks width during async promote + promoted label removes question_id=null jargon
  const response = Promise.withResolvers<void>();
  promotion = response.promise;
  t.after(() => { response.resolve(); promotion = undefined; });
  const firstPromoteBtn = page.getByRole("button", { name: "转为本地候选选题" }).first();
  const promoteWidthBefore = (await firstPromoteBtn.boundingBox())!.width;
  await firstPromoteBtn.click();
  await expect(firstPromoteBtn).toHaveAttribute("data-busy", "true");
  const promoteWidthBusy = (await firstPromoteBtn.boundingBox())!.width;
  assert.ok(
    Math.abs(promoteWidthBusy - promoteWidthBefore) < 1,
    `busy button width jumped: ${promoteWidthBefore} -> ${promoteWidthBusy}`,
  );
  response.resolve();
  await expect(page.getByRole("link", { name: "已建本地候选 · 查看 →" })).toBeVisible();
  await expect(page.getByText("question_id=null")).toHaveCount(0);

  // Switch sub-tab from 欧美招投标与商业信源 -> 全部行业网站 -> back
  const allSitesBtn = page.getByRole("button", { name: /全部行业网站/ });
  await allSitesBtn.click();
  await expect(allSitesBtn).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText(/物料边界（BOM Guard）：/).first()).toBeVisible();

  const tendersBtn = page.getByRole("button", { name: /欧美招投标与商业信源/ });
  await tendersBtn.click();
  await expect(tendersBtn).toHaveAttribute("aria-pressed", "true");

  // Trigger 4 distinct inline copy actions rapidly -> verify CopyActionButton morph & max 3 stacked toasts with icon
  const copyLinkButtons = page.getByRole("button", { name: "复制链接" });
  const count = await copyLinkButtons.count();
  assert.ok(count >= 4, `expected at least 4 business source copy buttons, got ${count}`);
  for (let i = 0; i < 4; i++) {
    await copyLinkButtons.nth(i).click();
    await expect(copyLinkButtons.nth(i)).toHaveAttribute("data-copy-state", "copied");
  }
  const toasts = page.locator('[data-toast-item="true"]');
  await expect.poll(() => toasts.count()).toBeLessThanOrEqual(3);
  await expect(toasts.first().locator("svg")).toBeVisible();

  // 2. /admin/studio/seo-geo view transitions + tabular-nums KPI stability + NavigationProgress stays idle
  await visit(page, web.origin + "/admin/studio/seo-geo");
  const navBar = page.locator("[data-nav-progress]");
  await expect(navBar).toHaveAttribute("data-nav-progress", "idle");

  for (const [label, expectedText] of [
    ["上线前把关", "基于 CRM 历史结构的转化内容建议"],
    ["发布后回流", "AI 搜索引用（4 平台）"],
    ["导入数据与费用复盘", "全站费用与孤儿回执台账"],
    ["今天写什么", "GSC 实测冲刺词"],
  ] as const) {
    await page.getByRole("navigation", { name: "SEO 与 GEO 视图" }).getByRole("link", { name: label }).click();
    await expect(page.locator(".studio-view-enter")).toBeVisible();
    await expect(page.getByText(expectedText)).toBeVisible();
  }

  // Verify tabular-nums on funnel & Outcomes KPI counters
  const funnelTabular = await page.locator(".seo-funnel strong").first().evaluate((el) => getComputedStyle(el).fontVariantNumeric);
  assert.match(funnelTabular, /tabular-nums/);
  const outcomesNav = page.getByRole("navigation", { name: "SEO 与 GEO 视图" }).getByRole("link", { name: "发布后回流" });
  await outcomesNav.click();
  await expect(outcomesNav).toHaveAttribute("aria-current", "page");
  await expect(page.getByText("AI 搜索引用（4 平台）")).toBeVisible();
  const statTabular = await page.locator(".studio-view-enter .num").first().evaluate((el) => getComputedStyle(el).fontVariantNumeric);
  assert.match(statTabular, /tabular-nums/);
  await expect(page.getByText("已含 CAD 转化入口")).toBeVisible();

  assert.deepEqual(errors, []);
  await ctx.close();
});

test("Zero horizontal overflow and zero console/page errors across 320, 390, 768, 1440px × Light & Dark × prefers-reduced-motion: reduce", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());

  const routes = [
    "/admin/workbench",
    "/admin/sources?view=catalog",
    "/admin/studio/seo-geo?view=preflight",
    "/admin/studio/seo-geo?view=outcomes",
  ];

  for (const width of [320, 390, 768, 1440]) {
    const ctx = await browser.newContext({
      viewport: { width, height: 844 },
      colorScheme: "light",
      reducedMotion: "reduce",
    });
    const page = await ctx.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });

    for (const theme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: theme, reducedMotion: "reduce" });
      for (const route of routes) {
        await visit(page, web.origin + route);
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));
        assert.ok(
          overflow.scrollWidth <= overflow.innerWidth,
          `horizontal overflow on ${route} at ${width}px (${theme}): ${overflow.scrollWidth} > ${overflow.innerWidth}`,
        );
      }
    }

    assert.deepEqual(errors, [], `console/page errors at ${width}px: ${errors.join("; ")}`);
    await ctx.close();
  }
});

test('customer assets copy the selected notice, responsibility matrix and entered energy budget',async t=>{
  const browser=await launchBrowser();t.after(()=>browser.close());
  const context=await browser.newContext({viewport:{width:390,height:844},permissions:['clipboard-read','clipboard-write']});
  const page=await context.newPage();await visit(page,web.origin+'/admin/studio/seo-geo?view=preflight');
  await page.getByText('客户投标资料与运行成本',{exact:true}).click();
  const copy=async(label:string)=>{
    await page.getByRole('button',{name:label,exact:true}).click();
    return await page.evaluate(()=>navigator.clipboard.readText());
  };
  assert.match(await copy('复制英文机会卡'),/Oregon Convention Center.*Addendum 2/s);
  const initialMatrix = await copy('复制英文责任矩阵');
  assert.match(initialMatrix, /Oregon Convention Center.*Building load path.*locally licensed PE\/SE/s);
  await page.getByLabel('采购实例').selectOption('NA-EX-PAVCO');
  assert.match(await copy('复制英文机会卡'),/BC Place centre-hung/);
  const selectedMatrix = await copy('复制英文责任矩阵');
  assert.match(selectedMatrix, /BC Place centre-hung.*Manufacturer \| Integrator \/ installer \| Buyer \/ design owner/s);
  assert.match(selectedMatrix, /Award and scope.*Confirm the award record/s);
  assert.doesNotMatch(selectedMatrix, /Oregon Convention Center|PE\/SE/);
  for(const [label,value] of [['整屏满载 kW','12'],['白天运行 kW','7'],['调光后夜间 kW','3'],['白天小时/日','8'],['夜间小时/日','4']]){
    await page.getByRole('spinbutton',{name:label,exact:true}).fill(value);
  }
  assert.match(await copy('复制英文成本表'),/24820.00 kWh/);
});
