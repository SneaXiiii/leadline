# Import fixtures

Sample lead sheets for the import tests (Stage 4). All data is fictional, made with faker from
fixed random seeds. Don't put real customer data here.

Regenerate with `pnpm --filter @leadline/testing fixtures` (script:
[`scripts/make-fixtures.ts`](../scripts/make-fixtures.ts)). The rows come out the same every
time; the .xlsx files may differ byte for byte (zip timestamps) but not in content. Git leaves
these files exactly as written (`.gitattributes`: `-text`), so the CRLF line endings and the BOM
in `messy-leads.csv` are kept.

Use them in tests with `fixturePath(name)` or `readFixture(name)` from `@leadline/testing`.

| File               | What it tests                                       | Rows the parser should return |
| ------------------ | --------------------------------------------------- | ----------------------------- |
| `clean-leads.csv`  | The happy path                                      | 200                           |
| `messy-leads.csv`  | Real-world mess in a CSV                            | 120                           |
| `messy-leads.xlsx` | Real-world mess in a workbook                       | 120                           |
| `leads-50k.csv`    | Import speed (50,000 rows in under 5 minutes)       | 50,000                        |
| `multi-tab.xlsx`   | Choosing a tab; a header that isn't on the first row | Leads: 80, Contacts: 60       |

## clean-leads.csv

UTF-8, LF line endings, header on line 1, no blank rows. Columns: First name, Last name,
Company, Email, Phone, City, Source, Created. Phones in E.164 (`+923001234567`), dates as ISO
(`2026-06-23`), every email unique. Company names that contain commas are quoted.

## messy-leads.csv

The same kind of people as the workbook below, written the way exported sheets often are:

- UTF-8 **with a BOM**, **CRLF** line endings.
- Headers with odd spacing and case: `First Name ` (trailing space), `LAST NAME`, `E-mail`,
  `Mobile #`, `Date added`.
- **Blank lines** inside the data (3) and at the end (a row of empty cells `,,,,,,,` and an
  empty line). The parser drops them: 120 rows remain.
- **Phones in six formats**: `0300 1234567`, `+92 300 1234567`, `92-300-1234567`,
  `(0300) 123-4567`, `3001234567`, `00923001234567`. All are valid Pakistani mobiles except 3
  rows (data rows 21, 41, 61) with `12345`, `n/a` or `0300-12`.
- **Dates in four formats**: `2026-11-03`, `03/11/2026` (day first), `3 Nov 2026`, `Nov 3, 26`.
- Padded and upper-case cells: leading spaces in some first names, upper-case last names and
  emails (some with spaces around them), lower-case city names.
- Quoted fields with commas and doubled quotes in Notes (`Asked about pricing, "urgent", …`).
- 2 rows (data rows 31 and 51) with neither phone nor email.
- **10 duplicates** at the end (data rows 111–120) of people in data rows 2–11: the odd ones
  repeat the phone in another format, the even ones the email in upper case. So 120 rows hold
  110 different people.

## messy-leads.xlsx

One tab, `Leads Dec`, with the same 120 rows as `messy-leads.csv` (same people, same
duplicates, invalid phones and unreachable rows), plus:

- A **title row** (`Northwind lead sheet: December`, merged across A1:H1) and a blank row above
  the table.
- A **two-row merged header** (rows 3–4): `Name` over `First` / `Last`, `Contact` over `Email`
  / `Phone`, and `Company`, `City`, `Date added`, `Notes` merged down both rows. Read as one
  header: Name First, Name Last, Contact Email, Contact Phone, Company, City, Date added, Notes.
  Note the column order differs from the CSV (email and phone before company).
- **3 blank rows** inside the data (before data rows 26, 71 and 101).
- **Real date cells** in every fourth row; the rest are text in the four formats above.
- **Phones stored as numbers** (ten digits, no leading zero) in some rows.

## leads-50k.csv

Like `clean-leads.csv` but 50,000 rows (about 6 MB). Every email and phone is unique, so a
first import creates 50,000 leads, and a second import of the same file matches every row to the
lead it made (nothing new, so every row is skipped and no lead is duplicated).

## multi-tab.xlsx

Four tabs:

- `Read me`: two lines of text and no table. Choosing it should say there are no rows.
- `Leads`: header on row 1 (the same columns as `clean-leads.csv`), 80 rows, real date cells in
  Created.
- `Contacts`: a title (`Customer list`) on row 1, a blank row, the header on row 3 (Full name,
  Email, Phone, Company, Job title) and 60 rows. Phones in the national format (`03001234567`).
- `Archive`: empty.

## google-sheets-responses.json

What Google Sheets answers when Leadline asks, without signing in, for a sheet's CSV export (task
4.3), keyed by URL, for `ReplayHttpClient` in `@leadline/core`. **Hand-written** to match
Google's behaviour, not captured from live traffic; the ids are made up. Cases:

- A sheet shared by link: a 307 redirect to `*.googleusercontent.com`, which returns the CSV (3
  people and one empty row).
- A sheet published to the web (`/d/e/2PACX-…/pub?output=csv`): the same, by its published id.
- A private sheet: a 302 redirect to Google's sign-in page (`accounts.google.com`).
- A sheet that doesn't exist: 404.
- A redirect to a host that isn't Google's, which must be refused.

The owner checks a real shared sheet by hand (PLAN.md 4.3).
