"""Start JARVIS locally on Windows (or another desktop) without a Vercel deployment.

This launcher does not replace Next.js with Python. JARVIS remains a Node/Next.js
application. Python is only the local operator that checks prerequisites and
starts the app plus Workflow SDK observability.
"""

from __future__ import annotations

import argparse
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import json
import time
import urllib.error
import urllib.request
import webbrowser

ROOT = Path(__file__).resolve().parents[1]
ENV_FILE = ROOT / ".env.local"


def command(name: str) -> str | None:
    if os.name == "nt":
        return shutil.which(name + ".cmd") or shutil.which(name + ".exe") or shutil.which(name)
    return shutil.which(name)


def read_env(path: Path) -> dict[str, str]:
    if not path.exists():
        return {}
    values: dict[str, str] = {}
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        value = value.strip().strip('"').strip("'")
        if key.strip() and value:
            values[key.strip()] = value
    return values


def read_env_keys(path: Path) -> set[str]:
    return set(read_env(path))


HEALTH_URL = "http://localhost:3000/api/system/local-health"
HEALTH_ROWS = (
    ("app", "APP"),
    ("database", "DATABASE"),
    ("aiModel", "AI MODEL"),
    ("workflow", "WORKFLOW ENGINE"),
    ("localAgent", "LOCAL AGENT / OBSERVER"),
    ("claudeCode", "CLAUDE CODE"),
)


def auth_header(request: urllib.request.Request, env: dict[str, str]) -> None:
    # When owner login is on, an automation secret from .env.local authorizes the launcher.
    for name in ("JARVIS_WORKFORCE_SECRET", "CRON_SECRET", "JARVIS_EVENT_SECRET"):
        if len(env.get(name, "")) >= 16:
            request.add_header("Authorization", "Bearer " + env[name])
            return


