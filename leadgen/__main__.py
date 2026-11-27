"""Lead Generator command line.

  python -m leadgen notices <file.pdf | file.txt | https://...pdf> [...]
      Read Gwinnett legal notices, drop leads already found before, and write
      a CSV laid out like the "Candidates (to vet)" tab.

Run from the jarvis-os folder. Output goes to leadgen/out/, the no-repeats
memory to leadgen/data/seen.json (both stay on this PC, not in git).
"""

from __future__ import annotations

import argparse
import csv
from datetime import date
import json
from pathlib import Path
import sys
import urllib.request

from .notices import Notice, parse_text, pdf_text

HERE = Path(__file__).resolve().parent
DATA = HERE / "data"
OUT = HERE / "out"
SEEN = DATA / "seen.json"

COLUMNS = [
    # Same first columns as the "Candidates (to vet)" tab.
    "Address", "City", "Listing Link", "Price", "Beds", "Baths", "Sqft", "$/Sqft",
    "Area / County", "First Read / Flags", "Vetted?",
    # Extra facts from the notice.
    "Lead Type", "Owner / Estate", "Personal Representative", "Rep. Mailing Address",
    "Sale Date", "Parcel", "Source", "Date Found", "Repeat?",
]
LEAD_TYPE = {"PROBATE": "Probate / estate", "FORECLOSURE": "Pre-foreclosure", "TAX_SALE": "Tax sale / delinquent"}


def load_seen() -> dict[str, str]:
    try:
        return json.loads(SEEN.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def save_seen(seen: dict[str, str]) -> None:
    DATA.mkdir(parents=True, exist_ok=True)
    SEEN.write_text(json.dumps(seen, indent=1, sort_keys=True), encoding="utf-8")


def read_source(source: str) -> str:
    if source.lower().startswith(("http://", "https://")):
        DATA.mkdir(parents=True, exist_ok=True)
        target = DATA / "downloads" / Path(source.split("?")[0]).name
        target.parent.mkdir(parents=True, exist_ok=True)
        request = urllib.request.Request(source, headers={"User-Agent": "Mozilla/5.0 (JARVIS lead generator)"})
        with urllib.request.urlopen(request, timeout=60) as response:
            target.write_bytes(response.read())
        source = str(target)
    path = Path(source)
    if path.suffix.lower() == ".pdf":
        return pdf_text(str(path))
    return path.read_text(encoding="utf-8", errors="ignore")


def first_read(n: Notice) -> str:
    """Short, facts-only summary from the notice text."""
    parts = []
    if n.kind == "PROBATE":
        parts.append(f"Notice to Debtors and Creditors for the estate of {n.owner_or_estate or '(name not parsed)'}.")
        if n.representative:
            parts.append(f"Personal representative: {n.representative}.")
    elif n.kind == "FORECLOSURE":
        parts.append("Notice of Sale Under Power published.")
        if n.owner_or_estate:
            parts.append(f"Security deed given by {n.owner_or_estate}.")
        if n.sale_date:
            parts.append(f"Sale: {n.sale_date}.")
    else:
        parts.append("Tax sale / right-to-redeem notice.")
        if n.sale_date:
            parts.append(f"Date: {n.sale_date}.")
    parts.extend(n.flags)
    return " ".join(parts)


def row(n: Notice, today: str, source: str, repeat_of: str | None) -> dict[str, str]:
    return {
        "Address": n.property_address,
        "City": f"{n.city}, GA {n.zip_code}".strip(", ") if n.city else "",
        "Listing Link": "",
        "Price": "",
        "Beds": "", "Baths": "", "Sqft": "", "$/Sqft": "",
        "Area / County": "Gwinnett",
        "First Read / Flags": first_read(n),
        "Vetted?": "FALSE",
        "Lead Type": LEAD_TYPE[n.kind],
        "Owner / Estate": n.owner_or_estate,
        "Personal Representative": n.representative,
        "Rep. Mailing Address": n.representative_address,
        "Sale Date": n.sale_date,
        "Parcel": n.parcel,
        "Source": f"Gwinnett legal notice ({Path(source).name})",
        "Date Found": today,
        "Repeat?": f"REPEAT (first found {repeat_of})" if repeat_of else "",
    }


def cmd_notices(args: argparse.Namespace) -> int:
    today = date.today().isoformat()
    seen = load_seen()
    rows: list[dict[str, str]] = []
    skipped = 0
    for source in args.sources:
        try:
            text = read_source(source)
        except Exception as error:  # report and keep going with the other files
            print(f"  could not read {source}: {error}", file=sys.stderr)
            continue
        notices = parse_text(text)
        print(f"  {source}: {len(notices)} notice(s)")
        for n in notices:
            key = n.key()
            repeat_of = seen.get(key)
            if repeat_of and not args.include_repeats:
                skipped += 1
                continue
            rows.append(row(n, today, source, repeat_of))
            seen.setdefault(key, today)

    OUT.mkdir(parents=True, exist_ok=True)
    out = Path(args.out) if args.out else OUT / f"notices-{today}.csv"
    with out.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=COLUMNS)
        writer.writeheader()
        writer.writerows(rows)
    if not args.dry_run:
        save_seen(seen)

    by_type: dict[str, int] = {}
    for r in rows:
        by_type[r["Lead Type"]] = by_type.get(r["Lead Type"], 0) + 1
    print(f"\n{len(rows)} new lead(s) -> {out}")
    for kind, count in sorted(by_type.items()):
        print(f"  {kind}: {count}")
    if skipped:
        print(f"  {skipped} already found before (skipped; use --include-repeats to list them flagged)")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m leadgen", description="JARVIS Lead Generator")
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("notices", help="Turn legal-notice PDFs/text into leads.")
    p.add_argument("sources", nargs="+", help="PDF or .txt files, or https:// links to PDFs.")
    p.add_argument("--out", help="CSV path (default leadgen/out/notices-<date>.csv).")
    p.add_argument("--include-repeats", action="store_true", help="List leads found before, flagged REPEAT.")
    p.add_argument("--dry-run", action="store_true", help="Do not update the no-repeats memory.")
    p.set_defaults(func=cmd_notices)
    args = parser.parse_args(argv)
    return args.func(args)


if __name__ == "__main__":
    raise SystemExit(main())
