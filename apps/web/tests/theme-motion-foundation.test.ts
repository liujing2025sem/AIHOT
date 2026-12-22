// Ticket 01: Theme & Motion Foundation (Unified Tokens + Global Admin Dark/Light Parity).
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { chromium, expect } from "@playwright/test";
import { FIXTURE_AT, fakeApi, feedItem, startWebServer, visit, type WebServer } from "./web-server.ts";

function parseBezier(value: string): number[] {
  const match = value.trim().match(/^cubic-bezier\(([^)]+)\)$/);
  assert.ok(match, `expected cubic-bezier(...), got: ${value}`);
  return match[1]!.split(",").map((n) => Number(n.trim()));
}

function parseMs(value: string): number {
  const raw = value.trim();
  if (raw.endsWith("ms")) return Math.round(Number(raw.slice(0, -2)));
  if (raw.endsWith("s")) return Math.round(Number(raw.slice(0, -1)) * 1000);
  if (raw === "0") return 0;
  throw new Error(`unexpected CSS time value: ${value}`);
}

async function launchBrowser() {
  try {
    return await chromium.launch();
  } catch {
    return await chromium.launch({ channel: "msedge" });
  }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
const originalMatchMedia = Object.getOwnPropertyDescriptor(globalThis, "matchMedia");
function restoreGlobals() {
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else Reflect.deleteProperty(globalThis, "window");
  if (originalMatchMedia) Object.defineProperty(globalThis, "matchMedia", originalMatchMedia);
  else Reflect.deleteProperty(globalThis, "matchMedia");
}
after(restoreGlobals);

let importSeq = 0;

test("motion.ts exports unified Apple tokens and guards missing window / matchMedia", async () => {
  try {
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "matchMedia");
    const motion: typeof import("../app/lib/motion.ts") = await import(`../app/lib/motion.ts?t1=${importSeq++}`);
    assert.deepEqual(motion.MOTION_EASE.press, [0.2, 0, 0, 1]);
    assert.deepEqual(motion.MOTION_EASE.control, [0.32, 0.72, 0, 1]);
    assert.deepEqual(motion.MOTION_EASE.exit, [0.4, 0, 1, 1]);
    assert.deepEqual(motion.MOTION_EASE.outQuart, [0.25, 1, 0.5, 1]);
    assert.deepEqual(motion.MOTION_DURATION_MS, { micro: 120, control: 200, surface: 260, route: 180 });
    assert.equal(motion.prefersReducedMotion(), false);
    assert.equal(motion.reducedMotion(), false);
    assert.equal(motion.motionDurationMs(200), 200);
    assert.equal(motion.scrollBehavior(), "smooth");
    assert.doesNotThrow(() => motion.subscribeReducedMotion(() => {})());

    // window exists without matchMedia
    Object.defineProperty(globalThis, "window", { configurable: true, value: {} });
    assert.equal(motion.prefersReducedMotion(), false);
    assert.doesNotThrow(() => motion.subscribeReducedMotion(() => {})());

    // live matchMedia change subscription
    let matches = false;
    const listeners = new Set<() => void>();
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        matchMedia: (query: string) => {
          assert.equal(query, "(prefers-reduced-motion: reduce)");
          return {
            get matches() { return matches; },
            addEventListener: (_type: string, cb: () => void) => listeners.add(cb),
            removeEventListener: (_type: string, cb: () => void) => listeners.delete(cb),
          };
        },
      },
    });
    let notified = 0;
    const stop = motion.subscribeReducedMotion(() => { notified += 1; });
    assert.equal(motion.prefersReducedMotion(), false);
    assert.equal(motion.motionDurationMs(260), 260);
    matches = true;
    for (const cb of listeners) cb();
    assert.equal(notified, 1);
    assert.equal(motion.prefersReducedMotion(), true);
    assert.equal(motion.reducedMotion(), true);
    assert.equal(motion.motionDurationMs(260), 0);
    assert.equal(motion.scrollBehavior(), "auto");
    stop();
    assert.equal(listeners.size, 0);
  } finally {
    restoreGlobals();
  }
});

