# Fixture files

Sample spreadsheets with known problems, for import and parser tests. All data is made up.

Don't edit these by hand. They are written by `npm run fixtures` from
`src/test/fixture-files.ts`, which also holds what tests should expect from each file.
`big-50k.csv` is not committed; `npm run fixtures -- --big` builds it.

| File | What's awkward about it | Leads tab | Header row | Lead rows |
| --- | --- | --- | --- | --- |
| `clean.csv` | Nothing. A tidy sheet, as the baseline. |  | 1 | 25 |
| `messy-phones.csv` | Phones in local and international formats from several countries, some impossible to resolve. The Expected column holds the E.164 result, or FLAG when it must go to review. |  | 1 | 20 |
| `duplicates.csv` | The same person more than once: 3 repeated phones (written differently) and 2 repeated emails (different letter case). 12 rows, 7 distinct people. |  | 1 | 12 |
| `blank-rows.csv` | A title line and a blank line above the header, blank rows between leads, a row of only commas, and blank lines at the end. |  | 3 | 6 |
| `urdu.csv` | Urdu (right-to-left) text in values and one header, saved as UTF-8 with a BOM. |  | 1 | 5 |
| `quoted-fields.csv` | Fields with commas, double quotes and line breaks inside them, and Windows line endings. |  | 1 | 4 |
| `dates-and-types.xlsx` | Real date cells, phones stored as numbers (so the leading zero is gone), a formula cell and a true/false cell. | Leads | 1 | 5 |
| `merged-cells.xlsx` | A merged title across the top, and a Company cell merged down over the leads that share it. | Leads | 3 | 6 |
| `multi-tab.xlsx` | Three tabs: Summary (not leads), Leads (8 leads, header on row 1) and Old leads (3 leads, header on row 3). | Leads | 1 | 8 |
| `big-50k.csv` | 50,000 rows, to prove imports don't time out. Not committed; built on demand. |  | 1 | 50000 |
