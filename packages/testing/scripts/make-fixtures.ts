// Writes the import fixtures in packages/testing/fixtures (task 4.1). Deterministic: a fixed
// random seed and fixed dates, so the rows are the same on every run (the .xlsx zips may differ
// byte for byte, their contents don't). Run with `pnpm --filter @leadline/testing fixtures`.
// The row counts here are documented in fixtures/README.md and checked by the parser tests.

import { faker } from "@faker-js/faker";
import ExcelJS from "exceljs";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");
const FIXED_DATE = new Date("2026-12-01T00:00:00Z");
const DAY = 86_400_000;

const CITIES = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar"];
const SOURCES = ["Website", "Referral", "Trade show", "Cold call", "Facebook"];
const HEADERS = [
  "First name",
  "Last name",
  "Company",
  "Email",
  "Phone",
  "City",
  "Source",
  "Created",
];

interface Person {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  /** National significant number, e.g. 3001234567. */
  mobile: string;
  city: string;
  source: string;
  created: Date;
}

/**
 * Person number `i` of a file. Mobiles are `3<prefix digit><8 digits>`: the 8 digits are a
 * scrambled `i` (7919 shares no factor with 10^8), so no two people in a file share a phone.
 */
function person(i: number, prefix: "0" | "1" | "2" | "3"): Person {
  const firstName = faker.person.firstName();
  const lastName = faker.person.lastName();
  const company = faker.company.name();
  return {
    firstName,
    lastName,
    company,
    // The index keeps every email unique, so duplicates in the files are only the deliberate ones.
    email: `${firstName}.${lastName}.${String(i)}@${faker.internet.domainWord()}.pk`.toLowerCase(),
    mobile: `3${prefix}${String((i * 7919) % 100_000_000).padStart(8, "0")}`,
    city: faker.helpers.arrayElement(CITIES),
    source: faker.helpers.arrayElement(SOURCES),
    created: new Date(FIXED_DATE.getTime() - faker.number.int({ min: 0, max: 365 }) * DAY),
  };
}

const iso = (d: Date) => d.toISOString().slice(0, 10);

/** RFC 4180 quoting: only when needed. */
function csvCell(value: string): string {
  return /[",\r\n]/.test(value) || value !== value.trim()
    ? `"${value.replaceAll('"', '""')}"`
    : value;
}
const csvLine = (cells: string[]) => cells.map(csvCell).join(",");

function cleanRow(p: Person): string[] {
  return [
    p.firstName,
    p.lastName,
    p.company,
    p.email,
    `+92${p.mobile}`,
    p.city,
    p.source,
    iso(p.created),
  ];
}

// --- Messy variations ------------------------------------------------------------------------

const PHONE_STYLES = [
  (m: string) => `0${m.slice(0, 3)} ${m.slice(3)}`, // 0300 1234567
  (m: string) => `+92 ${m.slice(0, 3)} ${m.slice(3)}`, // +92 300 1234567
  (m: string) => `92-${m.slice(0, 3)}-${m.slice(3)}`, // 92-300-1234567
  (m: string) => `(0${m.slice(0, 3)}) ${m.slice(3, 6)}-${m.slice(6)}`, // (0300) 123-4567
  (m: string) => m, // 3001234567
  (m: string) => `0092${m}`, // 00923001234567
];
const DATE_STYLES = [
  (d: Date) => iso(d), // 2026-11-03
  (d: Date) =>
    `${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}/${String(d.getUTCFullYear())}`, // 03/11/2026
  (d: Date) =>
    d.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }), // 3 Nov 2026
  (d: Date) =>
    d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "2-digit",
      timeZone: "UTC",
    }), // Nov 3, 26
];
const pickStyle = <T>(styles: readonly T[], i: number): T => styles[i % styles.length] as T;

interface MessyRow {
  firstName: string;
  lastName: string;
  company: string;
  email: string;
  phone: string;
  city: string;
  /** The date as typed in the sheet, in one of several formats. */
  created: string;
  /** The same date, for sheets that store real date cells. */
  createdDate: Date;
  notes: string;
}

/**
 * 110 people plus 10 rows that repeat one of them (same phone in another format, or the same
 * email in other case), with odd phones, padded and upper-case emails, and mixed dates. Three
 * rows have a phone that isn't valid and two have no phone or email at all.
 */
function messyRows(): MessyRow[] {
  const people = Array.from({ length: 110 }, (_, i) => person(i, "2"));
  const INVALID_PHONE = new Set([20, 40, 60]);
  const UNREACHABLE = new Set([30, 50]);
  const rows: MessyRow[] = people.map((p, i) => ({
    firstName: i % 9 === 0 ? `  ${p.firstName}` : p.firstName,
    lastName: i % 11 === 0 ? p.lastName.toUpperCase() : p.lastName,
    company: p.company,
    email: UNREACHABLE.has(i) ? "" : i % 7 === 0 ? ` ${p.email.toUpperCase()} ` : p.email,
    // Rows 20, 40 and 60 have a phone that isn't valid; rows 30 and 50 have no phone or email.
    phone: UNREACHABLE.has(i)
      ? ""
      : INVALID_PHONE.has(i)
        ? faker.helpers.arrayElement(["12345", "n/a", "0300-12"])
        : pickStyle(PHONE_STYLES, i)(p.mobile),
    city: i % 13 === 0 ? p.city.toLowerCase() : p.city,
    created: pickStyle(DATE_STYLES, i)(p.created),
    createdDate: p.created,
    notes: i % 10 === 0 ? `Asked about pricing, "urgent", call after 4pm` : "",
  }));
  // 10 duplicates of people 1..10: alternately the same phone written differently, or the same
  // email in other case.
  people.slice(1, 11).forEach((p, j) => {
    const k = j + 1;
    rows.push({
      firstName: p.firstName,
      lastName: p.lastName,
      company: k % 2 ? p.company : "",
      email: k % 2 ? "" : p.email.toUpperCase(),
      phone: k % 2 ? pickStyle(PHONE_STYLES, k + 1)(p.mobile) : "",
      city: p.city,
      created: iso(p.created),
      createdDate: p.created,
      notes: "Duplicate from the trade show list",
    });
  });
  return rows;
}

