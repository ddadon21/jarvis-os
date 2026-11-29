import type { StoredLead } from "./jarvis-runtime";

/** Pure helpers for the Lead Generator CSV (no IO), shared by intake and tests. */

/** Minimal RFC 4180 CSV reader (quoted fields, doubled quotes, newlines in quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((value) => value.length)) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field.length || row.length) { row.push(field); if (row.some((value) => value.length)) rows.push(row); }
  const [header, ...body] = rows;
  if (!header) return [];
  return body.map((values) => Object.fromEntries(header.map((key, index) => [key.replace(/^﻿/, ""), values[index] ?? ""])));
}

export function leadFromCsvRow(row: Record<string, string>): StoredLead {
  const address = row["Address"] ?? "";
  const owner = row["Owner / Estate"] ?? "";
  const leadType = row["Lead Type"] ?? "";
  const key = (address ? `${address} ${row["City"] ?? ""}` : `${leadType}:${owner}`).toLowerCase().replace(/\s+/g, " ").trim();
  return {
    key,
    address,
    city: row["City"] ?? "",
    leadType,
    ownerOrEstate: owner,
    representative: row["Personal Representative"] ?? "",
    representativeAddress: row["Rep. Mailing Address"] ?? "",
    saleDate: row["Sale Date"] ?? "",
    parcel: row["Parcel"] ?? "",
    firstRead: row["First Read / Flags"] ?? "",
    source: row["Source"] ?? "",
    dateFound: row["Date Found"] ?? "",
    vetted: (row["Vetted?"] ?? "").toUpperCase() === "TRUE",
    listingLink: row["Listing Link"] ?? "",
    price: row["Price"] ?? "",
    beds: row["Beds"] ?? "",
    baths: row["Baths"] ?? "",
    sqft: row["Sqft"] ?? "",
    pricePerSqft: row["$/Sqft"] ?? "",
    area: row["Area / County"] ?? row["Area"] ?? "",
    repeat: row["Repeat?"] ?? "",
  };
}