test("local-state keeps in-tab theme preference when localStorage throws", async () => {
  try {
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        get localStorage() {
          throw new Error("SecurityError: storage disabled");
        },
      },
    });
    const state: typeof import("../app/lib/local-state.ts") = await import(`../app/lib/local-state.ts?t1=${importSeq++}`);
    assert.equal(state.KEYS.theme, "aihot-theme");
    assert.equal(state.getThemePreference(), null);
    assert.doesNotThrow(() => state.setThemePreference("dark"));
    assert.equal(state.getThemePreference(), "dark");
    assert.doesNotThrow(() => state.setThemePreference("light"));
    assert.equal(state.getThemePreference(), "light");
    assert.doesNotThrow(() => state.setThemePreference(null));
    assert.equal(state.getThemePreference(), null);
  } finally {
    restoreGlobals();
  }
});

let signedIn = true;
const fixtureMaterial = {
  id: "m-theme-1",
  title: "Outdoor LED cabinet thermal reference",
  url: "https://maker.example.test/m-theme-1",
  source_name: "Fixture Maker",
  published_at: "2026-11-20T08:00:00Z",
  publication_time: "2026-11-20",
  discovered_at: "2026-11-20T08:00:00Z",
  body_status: "ok",
  body_length: 640,
  last_extraction: null,
  analysis: { category: "displays-projects", item_type: "tutorial_explainer", reason_zh: "检查户外箱体散热与安装尺寸。" },
};
const fixtureDraft = {
  id: "draft-theme-1",
  title_zh: "户外广告牌安装尺寸指南",
  title_en: "Outdoor LED Billboard Sizing Guide",
  status: "in_review",
  version: 2,
  updated_at: "2026-11-24T08:00:00Z",
};

const api = fakeApi((url, res) => {
  if (url.pathname === "/api/auth/options") return { password: true, feishu: false, usernameRequired: false };
  if (url.pathname === "/api/admin/me") {
    if (!signedIn) {
      res.statusCode = 401;
      return { error: "unauthorized" };
    }
    return { name: "Operator", csrf: "fixture", dev: false };
  }
  if (url.pathname === "/api/admin/nav-counts") return {};
  if (url.pathname === "/api/admin/studio/review-metrics") return {};
  if (url.pathname === "/api/admin/studio/pitches") return { rows: [{ id: "pitch-1", title: "买家常问的户外亮度与安装条件？", version: 1, status: "ready", task_id: null }] };
  if (url.pathname === "/api/admin/studio") {
    return {
      rows: [fixtureMaterial],
      total: 1,
      page: 1,
      stats: { materials: 1, body_ready: 1 },
      sources: [],
      tasks: [],
      generation: { ready: false, reason: "模型总开关未开启" },
      drafts: [fixtureDraft],
    };
  }
  if (url.pathname === "/api/admin/studio/seo-geo") {
    return {
      view: "discover",
      demand: { recordCount: 4, roleCount: 2, groupCount: 2 },
      questions: { totalQuestions: 2, activeQuestions: 2, boundExistingUrlCount: 1, geoGapCount: 1 },
      recommendations: { pendingCount: 1, adoptedCount: 0, rejectedCount: 0, manualTotalCount: 1, weeklyLimit: 10, updateOpportunityCount: 1, updatesCompletedCount: 0, adoptionRate: null },
      drafts: { approvedCount: 1, draftCount: 0, inReviewCount: 1, wordpressShadowDeliveredCount: 0 },
      social: { totalCount: 0, linkedinCount: 0, facebookCount: 0, approvedCount: 0 },
      gscPanel: {
        totalRows: 1, strikingDistanceCount: 1, lowCtrHighImpressionCount: 1, latestPeriod: "2026-11",
        rows: [{
          id: "gsc-1", query: "outdoor led display cabinet size", lane: "outdoor_billboard", ownership: "own",
          page: "https://www.chipshow.com/guides/outdoor-led-size/", position: 6, impressions: 500, clicks: 12, ctr: 0.024,
          opportunityKind: "striking_distance", lowCtrHighImpression: true, period: "2026-11", matchedQuestionId: null, matchedRecommendationId: null,
        }],
      },
      semrushPanel: { totalRows: 0, competitorGapCount: 0, latestPeriod: null, lanes: [], rows: [] },
    };
  }
  if (url.pathname === "/api/site/topics") return { groups: [], topics: [] };
  if (url.pathname === "/api/site/hot") return { computedAt: FIXTURE_AT, windowHours: 48, entries: [] };
  if (url.pathname === "/api/site/timeline") {
    const item = feedItem({ id: "timeline-1", title: "Unified motion collapse fixture item", publishedAt: FIXTURE_AT, timelineAt: FIXTURE_AT });
    return {
      filters: { channel: "selected", category: null, tag: null },
      cards: [{ key: "timeline-1", anchorAt: FIXTURE_AT, item, group: null }],
      nextCursor: null,
      hot: null,
      dayCounts: { "2026-10-04": 1 },
    };
  }
});