// --- Files -----------------------------------------------------------------------------------

function writeCsv(name: string, lines: string[], eol = "\n", bom = false) {
  writeFileSync(join(OUT, name), (bom ? "﻿" : "") + lines.join(eol) + eol);
}

function newWorkbook() {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Leadline fixtures";
  workbook.created = FIXED_DATE;
  workbook.modified = FIXED_DATE;
  return workbook;
}

async function main() {
  mkdirSync(OUT, { recursive: true });

  // clean-leads.csv: 200 rows, header on line 1, ISO dates, E.164 phones.
  faker.seed(41);
  writeCsv("clean-leads.csv", [
    csvLine(HEADERS),
    ...Array.from({ length: 200 }, (_, i) => csvLine(cleanRow(person(i, "0")))),
  ]);

  // messy-leads.csv: BOM, CRLF, blank lines, quoted commas and quotes, padded cells.
  faker.seed(42);
  const messy = messyRows();
  const messyHeader = [
    "First Name ",
    "LAST NAME",
    "Company",
    "E-mail",
    "Mobile #",
    "City",
    "Date added",
    "Notes",
  ];
  const csvRows = messy.map((r) =>
    csvLine([r.firstName, r.lastName, r.company, r.email, r.phone, r.city, r.created, r.notes]),
  );
  // Blank lines after rows 15, 45 and 90, and two at the end.
  for (const at of [90, 45, 15]) csvRows.splice(at, 0, "");
  csvRows.push(",,,,,,,", "");
  writeCsv("messy-leads.csv", [csvLine(messyHeader), ...csvRows], "\r\n", true);

  // messy-leads.xlsx: the same 120 rows under a title and a two-row merged header, with blank
  // rows, real date cells mixed with text dates, and phones stored as numbers.
  faker.seed(42);
  const messyX = messyRows();
  {
    const workbook = newWorkbook();
    const sheet = workbook.addWorksheet("Leads Dec");
    sheet.addRow(["Northwind lead sheet: December"]);
    sheet.mergeCells("A1:H1");
    sheet.addRow([]);
    sheet.addRow(["Name", "", "Contact", "", "Company", "City", "Date added", "Notes"]);
    sheet.addRow(["First", "Last", "Email", "Phone", "", "", "", ""]);
    sheet.mergeCells("A3:B3");
    sheet.mergeCells("C3:D3");
    for (const col of ["E", "F", "G", "H"]) sheet.mergeCells(`${col}3:${col}4`);
    messyX.forEach((r, i) => {
      if (i === 25 || i === 70 || i === 100) sheet.addRow([]);
      const phone = i % 6 === 4 && /^\d+$/.test(r.phone) ? Number(r.phone) : r.phone;
      // Every fourth date is a real date cell; the rest are text as typed.
      const created = i % 4 === 0 ? r.createdDate : r.created;
      sheet.addRow([r.firstName, r.lastName, r.email, phone, r.company, r.city, created, r.notes]);
    });
    await workbook.xlsx.writeFile(join(OUT, "messy-leads.xlsx"));
  }

  // leads-50k.csv: 50,000 clean rows for the import speed test.
  faker.seed(50_000);
  writeCsv("leads-50k.csv", [
    csvLine(HEADERS),
    ...Array.from({ length: 50_000 }, (_, i) => csvLine(cleanRow(person(i, "1")))),
  ]);

  // multi-tab.xlsx: a notes tab, two tables (one under a title) and an empty tab.
  faker.seed(43);
  {
    const workbook = newWorkbook();
    const readMe = workbook.addWorksheet("Read me");
    readMe.addRow(["This workbook has leads on the Leads tab and customers on the Contacts tab."]);
    readMe.addRow(["Updated weekly by the sales team."]);

    const leadsTab = workbook.addWorksheet("Leads");
    leadsTab.addRow(HEADERS);
    for (let i = 0; i < 80; i += 1) {
      const p = person(i, "3");
      leadsTab.addRow([
        p.firstName,
        p.lastName,
        p.company,
        p.email,
        `+92${p.mobile}`,
        p.city,
        p.source,
        p.created,
      ]);
    }

    const contactsTab = workbook.addWorksheet("Contacts");
    contactsTab.addRow(["Customer list"]);
    contactsTab.addRow([]);
    contactsTab.addRow(["Full name", "Email", "Phone", "Company", "Job title"]);
    for (let i = 0; i < 60; i += 1) {
      const p = person(1000 + i, "3");
      contactsTab.addRow([
        `${p.firstName} ${p.lastName}`,
        p.email,
        `0${p.mobile}`,
        p.company,
        faker.person.jobTitle(),
      ]);
    }

    workbook.addWorksheet("Archive");
    await workbook.xlsx.writeFile(join(OUT, "multi-tab.xlsx"));
  }
}

await main();
