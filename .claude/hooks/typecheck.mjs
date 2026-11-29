#!/usr/bin/env node
// PostToolUse: after Claude edits a .ts/.tsx file, type-check the project (about 3 s).
// On errors, exit 2 so Claude sees them right away and fixes them.
import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";

let input = {};
try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { process.exit(0); }
const file = String(input.tool_input?.file_path ?? "");
if (!/\.(ts|tsx)$/.test(file) || /node_modules|\.next/.test(file)) process.exit(0);
try {
  execSync("npx tsc --noEmit -p .", { cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd(), stdio: "pipe", timeout: 110_000 });
  process.exit(0);
} catch (error) {
  const out = String(error.stdout ?? "") + String(error.stderr ?? "");
  if (!out.trim()) process.exit(0); // tsc missing/timeout: don't block work
  process.stderr.write("TypeScript errors after this edit:\n" + out.split("\n").filter(Boolean).slice(0, 25).join("\n") + "\n");
  process.exit(2);
}
