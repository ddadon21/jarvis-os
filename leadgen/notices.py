"""Parse Georgia county legal notices into lead records.

Works on the plain text of the weekly legal-notice PDFs (Gwinnett Daily Post
legals / gwinnettcourts.com). Facts only: every field comes straight from the
notice text, and anything not stated is left blank, never guessed.

Notice types handled:
  PROBATE      "Notice to Debtors and Creditors"  -> estate of a deceased owner
  FORECLOSURE  "Notice of Sale Under Power"       -> property going to auction
  TAX_SALE     tax sale / "right to redeem"        -> tax-delinquent property
"""

from __future__ import annotations

from dataclasses import dataclass, field
import re

HEADERS = {
    "PROBATE": re.compile(r"NOTICE\s+TO\s+DEBTORS\s+AND\s+CREDITORS", re.I),
    "FORECLOSURE": re.compile(r"NOTICE\s+OF\s+SALE\s+UNDER\s+POWER", re.I),
    "TAX_SALE": re.compile(r"(NOTICE\s+OF\s+)?(TAX\s+SALE|RIGHT\s+TO\s+REDEEM|FORECLOSURE\s+OF\s+(THE\s+)?RIGHT\s+TO\s+REDEEM)", re.I),
}

# "123 Main Street, Lawrenceville, GA 30043" / "Georgia 30043"
ADDRESS = re.compile(
    r"(\d{1,6}\s+[A-Za-z0-9 .'\-]{2,60}?"
    r"(?:Street|St|Road|Rd|Drive|Dr|Lane|Ln|Court|Ct|Way|Trail|Trl|Place|Pl|Circle|Cir|Avenue|Ave|Boulevard|Blvd|Parkway|Pkwy|Terrace|Ter|Highway|Hwy|Run|Point|Pt|Ridge|Cove|Crossing|Xing|Path|Bend|Walk|Loop|Square|Sq|Trace|Trce|Overlook)\.?"
    r"(?:\s*(?:SW|SE|NW|NE|N|S|E|W)\.?)?)"
    r",?\s+([A-Za-z .'\-]{2,40}?),?\s+(?:GA|Georgia)\.?,?\s+(\d{5})",
    re.I,
)
PROPERTY_PHRASE = re.compile(r"(?:known\s+as|property\s+address(?:\s+is)?|commonly\s+known\s+as|street\s+address)\s*[:\-]?\s*", re.I)
ESTATE = re.compile(r"estate\s+of\s+([A-Z][A-Za-z.'\- ]{2,80}?),?\s+(?:deceased|late\s+of)", re.I)
GRANTOR = re.compile(r"Security\s+Deed\s+(?:given|executed)\s+by\s+(.{3,160}?)\s+to\s", re.I | re.S)
SALE_DATE = re.compile(r"(first\s+Tuesday\s+in\s+[A-Z][a-z]+,?\s+\d{4}|on\s+[A-Z][a-z]+\s+\d{1,2},\s+\d{4})", re.I)
# Needs an explicit ID marker so "tract or parcel of land" is not read as an ID; the ID must contain a digit.
PARCEL = re.compile(r"(?:Parcel\s+(?:ID|No\.?|Number|#)|Tax\s+(?:Parcel\s+)?ID|Map\s*(?:&|and)\s*Parcel(?:\s+(?:ID|No\.?|Number))?)\s*[:#]?\s*(?=[A-Z0-9 \-]*\d)([A-Z0-9][A-Z0-9\-]*(?:\s[0-9][A-Z0-9\-]*)?)", re.I)
REPRESENTATIVE = re.compile(
    r"([A-Z][A-Za-z.'\- ]{2,60}),?\s+(?:as\s+)?(Executor|Executrix|Administrator|Administratrix|Personal\s+Representative)",
    re.I,
)


@dataclass
class Notice:
    kind: str
    text: str
    property_address: str = ""
    city: str = ""
    zip_code: str = ""
    owner_or_estate: str = ""
    representative: str = ""
    representative_address: str = ""
    sale_date: str = ""
    parcel: str = ""
    flags: list[str] = field(default_factory=list)

    def key(self) -> str:
        """Stable identity for the no-repeats memory."""
        if self.property_address:
            return normalize_address(self.property_address, self.zip_code)
        return f"{self.kind}:{self.owner_or_estate.lower()}".strip()


