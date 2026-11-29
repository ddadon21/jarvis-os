// Screenshots every scene of the given JARVIS modes at desktop and iPhone sizes and reports
// horizontal overflow and page errors. Usage: node scripts/ui-check.mjs trading life finance
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");

const base = process.env.JARVIS_URL || "http://localhost:3100";
const modes = process.argv.slice(2).length ? process.argv.slice(2) : ["home", "trading", "life", "finance", "realestate"];
mkdirSync("ui-check", { recursive: true });
const browser = await chromium.launch();
let failures = 0;
for (const [size, opts] of [["desktop", { viewport: { width: 1440, height: 900 } }], ["phone", { ...devices["iPhone 15 Pro Max"] }]]) {
  for (const mode of modes) {
    const page = await browser.newPage(opts);
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem("jarvis-voice-enabled-v1", "false"));
    await page.goto(`${base}/home${mode === "home" ? "" : `?mode=${mode}`}`, { waitUntil: "networkidle" }).catch(() => {});
    await page.waitForTimeout(2500);
    const dots = await page.locator('nav[aria-label="Scenes"] button').count();
    for (let i = 0; i < Math.max(1, dots); i++) {
      if (dots) { await page.locator('nav[aria-label="Scenes"] button').nth(i).click(); await page.waitForTimeout(1100); await page.mouse.move(2, 2); }
      await page.screenshot({ path: `ui-check/${mode}-${size}-${i}.png` });
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (overflow > 0 || errors.length) failures += 1;
    console.log(`${mode} ${size}: ${dots || 1} scene(s), overflow ${overflow}, ${errors.length ? `ERRORS: ${errors.join(" | ")}` : "no page errors"}`);
    await page.close();
  }
}
await browser.close();
process.exit(failures ? 1 : 0);
