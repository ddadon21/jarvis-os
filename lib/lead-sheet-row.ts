/** Pure: maps a row of a nightly lead tab (Annie's Google Sheet) to a lead, by header name. */
import type { StoredLead } from "./jarvis-runtime";

const blank = (v?: string) => {
  const t = (v ?? "").trim();
  return /^(tbd|n\/a|-|—)$/i.test(t) || /^tbd\b/i.test(t) ? "" : t;
};
const truthy = (v?: string) => /^(true|yes|y|x|✓|checked)$/i.test((v ?? "").trim());

/** Maps one sheet row to a lead using the tab's own header names. */
export function leadFromSheetRow(headers: string[], row: string[], tab: string): StoredLead | null {
  const get = (...names: string[]) => {
    for (const name of names) {
      const i = headers.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
      if (i >= 0 && row[i] != null && String(row[i]).trim() !== "") return String(row[i]).trim();
    }
    return "";
  };
  const address = get("Address");
  if (!address) return null;
  const city = get("City");
  return {
    key: `${address} ${city}`.toLowerCase().replace(/\s+/g, " ").trim(),
    address, city,
    leadType: get("Lead Type") || "Nightly lead",
    ownerOrEstate: get("Owner", "Owner / Estate", "Owner Name"),
    representative: get("Personal Representative"),
    representativeAddress: get("Rep. Mailing Address", "Owner Mailing Address", "Mailing Address"),
    saleDate: get("Sale Date"),
    parcel: get("Parcel"),
    firstRead: "",
    source: get("Source") || "Nightly run",
    dateFound: get("Date Found"),
    vetted: false,
    listingLink: get("Listing Link"),
    price: get("Price"),
    beds: get("Beds"), baths: get("Baths"), sqft: get("Sqft"), pricePerSqft: get("$/Sqft"),
    area: get("Area / County", "Area", "Community"),
    repeat: /repeat of/i.test(get("Notes", "Angle")) ? (get("Notes", "Angle").match(/repeat of [^.;]+/i)?.[0] ?? "REPEAT") : "",
    origin: "NIGHTLY",
    tab,
    phone: blank(get("Owner Phone", "Phone")),
    dncChecked: truthy(get("DNC Checked")),
    status: get("Status"),
    notes: blank(get("Notes", "Angle")),
    comps: blank(get("Comps (recent sales)", "Comps")),
    daysOnMarket: blank(get("Days on Market")),
    yearBuilt: get("Year Built"),
    views: get("Views"), saves: get("Saves"),
    contacted: truthy(get("Contacted")),
    callResult: get("Call Result"),
    callNotes: get("Call Notes"),
  };
}

