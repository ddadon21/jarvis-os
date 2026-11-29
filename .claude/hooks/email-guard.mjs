#!/usr/bin/env node
// PreToolUse guard: Claude may only SEND email to Dwight himself or his ntfy phone address.
// Drafts are always allowed (Dwight sends them). Anything else is blocked (exit 2).
import { readFileSync } from "node:fs";

const ALLOWED = new Set(["dwight21johnson@gmail.com", "ntfy-jarvis-dlee-39466@ntfy.sh"]);
let input = {};
try { input = JSON.parse(readFileSync(0, "utf8") || "{}"); } catch { /* fall through: block below */ }
const tool = String(input.tool_name ?? "");
const args = input.tool_input ?? {};

function block(reason) {
  process.stderr.write(`Blocked by the JARVIS email guard: ${reason} Create a Gmail DRAFT instead; Dwight sends it himself.\n`);
  process.exit(2);
}
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((a) => String(a).trim().toLowerCase().replace(/^.*<([^>]+)>.*$/, "$1"));

if (/send_message$/.test(tool) && args.draftId) block("sending a saved draft is Dwight's job.");
if (/reply$/.test(tool) && args.replyAll) block("reply-all can reach people other than Dwight.");
const recipients = [...list(args.to), ...list(args.cc), ...list(args.bcc)];
if (!recipients.length) block("the recipients can't be checked (none listed).");
const outside = recipients.filter((r) => !ALLOWED.has(r));
if (outside.length) block(`not allowed to email ${outside.join(", ")}.`);
process.exit(0);
