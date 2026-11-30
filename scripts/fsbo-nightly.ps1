# JARVIS nightly FSBO enrichment (runs on Dwight's PC via Windows Task Scheduler, 4:40 AM).
# Agent Reach reads the newest lead tab's Zillow listings and fills phones / days / views / saves /
# descriptions straight into the master lead sheet, before the 7:27 AM cloud run grades and delivers it.
# Read-only toward everyone. Seller phones never go into git (leadgen/enrich is git-ignored).
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
$log = "leadgen\enrich\nightly.log"
"`n===== $(Get-Date -Format s) =====" | Out-File -Append -Encoding utf8 $log
git pull --ff-only 2>&1 | Out-File -Append -Encoding utf8 $log
# SHEET_TOOL is set by the one-time setup to this PC's Claude Docs connector name (see /mcp).
$sheetTool = $env:JARVIS_SHEET_TOOL
if (-not $sheetTool) { $sheetTool = "SET_ME" }
# Read and update only: the PC may fill cells, never create or delete sheets or docs.
$sheetRead = "$($sheetTool)__read"; $sheetUpdate = "$($sheetTool)__update"; $sheetGuide = "$($sheetTool)__guide"
claude -p "/fsbo-enrich newest tab: every lead whose Owner Phone, Days on Market, Views or Saves is TBD, blank or 'not confirmed' (max 25). Fill the master sheet directly. Report the table at the end." `
  --permission-mode acceptEdits `
  --allowedTools "Bash(agent-reach:*)" "Bash(agent-reach *)" "Read" "Write" "Edit" $sheetRead $sheetUpdate $sheetGuide 2>&1 |
  Out-File -Append -Encoding utf8 $log
"exit $LASTEXITCODE" | Out-File -Append -Encoding utf8 $log