def post_workforce(env: dict[str, str], body: dict, timeout: int = 180) -> dict:
    request = urllib.request.Request(
        "http://localhost:3000/api/workforce",
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        try:
            return json.loads(error.read().decode("utf-8"))
        except ValueError:
            return {"ok": False, "error": f"HTTP {error.code}"}


def resume_loop(env: dict[str, str]) -> None:
    """A fresh server has no running 24/7 loop. If the switch is on, start it again."""
    request = urllib.request.Request(
        "http://localhost:3000/api/workforce/always-on",
        data=json.dumps({"action": "RESUME"}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            result = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        if error.code == 401:
            print("\n24/7 loop: could not resume (owner login is on; add CRON_SECRET to .env.local).")
        else:
            print(f"\n24/7 loop: resume failed (HTTP {error.code}). Press START 24/7 on the Workforce page.")
        return
    except (urllib.error.URLError, OSError, ValueError) as error:
        print("\n24/7 loop: resume failed:", error)
        return
    if result.get("resumed"):
        print("\n24/7 loop: was on before the restart, resumed automatically.")
        time.sleep(5)  # let the first cycle land before the status board


def test_ai(env: dict[str, str]) -> int:
    """Make one tiny real call to each AI provider (a fraction of a cent)."""
    print("\nAI PROVIDER TEST")
    print("-" * 64)
    request = urllib.request.Request("http://localhost:3000/api/intelligence/health")
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, ValueError) as error:
        print("JARVIS is not answering (start it first):", error)
        return 1
    for p in result.get("providers", []):
        if not p.get("configured"):
            state = "NO KEY"
        else:
            state = "WORKING" if p.get("ok") else "FAILED"
        extra = f"{p.get('latencyMs')} ms" if p.get("ok") else (p.get("error") or "")
        print(f"  {p.get('provider', '?'):<10} {state:<8} model {p.get('model')}  {extra}")
    print("\nIf a model shows 'not found', the model name is wrong: set JARVIS_CLAUDE_MODEL / JARVIS_GPT_MODEL in .env.local.")
    return 0 if result.get("ok") else 1


def show_work(env: dict[str, str]) -> int:
    """List the latest workforce tasks as JARVIS has them saved (use after a restart)."""
    request = urllib.request.Request("http://localhost:3000/api/workforce")
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            state = json.loads(response.read().decode("utf-8")).get("workforce") or {}
    except (urllib.error.URLError, OSError, ValueError) as error:
        print("JARVIS is not answering (start it first):", error)
        return 1
    tasks = sorted(state.get("tasks") or [], key=lambda t: t.get("updatedAt", ""), reverse=True)
    print("\nRECENT WORK (as saved)")
    print("-" * 64)
    if not tasks:
        print("  No tasks saved yet.")
        return 1
    for t in tasks[:8]:
        proof = (t.get("verification") or {}).get("state", "-")
        print(f"  {t.get('updatedAt', '')[:19]}  {t.get('assignedTo', ''):<17} {t.get('status', ''):<17} {proof:<9} {t.get('title', '')[:60]}")
    return 0


def test_handoff(env: dict[str, str]) -> int:
    """Supervisor hands work to the Trading Observer; the Trading Observer does it."""
    print("\nHANDOFF TEST: Supervisor -> Trading Observer")
    print("-" * 64)
    if fetch_health(env) is None:
        print("JARVIS is not running. Start it first: python scripts\\start_jarvis_local.py")
        return 1
    created = post_workforce(env, {
        "action": "ADD_TASK",
        "title": ("Run the infrastructure check, then use propose_task to hand the Trading Observer a task: "
                  "summarize the last 30 days of journaled trade statistics. Do not do the trading part yourself."),
        "assignedTo": "SUPERVISOR",
        "domain": "CORE",
        "priority": "HIGH",
    }, timeout=60)
    parent = created.get("task")
    if not parent:
        print("Could not create the task:", created.get("error", created))
        return 1
    print("1) Supervisor working (up to ~90 s)...")
    parent = post_workforce(env, {"action": "RUN_TASK", "taskId": parent["id"]}).get("task") or {}
    links = [e for e in parent.get("evidence", []) if e.startswith("handoff:")]
    print("   Supervisor:", parent.get("status"), "|", (parent.get("result") or "")[:160].replace("\n", " "))
    if not links:
        print("\nRESULT: NOT PASSED - the Supervisor did not hand anything off this time (the AI chose not to).")
        return 1
    _, child_id, to_agent, child_status = links[0].split(":", 3)
    print(f"   Handed to {to_agent} -> task {child_id[:8]} ({child_status})")
    if child_status != "QUEUED":
        print("\nRESULT: NOT PASSED - the handed-off task is", child_status, "(see the Workforce page).")
        return 1
    print("2) Trading Observer working on the handoff (up to ~90 s)...")
    child = post_workforce(env, {"action": "RUN_TASK", "taskId": child_id}).get("task") or {}
    handoff = child.get("handoff") or {}
    evidence = child.get("evidence") or []
    tools = [e.split(":", 1)[1] for e in evidence if e.startswith("tool:")]
    model = next((e.split(":", 1)[1] for e in evidence if e.startswith("model:")), None)
    print("   From:", handoff.get("fromAgent"), "| Why:", handoff.get("why"))
    print("   Expected output:", handoff.get("expectedOutput"))
    print("   Status:", child.get("status"), "| model:", model, "| tools:", ", ".join(tools) or "none")
    print("   Report:", (child.get("result") or "")[:400].replace("\n", " "))
    passed = child.get("status") == "DONE" and bool(model) and bool(tools) and handoff.get("fromAgent") == "SUPERVISOR"
    print("\nRESULT:", "PASS - one agent handed real work to another, which did it with real tools." if passed else "NOT PASSED - see above.")
    return 0 if passed else 1


def show_leads(env: dict[str, str]) -> int:
    """Newest seller leads the Lead Generator has imported."""
    request = urllib.request.Request("http://localhost:3000/api/leads?limit=25")
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            data = json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, OSError, ValueError) as error:
        print("JARVIS is not answering (start it first):", error)
        return 1
    print(f"\nLEADS ({data.get('total', 0)} on file, newest first)")
    print("-" * 64)
    for lead in data.get("leads", []):
        where = lead.get("address") or "(address not in notice)"
        print(f"  {lead.get('dateFound', ''):<10}  {lead.get('leadType', ''):<20}  {where}, {lead.get('city', '')}")
        if lead.get("ownerOrEstate"):
            print(f"              owner/estate: {lead['ownerOrEstate']}" + (f" | rep: {lead['representative']}" if lead.get("representative") else ""))
    print(f"\nDrop new legal-notice PDFs into: {data.get('inbox')}")
    print("The next 15-minute cycle imports them (or press RUN TEAM NOW).")
    return 0


def test_notify(env: dict[str, str], channels: list[str] | None) -> int:
    """Send a test notification through every configured channel (or the ones named)."""
    print("\nNOTIFICATION TEST")
    print("-" * 64)
    request = urllib.request.Request(
        "http://localhost:3000/api/notify",
        data=json.dumps({"action": "TEST", **({"channels": channels} if channels else {})}).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=90) as response:
            result = json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        print("Failed:", error.code, error.read().decode("utf-8", "ignore")[:300])
        return 1
    except (urllib.error.URLError, OSError, ValueError) as error:
        print("JARVIS is not answering (start it first):", error)
        return 1
    outcomes = (result.get("record") or {}).get("outcomes") or []
    if not outcomes:
        print("  No channel is configured yet. Add NTFY_TOPIC (and Twilio for texts/calls) to .env.local.")
        return 1
    for item in outcomes:
        print(f"  {item.get('channel', ''):<6} {'OK' if item.get('ok') else 'FAILED':<7} {item.get('detail', '')}")
    return 0 if result.get("ok") else 1


def test_agent(env: dict[str, str]) -> int:
    """Give the Supervisor one real job and show model, tool use, evidence and verification."""
    print("\nAGENT TEST: Supervisor -> infrastructure health report")
    print("-" * 64)
    if fetch_health(env) is None:
        print("JARVIS is not running. Start it first: python scripts\\start_jarvis_local.py")
        return 1
    created = post_workforce(env, {
        "action": "ADD_TASK",
        "title": "Inspect JARVIS infrastructure and produce a verified health report",
        "assignedTo": "SUPERVISOR",
        "domain": "CORE",
        "priority": "HIGH",
    }, timeout=60)
    task = created.get("task")
    if not task:
        print("Could not create the task:", created.get("error", created))
        return 1
    print("Task created:", task["id"])
    print("Running (the AI decides which tools to use; up to ~90 s)...")
    ran = post_workforce(env, {"action": "RUN_TASK", "taskId": task["id"]})
    task = ran.get("task")
    if not task:
        print("Run failed:", ran.get("error", ran))
        return 1
    evidence = task.get("evidence") or []
    model = next((e.split(":", 1)[1] for e in evidence if e.startswith("model:")), None)
    tools = [e.split(":", 1)[1] for e in evidence if e.startswith("tool:")]
    verification = task.get("verification") or {}
    print("Status:      ", task.get("status"))
    print("AI model:    ", model or "none (no model answered)")
    print("Tools used:  ", ", ".join(tools) or "none")
    print("Verification:", verification.get("state", "none"), "-", verification.get("rationale", ""))
    print("\nAgent's report:\n ", (task.get("result") or "").replace("\n", "\n  "))
    passed = task.get("status") == "DONE" and bool(model) and bool(tools) and verification.get("state") == "VERIFIED"
    print("\nRESULT:", "PASS - real model, real tool, independently verified." if passed else "NOT PASSED - see the lines above.")
    return 0 if passed else 1


def fetch_health(env: dict[str, str]) -> dict | None:
    request = urllib.request.Request(HEALTH_URL)
    auth_header(request, env)
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.loads(response.read().decode("utf-8"))
    except urllib.error.HTTPError as error:
        if error.code == 401:
            return {"_auth": True}
        return None
    except (urllib.error.URLError, OSError, ValueError):
        return None


def wait_for_health(env: dict[str, str], timeout_s: int = 150) -> dict | None:
    deadline = time.time() + timeout_s
    print("\nWaiting for JARVIS to answer", end="", flush=True)
    while time.time() < deadline:
        health = fetch_health(env)
        if health is not None:
            print()
            return health
        print(".", end="", flush=True)
        time.sleep(3)
    print()
    return None


def print_health(health: dict | None) -> None:
    print("\nJARVIS STATUS")
    print("-" * 64)
    if health is None:
        print("  APP                     OFFLINE  no answer from localhost:3000.")
        print("  Check the JARVIS APP window for a red error.")
        return
    if health.get("_auth"):
        print("  APP                     ONLINE   but owner login blocks the status check.")
        print("  Add CRON_SECRET (16+ characters) to .env.local to see the full status here.")
        return
    for key, label in HEALTH_ROWS:
        row = health.get(key) or {}
        state = row.get("state", "UNKNOWN")
        print(f"  {label:<23} {state:<8} {row.get('detail', '')}")


def run_checked(args: list[str]) -> None:
    print(">", " ".join(args))
    subprocess.run(args, cwd=ROOT, check=True)


BUILD_STAMP = ROOT / ".next" / "jarvis-build-stamp"
PRODUCTION_BRANCH = "claude/vibrant-turing-xl9x8l"
RELEASE_TAG = re.compile(r"release/web-\d{4}\.\d{2}\.\d{2}-[1-9]\d*")


def git_output(*args: str) -> str:
    return subprocess.run(
        [command("git") or "git", "--no-optional-locks", *args], cwd=ROOT,
        capture_output=True, text=True, encoding="utf-8", check=True, timeout=15,
    ).stdout


def checked_out_release(requested_tag: str | None, dev: bool) -> tuple[str, str | None]:
    """Inspect local refs only. The operator selects and checks out an approved release."""
    commit = git_output("rev-parse", "--verify", "HEAD^{commit}").strip()
    branch = git_output("branch", "--show-current").strip()
    if branch != PRODUCTION_BRANCH and branch and requested_tag is None:
        return commit, None
    if dev:
        raise ValueError("Use a separate development branch for --dev.")
    tags = [tag for tag in git_output("tag", "--points-at", commit).splitlines() if RELEASE_TAG.fullmatch(tag)]
    if requested_tag is None and branch == PRODUCTION_BRANCH and len(tags) == 1:
        requested_tag = tags[0]
    if requested_tag is None:
        raise ValueError("Select the approved local release with --release release/web-YYYY.MM.DD-N.")
    if not RELEASE_TAG.fullmatch(requested_tag):
        raise ValueError("Expected a release tag in the form release/web-YYYY.MM.DD-N.")
    if requested_tag not in tags:
        raise ValueError(f"HEAD {commit[:12]} does not match local tag {requested_tag}. Select the approved checkout first.")
    changes = git_output("status", "--porcelain=v1", "-z", "--untracked-files=all")
    if any(change not in {" M package-lock.json", "M  package-lock.json", "MM package-lock.json"}
           for change in changes.split("\0") if change):
        raise ValueError("The release checkout contains local changes beyond the existing package-lock.json edit.")
    return commit, requested_tag


def build_fingerprint(env: dict[str, str]) -> str:
    """What the production build depends on: the code version, local edits, and
    NEXT_PUBLIC_* settings (Next.js bakes those into the build)."""
    parts = []
    for args in (("rev-parse", "HEAD"), ("status", "--porcelain"), ("diff", "--binary", "HEAD", "--")):
        parts.append(git_output(*args))
    parts.extend(f"{k}={v}" for k, v in sorted(env.items()) if k.startswith("NEXT_PUBLIC_"))
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def ensure_build(env: dict[str, str], force: bool) -> bool:
    fingerprint = build_fingerprint(env)
    if not force and BUILD_STAMP.exists() and BUILD_STAMP.read_text(encoding="utf-8").strip() == fingerprint:
        print("\nBuild is up to date.")
        return True
    print("\nBuilding the fast (production) version of JARVIS. This takes 1-3 minutes")
    print("after each code update, then pages load quickly...")
    try:
        run_checked([command("npm"), "run", "build"])
    except (subprocess.CalledProcessError, OSError):
        print("\nBuild failed. Fix the error above, or start the slow development mode with --dev.")
        return False
    BUILD_STAMP.write_text(fingerprint, encoding="utf-8")
    return True


def start_window(title: str, command_text: str) -> subprocess.Popen:
    if os.name == "nt":
        return subprocess.Popen(
            f'start "{title}" cmd /k {command_text}',
            cwd=ROOT,
            shell=True,
        )
    return subprocess.Popen(command_text, cwd=ROOT, shell=True)


def stop_running_jarvis(env: dict[str, str]) -> None:
    """Close the named Windows launcher windows without touching other servers."""
    if os.name != "nt":
        return
    for title in ("JARVIS APP*", "JARVIS WORKFLOWS*"):
        subprocess.run(["taskkill", "/FI", f"WINDOWTITLE eq {title}", "/T", "/F"], capture_output=True, check=False)
    for _ in range(20):
        if fetch_health(env) is None:
            return
        time.sleep(1)


def main() -> int:
    parser = argparse.ArgumentParser(description="Start JARVIS local development.")
    parser.add_argument("--install", action="store_true", help="Run npm install even if node_modules exists.")
    parser.add_argument("--dev", action="store_true", help="Development mode (live code reload, much slower).")
    parser.add_argument("--rebuild", action="store_true", help="Rebuild the production version even if nothing changed.")
    parser.add_argument("--no-update", action="store_true", help=argparse.SUPPRESS)  # Older shortcuts still work.
    parser.add_argument("--release", metavar="TAG", help="Require the checked-out commit to match this approved local release tag.")
    parser.add_argument("--check-release", action="store_true", help="Check the local checkout and release tag without starting anything.")
    parser.add_argument("--restart", action="store_true", help="Stop the running JARVIS first, then start it again (loads new code).")
    parser.add_argument("--no-workflow-ui", action="store_true", help="Do not launch the Workflow inspector.")
    parser.add_argument("--no-browser", action="store_true", help="Do not open JARVIS Core automatically.")
    parser.add_argument("--status", action="store_true", help="Only print the status of an already running JARVIS.")
    parser.add_argument("--work", action="store_true", help="List the latest saved workforce tasks.")
    parser.add_argument("--test-ai", action="store_true", help="Make one tiny real call to each AI provider.")
    parser.add_argument("--test-notify", nargs="*", metavar="CHANNEL", help="Send a test notification (push, email, sms, call).")
    parser.add_argument("--leads", action="store_true", help="List the newest seller leads.")
    parser.add_argument("--test-handoff", action="store_true", help="Supervisor hands a task to the Trading Observer, which runs it.")
    parser.add_argument("--test-agent", action="store_true", help="Run one real Supervisor task against a running JARVIS.")
    args = parser.parse_args()

    if args.work:
        return show_work(read_env(ENV_FILE))

    if args.test_ai:
        return test_ai(read_env(ENV_FILE))

    if args.test_notify is not None:
        return test_notify(read_env(ENV_FILE), args.test_notify or None)

    if args.leads:
        return show_leads(read_env(ENV_FILE))

    if args.test_handoff:
        return test_handoff(read_env(ENV_FILE))

    if args.test_agent:
        return test_agent(read_env(ENV_FILE))

    if args.status:
        print_health(fetch_health(read_env(ENV_FILE)))
        return 0

    print("\nJARVIS LOCAL OPERATOR")
    print("=" * 64)
    print("Repo:", ROOT)

    try:
        commit, release = checked_out_release(args.release, args.dev)
    except (ValueError, OSError, subprocess.SubprocessError) as error:
        print("\nRelease check failed:", error)
        return 2
    print("Source commit:", commit)
    if release:
        print("Release tag:", release)
    if args.check_release:
        return 0

    missing = [name for name in ("git", "node", "npm") if not command(name)]
    if missing:
        print("\nMissing required command(s):", ", ".join(missing))
        print("Install Git and Node.js, reopen Command Prompt, then run this again.")
        return 2

    for name, version_args in (
        ("git", [command("git"), "--version"]),
        ("node", [command("node"), "--version"]),
        ("npm", [command("npm"), "--version"]),
    ):
        try:
            result = subprocess.run(version_args, cwd=ROOT, capture_output=True, text=True, check=False)
            print(f"{name:>6}: {(result.stdout or result.stderr).strip()}")
        except Exception:
            pass

    if not ENV_FILE.exists():
        print("\n.env.local is missing.")
        print("Create it before expecting the AI workforce to execute model-backed tasks:")
        print("  copy .env.example .env.local")
        print("  notepad .env.local")
    else:
        keys = read_env_keys(ENV_FILE)
        model_ready = "ANTHROPIC_API_KEY" in keys or "OPENAI_API_KEY" in keys
        supabase_ready = all(
            key in keys
            for key in ("NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY")
        )
        env_values = read_env(ENV_FILE)
        for name in ("NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"):
            url = env_values.get(name, "")
            if "/rest/" in url or (url and not url.rstrip("/").endswith(".supabase.co")):
                print(f"\nWARNING: {name} should be only https://<project>.supabase.co")
                print(f"  It is currently: {url}")
                print("  Remove anything after .supabase.co (for example /rest/v1/) in .env.local.")
        print("\nEnvironment:")
        print("  model provider:", "READY" if model_ready else "MISSING ANTHROPIC_API_KEY / OPENAI_API_KEY (plain-code checks still run)")
        print("  durable Supabase:", "READY" if supabase_ready else "INCOMPLETE (local app can run, durable state may not)")

    env = read_env(ENV_FILE)
    health = fetch_health(env)
    if health is not None and not args.restart:
        print("\nJARVIS is already running on localhost:3000.")
        print("The checkout above identifies files on disk only. This invocation did not start a server.")
        restart = f" --release {release}" if release else ""
        print(f"To restart it: python scripts\\start_jarvis_local.py{restart} --restart")
        print_health(health)
        if not args.no_browser:
            webbrowser.open("http://localhost:3000/home")
        return 0
    if health is not None:
        print("\nRestart requested. Stopping the running JARVIS...")
        stop_running_jarvis(env)
        if fetch_health(env) is not None:
            print("JARVIS is still running. Stop it through its own terminal or service manager, then start this release.")
            return 4

    if args.install or not (ROOT / "node_modules").exists():
        print("\nInstalling locked Node dependencies...")
        try:
            run_checked([command("npm"), "ci"])
        except (subprocess.CalledProcessError, OSError):
            print("npm ci failed. Resolve the dependency mismatch before starting JARVIS.")
            return 3

    if args.dev:
        print("\nStarting JARVIS in development mode (slow; for editing code)...")
        start_window("JARVIS APP", "npm run dev")
    else:
        if not ensure_build(env, args.rebuild):
            return 4
        print("\nStarting JARVIS...")
        start_window("JARVIS APP", "npm run start")

    if not args.no_workflow_ui:
        time.sleep(1)
        start_window("JARVIS WORKFLOWS", "npx workflow web")

    health = wait_for_health(read_env(ENV_FILE))
    if health is not None and not health.get("_auth"):
        resume_loop(read_env(ENV_FILE))
        health = fetch_health(read_env(ENV_FILE)) or health
    print_health(health)

    if not args.no_browser and health is not None:
        webbrowser.open("http://localhost:3000/home")

    print("\nStarted.")
    print("  Home:        http://localhost:3000/home")
    print("  Workforce:   http://localhost:3000/workforce")
    print("\nKeep the JARVIS APP terminal open. Local 24/7 only runs while the PC")
    print("is awake and the local server is running. Workflow inspector shows")
    print("the actual durable-loop runs/steps instead of relying on the visual floor.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
