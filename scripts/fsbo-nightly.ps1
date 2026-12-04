# JARVIS nightly FSBO enrichment (runs on Dwight's PC via Windows Task Scheduler, 4:40 AM).
# Agent Reach reads the newest lead tab's Zillow listings and fills phones / days / views / saves /
# descriptions straight into the master lead sheet, before the 7:27 AM cloud run grades and delivers it.
# Read-only toward everyone. Seller phones never go into git (leadgen/enrich is git-ignored).
# -Mode enrich (4:40 AM): fill phones/days/views/saves/descriptions for today's tab.
# -Mode qa     (6:30 AM): re-check that EVERY lead in today's tab is still listed (live), and enrich
#                         the replacement candidates the 5:47 cloud run added.
param([ValidateSet("enrich","qa")][string]$Mode = "enrich")
$ErrorActionPreference = "Continue"
Set-Location (Join-Path $PSScriptRoot "..")
$log = "leadgen\enrich\nightly.log"
"`n===== $(Get-Date -Format s) ($Mode) =====" | Out-File -Append -Encoding utf8 $log
# Scheduled lead work uses the checkout prepared by the release operator.
# SHEET_TOOL is set by the one-time setup to this PC's Claude Docs connector name (see /mcp).
$sheetTool = $env:JARVIS_SHEET_TOOL
if (-not $sheetTool) { $sheetTool = "SET_ME" }
# Read and update only: the PC may fill cells, never create or delete sheets or docs.
$sheetRead = "$($sheetTool)__read"; $sheetUpdate = "$($sheetTool)__update"; $sheetGuide = "$($sheetTool)__guide"
# "Today's tab" = the newest "<Mon D> Leads" tab dated today or earlier (New York time). The 5:47 cloud run
# also builds the NEXT weekday's tab, which is future-dated and must be skipped until its day.
$today = (Get-Date).ToString("MMM d", [Globalization.CultureInfo]::InvariantCulture)
$tab = "today's tab (the newest '<Mon D> Leads' tab dated $today or earlier; skip any tab dated after $today)"
$task = if ($Mode -eq "qa") {
  "/fsbo-enrich QA pass on $($tab): (1) re-read EVERY lead's Zillow listing and record whether it is still active (for sale / for rent), now agent-listed, pending, sold, rented or removed; write the result at the start of Notes as 'LISTING CHECK <date time>: <status>' and never delete rows. (2) Fill phones/days/views/saves/descriptions for rows marked 'REPLACEMENT CANDIDATE'. Fill the master sheet directly. Report the table at the end."
} else {
  "/fsbo-enrich $($tab): every lead whose Owner Phone, Days on Market, Views or Saves is TBD, blank or 'not confirmed' (max 25). Fill the master sheet directly. Report the table at the end."
}
"claude started $(Get-Date -Format s)" | Out-File -Append -Encoding utf8 $log
claude -p $task `
  --permission-mode acceptEdits `
  --allowedTools "Bash(agent-reach:*)" "Bash(agent-reach *)" "Read" "Write" "Edit" $sheetRead $sheetUpdate $sheetGuide 2>&1 |
  Out-File -Append -Encoding utf8 $log
"exit $LASTEXITCODE" | Out-File -Append -Encoding utf8 $log
