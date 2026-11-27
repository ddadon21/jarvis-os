"""Stacked-signal lead scoring (Dwight's rules for Annie's seller leads).

A property makes the list only with 3+ signals. Disqualifiers remove it no
matter how many signals it has. Each signal and reason is stated as a fact
taken from the input record; nothing is inferred from phone area codes.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
import re

MIN_SIGNALS = 3

# Large rental operators and their brands (auto-reject).
INSTITUTIONAL_OWNERS = (
    "invitation homes", "progress residential", "american homes 4 rent", "amh ", "tricon",
    "firstkey", "first key homes", "main street renewal", "amherst", "home partners of america",
    "vinebrook", "pathlight", "open house group", "sfr jv", "ih3 property", "ih4 property",
    "ih5 property", "ih6 property", "progress georgia", "fkh sfr", "cerberus", "darwin homes",
)
INSTITUTIONAL_LISTING_TEXT = (
    re.compile(r"benefit\s*(package|fee)", re.I),
    re.compile(r"resident\s+benefit", re.I),
    re.compile(r"#\s*plan\s*\d", re.I),
    re.compile(r"\$\s*1,?000\s+off\s+(your\s+)?first\s+month", re.I),
    re.compile(r"self[\s-]guided\s+tour", re.I),
    re.compile(r"built[\s-]to[\s-]rent", re.I),
)
AGENT_LISTED = re.compile(r"listed\s+by\s+(?!(the\s+)?(property\s+)?owner)|brokerage|realty|keller\s+williams|coldwell|re/?max|exp\s+realty", re.I)


@dataclass
class Property:
    address: str
    city: str = ""
    owner_name: str = ""
    mailing_address: str = ""
    mailing_state: str = ""
    last_sale_date: date | None = None
    probate: bool = False
    foreclosure: bool = False
    tax_delinquent: bool = False
    code_violations: bool = False
    expired_or_withdrawn_listing: bool = False
    rental_days_on_market: int | None = None
    listing_text: str = ""
    listing_agent: str = ""


@dataclass
class Score:
    signals: list[str] = field(default_factory=list)
    disqualifiers: list[str] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)

    @property
    def qualifies(self) -> bool:
        return not self.disqualifiers and len(self.signals) >= MIN_SIGNALS


def _same_address(a: str, b: str) -> bool:
    norm = lambda s: re.sub(r"[^a-z0-9]", "", s.lower().split(",")[0])
    return bool(a and b) and norm(a) == norm(b)


def years_between(start: date, end: date) -> float:
    return (end - start).days / 365.25


def score(p: Property, today: date | None = None) -> Score:
    today = today or date.today()
    s = Score()
    owner = f" {p.owner_name.lower()} "

    # --- disqualifiers -------------------------------------------------
    if any(name in owner for name in INSTITUTIONAL_OWNERS):
        s.disqualifiers.append(f"Owner of record '{p.owner_name}' is a large rental operator.")
    flags = [pat.pattern for pat in INSTITUTIONAL_LISTING_TEXT if pat.search(p.listing_text)]
    if len(flags) >= 2:
        s.disqualifiers.append("Listing text matches 2+ institutional-landlord patterns (fees/promos/self-guided/plan codes).")
    if p.listing_agent or AGENT_LISTED.search(p.listing_text):
        s.disqualifiers.append("Already listed with an agent/brokerage.")
    if p.last_sale_date and years_between(p.last_sale_date, today) < 2:
        s.disqualifiers.append(f"Bought {p.last_sale_date.isoformat()}, under 2 years ago (likely new investor/flipper).")

    # --- signals -------------------------------------------------------
    if p.last_sale_date and years_between(p.last_sale_date, today) >= 10:
        s.signals.append(f"Owned {int(years_between(p.last_sale_date, today))}+ years (last sale {p.last_sale_date.isoformat()}).")
    if p.mailing_address and not _same_address(p.mailing_address, p.address):
        s.signals.append("Absentee owner: tax mailing address differs from the property.")
    if p.mailing_state and p.mailing_state.strip().upper() not in ("GA", "GEORGIA"):
        s.signals.append(f"Out-of-state mailing address ({p.mailing_state.strip().upper()}) per tax record.")
    if p.probate:
        s.signals.append("Probate/estate filing.")
    if p.foreclosure:
        s.signals.append("Notice of Sale Under Power (foreclosure) published.")
    if p.tax_delinquent:
        s.signals.append("Tax delinquent.")
    if p.code_violations:
        s.signals.append("Code violations on record.")
    if p.expired_or_withdrawn_listing:
        s.signals.append("Expired/withdrawn MLS listing.")
    if p.rental_days_on_market is not None and p.rental_days_on_market >= 60:
        s.signals.append(f"Rental sitting {p.rental_days_on_market} days.")
    if re.search(r"\b(llc|l\.l\.c\.|inc|lp|corp)\b", owner) and not s.disqualifiers:
        # Not a reject on its own: small owners use LLCs too. Stated so Dwight can check.
        s.notes.append("Owner is a company (LLC/Inc); check whether it is tied to a large operator.")
    return s


def check_note(note: str) -> list[str]:
    """Enforce the note-writing rules. Returns the problems (empty = OK)."""
    problems = []
    if not note.strip():
        return ["Note is empty."]
    last = [line for line in note.strip().splitlines() if line.strip()][-1]
    if "Possible angle:" not in last:
        problems.append('Note must end with "Possible angle: ...".')
    if re.search(r"\bpitch\b", note, re.I):
        problems.append('Do not use the word "pitch".')
    if re.search(r"area\s+code", note, re.I):
        problems.append("No conclusions from phone area codes.")
    return problems
