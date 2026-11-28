# Lead Generator (v1)

## Inside JARVIS (automatic)
Drop the week's Gwinnett legal-notice PDF (or .txt) into `leadgen\inbox`. On the next
15-minute cycle (or RUN TEAM NOW) the Lead Generator agent reads it with this worker,
saves the new leads in JARVIS, writes the Candidates-tab CSV to `leadgen\out`, and moves the
file to `leadgen\inbox\processed`. List leads with:
```
python scripts\start_jarvis_local.py --leads
```
Files in the inbox are never committed to git.

Plain-code workers for Annie's Gwinnett seller leads. No AI model needed.

## Setup (once)
```
python -m pip install -r leadgen/requirements.txt
```

## Turn legal notices into leads
Download the week's legal-notice PDF(s) (Gwinnett Daily Post legals / gwinnettcourts.com,
published Wednesdays), then from the `jarvis-os` folder:
```
python -m leadgen notices "C:\Users\dwigh\Downloads\legals.pdf"
```
- Finds probate ("Notice to Debtors and Creditors"), foreclosure ("Notice of Sale Under
  Power") and tax-sale notices.
- Writes `leadgen\out\notices-<date>.csv` with the same first columns as the
  "Candidates (to vet)" tab, plus estate, personal representative, sale date and parcel.
- Remembers every lead in `leadgen\data\seen.json` and skips repeats next time
  (`--include-repeats` lists them flagged instead).
- Facts only: if a notice doesn't state something (probate notices usually don't
  give the property address), the row says so instead of guessing.

## Scoring rules (`leadgen/scoring.py`)
3+ stacked signals to make the list: owned 10+ years, absentee owner, out-of-state
mailing address (tax record), probate, foreclosure notice, tax delinquent, code
violations, expired/withdrawn MLS listing, rental sitting 60+ days.
Rejected regardless: large rental operators, 2+ institutional listing patterns,
already listed with an agent, bought under 2 years ago.

## Tests
```
python -m unittest discover -s leadgen/tests -t .
```