let web: WebServer;
before(async () => {
  web = await startWebServer(api);
});
after(() => web.stop());

const contrastRatio = `((fg, bg) => {
  const lum = (color) => color.match(/[\\d.]+/g).slice(0, 3).map(Number).map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }).reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
})`;

test("CSS motion tokens, ThemeSwitch keyboard roving tabindex, system sync, reload parity and restricted storage", async (t) => {
  signedIn = true;
  const browser = await launchBrowser();
  t.after(() => browser.close());

  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "light", reducedMotion: "no-preference" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await visit(page, web.origin + "/admin/workbench");

  // 1. Unified Apple motion tokens exposed on :root
  const tokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      easePress: cs.getPropertyValue("--ease-press").trim(),
      easeControl: cs.getPropertyValue("--ease-control").trim(),
      easeExit: cs.getPropertyValue("--ease-exit").trim(),
      easeOutQuart: cs.getPropertyValue("--ease-out-quart").trim(),
      durMicro: cs.getPropertyValue("--dur-micro").trim(),
      durControl: cs.getPropertyValue("--dur-control").trim(),
      durSurface: cs.getPropertyValue("--dur-surface").trim(),
      durRoute: cs.getPropertyValue("--dur-route").trim(),
    };
  });
  assert.deepEqual(parseBezier(tokens.easePress), [0.2, 0, 0, 1]);
  assert.deepEqual(parseBezier(tokens.easeControl), [0.32, 0.72, 0, 1]);
  assert.deepEqual(parseBezier(tokens.easeExit), [0.4, 0, 1, 1]);
  assert.deepEqual(parseBezier(tokens.easeOutQuart), [0.25, 1, 0.5, 1]);
  assert.equal(parseMs(tokens.durMicro), 120);
  assert.equal(parseMs(tokens.durControl), 200);
  assert.equal(parseMs(tokens.durSurface), 260);
  assert.equal(parseMs(tokens.durRoute), 180);

  // Reduced motion collapses all semantic durations to 0ms
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reducedTokens = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return ["--dur-micro", "--dur-control", "--dur-surface", "--dur-route"].map((name) => cs.getPropertyValue(name).trim());
  });
  assert.deepEqual(reducedTokens.map(parseMs), [0, 0, 0, 0]);

  // 2. ThemeSwitch mounted in admin header with WAI-ARIA radiogroup + roving tabindex + arrow/Home/End keys
  const group = page.locator(".studio-header-tools").getByRole("radiogroup", { name: "外观" });
  await expect(group).toBeVisible();
  const darkRadio = group.getByRole("radio", { name: "深色" });
  const systemRadio = group.getByRole("radio", { name: "跟随系统" });
  const lightRadio = group.getByRole("radio", { name: "浅色" });

  await expect(systemRadio).toHaveAttribute("aria-checked", "true");
  await expect(systemRadio).toHaveAttribute("tabindex", "0");
  await expect(darkRadio).toHaveAttribute("tabindex", "-1");
  await expect(lightRadio).toHaveAttribute("tabindex", "-1");

  // Follow system live toggle (light -> dark -> light)
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  // Keyboard navigation: ArrowRight -> light, ArrowRight wraps -> dark, ArrowLeft wraps -> light, Home -> dark, End -> light
  await systemRadio.focus();
  await page.keyboard.press("ArrowRight");
  await expect(lightRadio).toBeFocused();
  await expect(lightRadio).toHaveAttribute("aria-checked", "true");
  await expect(lightRadio).toHaveAttribute("tabindex", "0");
  await expect(systemRadio).toHaveAttribute("tabindex", "-1");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  assert.equal(await page.evaluate(() => localStorage.getItem("aihot-theme")), "light");

  await page.keyboard.press("ArrowRight");
  await expect(darkRadio).toBeFocused();
  await expect(darkRadio).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  assert.equal(await page.evaluate(() => localStorage.getItem("aihot-theme")), "dark");

  await page.keyboard.press("ArrowLeft");
  await expect(lightRadio).toBeFocused();
  await expect(lightRadio).toHaveAttribute("aria-checked", "true");

  await page.keyboard.press("Home");
  await expect(darkRadio).toBeFocused();
  await expect(darkRadio).toHaveAttribute("aria-checked", "true");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");

  await page.keyboard.press("End");
  await expect(lightRadio).toBeFocused();
  await expect(lightRadio).toHaveAttribute("aria-checked", "true");

  // Choose Dark, reload and verify zero flash-of-white & single storage key
  await page.keyboard.press("Home");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const keysBeforeReload = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.toLowerCase().includes("theme")));
  assert.deepEqual(keysBeforeReload, ["aihot-theme"]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const darkSurface = await page.locator(".admin-workspace").evaluate((el) => {
    const cs = getComputedStyle(el);
    return { colorScheme: cs.colorScheme, bg: cs.backgroundColor, color: cs.color };
  });
  assert.equal(darkSurface.colorScheme, "dark");
  assert.equal(darkSurface.bg, "rgb(19, 25, 28)");

  // 3. SEO/GEO board inherits global dark theme WITHOUT any inline darkPalette <style> tag
  await visit(page, web.origin + "/admin/studio/seo-geo");
  const inlineDarkStyleCount = await page.locator("style").evaluateAll((nodes) =>
    nodes.filter((n) => (n.textContent ?? "").includes("seo-geo-board")).length,
  );
  assert.equal(inlineDarkStyleCount, 0, "inline darkPalette style hack must be removed from studio-seo-geo");
  const seoDarkBg = await page.locator(".admin-workspace").evaluate((el) => getComputedStyle(el).backgroundColor);
  assert.equal(seoDarkBg, "rgb(19, 25, 28)");

  // 4. Portal dialog (body:has(.admin-workspace) [role="dialog"]) matches dark and light themes
  await visit(page, web.origin + "/admin/studio");
  await page.getByRole("checkbox", { name: "选择 " + fixtureMaterial.title }).check();
  await page.getByRole("button", { name: "选稿设置" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const dialogDark = await dialog.evaluate((el, fn) => {
    const cs = getComputedStyle(el);
    const ratio = eval(fn)(cs.color, cs.backgroundColor);
    return { colorScheme: cs.colorScheme, bg: cs.backgroundColor, color: cs.color, ratio };
  }, contrastRatio);
  assert.equal(dialogDark.colorScheme, "dark");
  assert.equal(dialogDark.bg, "rgb(32, 42, 47)");
  assert.ok(dialogDark.ratio >= 10, `dark dialog contrast ${dialogDark.ratio}`);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // Switch to light and verify dialog switches cleanly to light surface
  await page.locator(".studio-header-tools").getByRole("radio", { name: "浅色" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "选稿设置" }).click();
  await expect(dialog).toBeVisible();
  const dialogLight = await dialog.evaluate((el, fn) => {
    const cs = getComputedStyle(el);
    const ratio = eval(fn)(cs.color, cs.backgroundColor);
    return { colorScheme: cs.colorScheme, bg: cs.backgroundColor, ratio };
  }, contrastRatio);
  assert.equal(dialogLight.colorScheme, "light");
  assert.equal(dialogLight.bg, "rgb(255, 255, 255)");
  assert.ok(dialogLight.ratio >= 12, `light dialog contrast ${dialogLight.ratio}`);
  await page.keyboard.press("Escape");

  // 5. Restricted localStorage in Chromium: boot script respects dark OS scheme & ThemeSwitch toggles without throwing
  const restricted = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", reducedMotion: "reduce" });
  await restricted.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("Storage disabled", "SecurityError");
      },
    });
  });
  const rPage = await restricted.newPage();
  const rErrors: string[] = [];
  rPage.on("pageerror", (e) => rErrors.push(e.stack ?? e.message));
  await visit(rPage, web.origin + "/admin/workbench");
  await expect(rPage.locator("html")).toHaveAttribute("data-theme", "dark");
  const rGroup = rPage.locator(".studio-header-tools").getByRole("radiogroup", { name: "外观" });
  await rGroup.getByRole("radio", { name: "浅色" }).click();
  await expect(rPage.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(rGroup.getByRole("radio", { name: "浅色" })).toHaveAttribute("aria-checked", "true");
  await rGroup.getByRole("radio", { name: "深色" }).click();
  await expect(rPage.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(rGroup.getByRole("radio", { name: "深色" })).toHaveAttribute("aria-checked", "true");
  assert.deepEqual(rErrors, []);
  await restricted.close();

  assert.deepEqual(errors, []);
  await context.close();
});

