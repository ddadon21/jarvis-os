const { test, expect } = require("@playwright/test");
const { mkdirSync } = require("node:fs");

const viewports = [
  { name: "small-phone", width: 320, height: 700 },
  { name: "iphone-se", width: 375, height: 667 },
  { name: "iphone-regular", width: 390, height: 844 },
  { name: "iphone-large", width: 430, height: 932 },
  { name: "android-large", width: 480, height: 900 },
  { name: "small-tablet", width: 768, height: 1024 },
  { name: "ipad-portrait", width: 820, height: 1180 },
  { name: "ipad-landscape", width: 1024, height: 768 },
  { name: "small-laptop", width: 1280, height: 800 },
  { name: "laptop", width: 1440, height: 900 },
  { name: "monitor", width: 1920, height: 1080 },
];

test.beforeAll(() => mkdirSync("test-results/screenshots", { recursive: true }));

const modes = [
  { label: "TRADING", query: "trading" },
  { label: "FINANCES", query: "finance" },
  { label: "REAL ESTATE", query: "realestate" },
  { label: "LIFE", query: "life" },
  { label: "HOME", query: null },
];

for (const size of viewports) {
  test(size.name + ": all mode navigation and layout", async ({ browser }) => {
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
      deviceScaleFactor: size.width <= 480 ? 2 : 1,
      isMobile: size.width <= 480,
      hasTouch: size.width <= 900,
    });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.addInitScript(() => localStorage.setItem("jarvis-voice-enabled-v1", "false"));
      await page.goto("/home", { waitUntil: "domcontentloaded" });
      const switcher = page.getByRole("button", { name: /^JARVIS(?: (?:TRADING|FINANCE|REAL ESTATE|LIFE))?$/ });
      const menu = page.getByRole("menu");
      const sceneNavigation = page.getByRole("navigation", { name: "Scenes" });

      for (const mode of modes) {
        await switcher.click();
        await expect(menu.getByRole("menuitem")).toHaveCount(modes.length);
        await menu.getByRole("menuitem", { name: mode.label, exact: true }).click();
        await expect(menu).toBeHidden();
        await expect(page).toHaveURL(mode.query ? `/home?mode=${mode.query}` : "/home");
        if (mode.query === "finance") {
          await expect(sceneNavigation.or(page.getByLabel("Finance passcode", { exact: true }))).toBeVisible();
        } else if (mode.query) {
          await expect(sceneNavigation).toBeVisible();
        } else {
          await expect(sceneNavigation).toBeHidden();
        }
        if (mode.query === "realestate") {
          await expect(sceneNavigation.getByRole("button", { name: "OVERVIEW", exact: true })).toHaveAttribute("aria-current", "true");
          await page.screenshot({ path: `test-results/screenshots/${size.name}-real-estate.png` });
        }
        const overflow = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - window.innerWidth);
        expect(overflow, `${mode.label} causes horizontal overflow at ${size.width}px`).toBeLessThanOrEqual(4);
      }
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
  });
}

test("opening the workforce with cached operator intent leaves the server schedule off", async ({ page }) => {
  const writes = [];
  await page.addInitScript(() => localStorage.setItem("jarvis-workforce-operator-intent-v1", "ACTIVE"));
  await page.route("**/api/workforce**", async (route) => {
    if (route.request().method() === "POST") writes.push(route.request().url());
    await route.fulfill({ json: {
      workforce: { autonomy: { enabled: false }, agents: [], tasks: [] },
      servedAt: Date.now(),
      executions: [],
    } });
  });
  await page.goto("/workforce");
  await expect(page.getByRole("button", { name: "START 24/7", exact: true })).toBeEnabled();
  expect(writes).toEqual([]);
});