def normalize_address(street: str, zip_code: str = "") -> str:
    s = re.sub(r"[^a-z0-9 ]", " ", street.lower())
    for long, short in (("street", "st"), ("road", "rd"), ("drive", "dr"), ("lane", "ln"), ("court", "ct"),
                        ("trail", "trl"), ("place", "pl"), ("circle", "cir"), ("avenue", "ave"),
                        ("boulevard", "blvd"), ("parkway", "pkwy"), ("terrace", "ter"), ("trace", "trce")):
        s = re.sub(rf"\b{long}\b", short, s)
    s = re.sub(r"\(rental\)", "", s)
    return (" ".join(s.split()) + (" " + zip_code if zip_code else "")).strip()


def split_notices(text: str) -> list[tuple[str, str]]:
    """Cut the page text into (kind, body) chunks at each notice header."""
    marks: list[tuple[int, str]] = []
    for kind, pattern in HEADERS.items():
        for match in pattern.finditer(text):
            marks.append((match.start(), kind))
    marks.sort()
    # A tax-sale phrase inside a foreclosure/probate body is not a new notice.
    cleaned: list[tuple[int, str]] = []
    for pos, kind in marks:
        if cleaned and kind == "TAX_SALE" and pos - cleaned[-1][0] < 400 and cleaned[-1][1] != "TAX_SALE":
            continue
        cleaned.append((pos, kind))
    chunks = []
    for i, (pos, kind) in enumerate(cleaned):
        end = cleaned[i + 1][0] if i + 1 < len(cleaned) else len(text)
        chunks.append((kind, text[pos:end].strip()))
    return chunks


def _property_address(body: str) -> tuple[str, str, str]:
    # Prefer the address that follows "known as" / "property address".
    for phrase in PROPERTY_PHRASE.finditer(body):
        m = ADDRESS.match(body, phrase.end())
        if m:
            return _clean(m.group(1)), _clean(m.group(2)), m.group(3)
    return "", "", ""


def _clean(value: str) -> str:
    return " ".join(value.replace("\n", " ").split()).strip(" ,.")


def parse_notice(kind: str, body: str) -> Notice:
    flat = " ".join(body.split())
    notice = Notice(kind=kind, text=flat)
    notice.property_address, notice.city, notice.zip_code = _property_address(flat)
    parcel = PARCEL.search(flat)
    if parcel:
        notice.parcel = _clean(parcel.group(1))

    if kind == "PROBATE":
        estate = ESTATE.search(flat)
        if estate:
            notice.owner_or_estate = _clean(estate.group(1))
        rep = REPRESENTATIVE.search(flat)
        if rep:
            notice.representative = f"{_clean(rep.group(1))} ({_clean(rep.group(2)).title()})"
            after = ADDRESS.search(flat, rep.end())
            if after and after.start() - rep.end() < 120:
                notice.representative_address = f"{_clean(after.group(1))}, {_clean(after.group(2))}, GA {after.group(3)}"
        if not notice.property_address:
            notice.flags.append("Property address not in notice: look up the estate's property in county tax records.")
    elif kind == "FORECLOSURE":
        grantor = GRANTOR.search(flat)
        if grantor:
            notice.owner_or_estate = _clean(grantor.group(1))
        sale = SALE_DATE.search(flat)
        if sale:
            notice.sale_date = _clean(sale.group(1))
    else:
        sale = SALE_DATE.search(flat)
        if sale:
            notice.sale_date = _clean(sale.group(1))

    if not notice.property_address and kind != "PROBATE":
        notice.flags.append("Property address not found in notice text.")
    return notice


def parse_text(text: str) -> list[Notice]:
    return [parse_notice(kind, body) for kind, body in split_notices(text)]


def pdf_text(path: str) -> str:
    """Extract text from a PDF (needs: pip install pypdf)."""
    try:
        from pypdf import PdfReader
    except ImportError as error:  # pragma: no cover - depends on the PC
        raise SystemExit("PDF support needs pypdf. Run: python -m pip install pypdf") from error
    reader = PdfReader(path)
    return "\n".join(page.extract_text() or "" for page in reader.pages)