test("admin login page has full light/dark parity and no white input leaks in dark mode", async (t) => {
  signedIn = false;
  t.after(() => { signedIn = true; });
  const browser = await launchBrowser();
  t.after(() => browser.close());

  for (const theme of ["light", "dark"] as const) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: theme, reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await visit(page, web.origin + "/admin/login");
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    const metrics = await page.evaluate((fn) => {
      const root = document.querySelector(".workbench-login")!;
      const panel = document.querySelector(".workbench-login-panel")!;
      const input = document.querySelector(".workbench-login-input")!;
      const rootCs = getComputedStyle(root);
      const panelCs = getComputedStyle(panel);
      const inputCs = getComputedStyle(input);
      const ratio = eval(fn);
      return {
        overflow: document.documentElement.scrollWidth > window.innerWidth,
        colorScheme: rootCs.colorScheme,
        rootBg: rootCs.backgroundColor,
        panelBg: panelCs.backgroundColor,
        inputBg: inputCs.backgroundColor,
        panelContrast: ratio(panelCs.color, panelCs.backgroundColor),
        inputContrast: ratio(inputCs.color, inputCs.backgroundColor),
      };
    }, contrastRatio);
    assert.equal(metrics.overflow, false, `login overflow in ${theme}`);
    assert.equal(metrics.colorScheme, theme);
    assert.ok(metrics.panelContrast >= 10, `login panel contrast in ${theme}: ${metrics.panelContrast}`);
    assert.ok(metrics.inputContrast >= 10, `login input contrast in ${theme}: ${metrics.inputContrast}`);
    if (theme === "dark") {
      assert.notEqual(metrics.inputBg, "rgb(255, 255, 255)", "login input must not leak white background in dark mode");
      assert.equal(metrics.rootBg, "rgb(19, 25, 28)");
    } else {
      assert.equal(metrics.inputBg, "rgb(255, 255, 255)");
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("admin workbench maintains zero horizontal overflow and readable contrast across 320, 390, 768, 1440px in light & dark", async (t) => {
  signedIn = true;
  const browser = await launchBrowser();
  t.after(() => browser.close());

  for (const width of [320, 390, 768, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, colorScheme: "light", reducedMotion: "reduce" });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await visit(page, web.origin + "/admin/workbench");

    const group = page.locator(".studio-header-tools").getByRole("radiogroup", { name: "外观" });
    for (const [label, expectedTheme] of [["浅色", "light"], ["深色", "dark"]] as const) {
      await group.getByRole("radio", { name: label }).click();
      await expect(page.locator("html")).toHaveAttribute("data-theme", expectedTheme);
      const layout = await page.evaluate((fn) => {
        const ws = document.querySelector(".admin-workspace")!;
        const header = document.querySelector(".studio-header")!;
        const tools = document.querySelector(".studio-header-tools")!;
        const switcher = document.querySelector(".studio-theme-switch")!;
        const card = document.querySelector(".workbench-resume")!;
        const cardCs = getComputedStyle(card);
        const wsCs = getComputedStyle(ws);
        const ratio = eval(fn);
        return {
          overflow: document.documentElement.scrollWidth > window.innerWidth,
          toolsRight: tools.getBoundingClientRect().right,
          switcherRight: switcher.getBoundingClientRect().right,
          headerRight: header.getBoundingClientRect().right,
          innerWidth: window.innerWidth,
          colorScheme: wsCs.colorScheme,
          cardContrast: ratio(cardCs.color, cardCs.backgroundColor),
        };
      }, contrastRatio);
      assert.equal(layout.overflow, false, `horizontal overflow at ${width}px (${expectedTheme})`);
      assert.ok(layout.toolsRight <= layout.innerWidth + 1, `header tools clipped at ${width}px (${expectedTheme}): ${layout.toolsRight} > ${layout.innerWidth}`);
      assert.ok(layout.switcherRight <= layout.innerWidth + 1, `ThemeSwitch clipped at ${width}px (${expectedTheme})`);
      assert.equal(layout.colorScheme, expectedTheme);
      assert.ok(layout.cardContrast >= 10, `workbench card contrast at ${width}px (${expectedTheme}): ${layout.cardContrast}`);
    }
    assert.deepEqual(errors, []);
    await context.close();
  }
});

test("Presence / Collapse unmounts immediately under reduced motion and cancels stale timers on rapid reopen", async (t) => {
  const browser = await launchBrowser();
  t.after(() => browser.close());

  // Reduced motion: collapsing a day unmounts immediately without waiting on 260ms exit timeout
  const reducedCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
  const rPage = await reducedCtx.newPage();
  await visit(rPage, web.origin + "/");
  const rList = rPage.locator('section[aria-label="2026-10-04"] ol');
  await expect(rList).toBeVisible();
  const rToggle = rPage.locator('section[aria-label="2026-10-04"] button[aria-expanded]:visible').first();
  await expect(rToggle).toBeVisible();
  const collapseMs = await rPage.evaluate(async () => {
    const section = document.querySelector('section[aria-label="2026-10-04"]')!;
    const btn = [...section.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find((el) => el.offsetParent !== null)!;
    const start = performance.now();
    btn.click();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const elapsed = performance.now() - start;
    const stillMounted = section.querySelector("ol") !== null;
    const hasExitClass = section.querySelector(".anim-collapse-out") !== null;
    return { elapsed, stillMounted, hasExitClass };
  });
  assert.equal(collapseMs.stillMounted, false, "Collapse should unmount immediately under reduced motion");
  assert.equal(collapseMs.hasExitClass, false, "Collapse should not apply exit animation class under reduced motion");
  assert.ok(collapseMs.elapsed < 150, `reduced-motion unmount took ${collapseMs.elapsed}ms instead of resolving immediately`);
  await rToggle.click();
  await expect(rList).toBeVisible();
  await reducedCtx.close();

  // Normal motion: rapid close -> reopen cancels exit timer so element stays mounted
  const normalCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference" });
  const nPage = await normalCtx.newPage();
  await visit(nPage, web.origin + "/");
  const nList = nPage.locator('section[aria-label="2026-10-04"] ol');
  const nToggle = nPage.locator('section[aria-label="2026-10-04"] button[aria-expanded]:visible').first();
  await expect(nList).toBeVisible();
  await nToggle.click();
  await nPage.waitForTimeout(60);
  await nToggle.click();
  await nPage.waitForTimeout(320);
  await expect(nList).toBeVisible();
  await normalCtx.close();
});
