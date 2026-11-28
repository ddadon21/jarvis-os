import {
  enqueueDesktopCommand,
  getDesktopCommandResult,
  type LocalAgentDesktopAction,
} from "../../../../lib/trading-device-link";

import { requestIsOwner } from "../../../../lib/owner-auth";
import { recordApproval } from "../../../../lib/approvals";

export const runtime = "nodejs";

function bearer(request: Request) {
  const auth = request.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
}

const ACTIONS: LocalAgentDesktopAction[] = [
  "GET_CONTEXT",
  "SCREEN_CAPTURE",
  "OPEN_APP",
  "FOCUS_WINDOW",
  "OPEN_PATH",
  "OPEN_URI",
  "CLIPBOARD_READ",
  "CLIPBOARD_WRITE",
  "UI_CLICK_TEXT",
  "UI_TYPE_TEXT",
  "BROWSER_READ_PAGE",
  "BROWSER_NAVIGATE",
  "BROWSER_SEARCH",
  "BROWSER_BACK",
  "RUN_CODING_AGENT",
  "RUN_APPROVED_COMMAND",
];

const READ_ONLY = new Set<LocalAgentDesktopAction>(["GET_CONTEXT", "SCREEN_CAPTURE", "CLIPBOARD_READ", "BROWSER_READ_PAGE"]);

export async function POST(request: Request) {
  if (!requestIsOwner(request)) return Response.json({ ok: false, error: "Owner login required." }, { status: 401 });
  // A paired browser sends its controller token; any other owner session (e.g. Dwight's phone)
  // controls the Local Agent that is currently online.
  const controllerToken = bearer(request) || null;

  const body = await request.json().catch(() => null) as {
    action?: LocalAgentDesktopAction;
    target?: string | null;
    text?: string | null;
    args?: string[];
    userAuthorized?: boolean;
  } | null;

  if (!body?.action || !ACTIONS.includes(body.action)) {
    return Response.json({ ok: false, error: "Invalid desktop action." }, { status: 400 });
  }

  const userAuthorized = body.userAuthorized === true;
  if (!READ_ONLY.has(body.action) && !userAuthorized) {
    return Response.json({
      ok: false,
      error: "This desktop action requires explicit user authorization.",
      requiresApproval: true,
    }, { status: 409 });
  }

  const command = await enqueueDesktopCommand(controllerToken, {
    action: body.action,
    target: body.target,
    text: body.text,
    args: body.args,
    authorization: READ_ONLY.has(body.action) ? "READ_ONLY" : "USER_AUTHORIZED",
  });

  if (!command) {
    return Response.json({ ok: false, error: "Local Agent is not paired or command is invalid." }, { status: 401 });
  }

  if (!READ_ONLY.has(body.action)) {
    // Audit trail: the verified owner session approved this specific action.
    await recordApproval({ subjectType: "DESKTOP_ACTION", subjectId: command.id, decision: "APPROVED", reason: `${body.action} ${String(body.target ?? "").slice(0, 120)}` });
  }

  return Response.json({ ok: true, command }, {
    headers: { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  const controllerToken = bearer(request) || null;
  if (!controllerToken && !requestIsOwner(request)) return Response.json({ ok: false, error: "Unauthorized" }, { status: 401 });

  const id = new URL(request.url).searchParams.get("id");
  const state = await getDesktopCommandResult(controllerToken, id);
  if (!state) return Response.json({ ok: false, error: "Local Agent is not paired." }, { status: 401 });

  return Response.json({ ok: true, ...state }, {
    headers: { "Cache-Control": "no-store" },
  });
}
