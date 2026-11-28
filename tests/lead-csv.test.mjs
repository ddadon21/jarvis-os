import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, leadFromCsvRow } from '../lib/lead-csv.ts';

const csv = 'Address,City,Lead Type,Owner / Estate,Personal Representative,First Read / Flags,Vetted?,Date Found\r\n' +
  '"1234 Placeholder Drive","Lawrenceville, GA 30043",Pre-foreclosure,"John ""JT"" Testperson",,"Notice of Sale Under Power published.\nSale: first Tuesday",FALSE,2026-11-28\r\n' +
  ',,Probate / estate,Harold T. Example,Jane Q. Example (Executrix),Notice to Debtors and Creditors,TRUE,2026-11-28\r\n';

test('CSV with quoted commas, doubled quotes and newlines', () => {
  const rows = parseCsv(csv);
  assert.equal(rows.length, 2);
  assert.equal(rows[0]['City'], 'Lawrenceville, GA 30043');
  assert.equal(rows[0]['Owner / Estate'], 'John "JT" Testperson');
  assert.match(rows[0]['First Read / Flags'], /\nSale: first Tuesday/);
});

test('leads keep facts and get a stable no-repeat key', () => {
  const [foreclosure, probate] = parseCsv(csv).map(leadFromCsvRow);
  assert.equal(foreclosure.key, '1234 placeholder drive lawrenceville, ga 30043');
  assert.equal(foreclosure.vetted, false);
  assert.equal(probate.address, '');
  assert.equal(probate.key, 'probate / estate:harold t. example');
  assert.equal(probate.vetted, true);
});
