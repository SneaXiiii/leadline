/**
 * Access to a live spreadsheet (Google Sheets, Excel on OneDrive/SharePoint).
 * Rows and columns are 0-based, and row 0 is the header row.
 */
export interface SheetProvider {
  listTabs(sheetId: string): Promise<string[]>;
  readRows(sheetId: string, tab: string): Promise<string[][]>;
  /** Writes all updates in one batch. Throws RateLimitError when the service asks us to slow down. */
  writeCells(sheetId: string, tab: string, updates: CellUpdate[]): Promise<void>;
}

export interface CellUpdate {
  row: number;
  col: number;
  value: string;
}

export class RateLimitError extends Error {
  constructor(readonly retryAfterMs: number) {
    super(`Rate limited, retry after ${retryAfterMs}ms`);
    this.name = "RateLimitError";
  }
}

export class SheetNotFoundError extends Error {
  constructor(sheetId: string, tab?: string) {
    super(tab ? `Tab "${tab}" not found in sheet ${sheetId}` : `Sheet ${sheetId} not found`);
    this.name = "SheetNotFoundError";
  }
}

/**
 * An in-memory spreadsheet. Tests and the dev panel edit it the way a person
 * would (sort, insert, delete rows) to check that sync still finds the right lead.
 */
export class FakeSheetProvider implements SheetProvider {
  private sheets = new Map<string, Map<string, string[][]>>();
  private failuresLeft = 0;
  private failureRetryMs = 0;

  /** Every successful writeCells call, in order. */
  readonly writes: { sheetId: string; tab: string; updates: CellUpdate[] }[] = [];

  createSheet(sheetId: string, tabs: Record<string, string[][]>): void {
    this.sheets.set(
      sheetId,
      new Map(Object.entries(tabs).map(([name, rows]) => [name, rows.map((r) => [...r])])),
    );
  }

  /** Make the next `count` writes fail with RateLimitError. */
  failNextWrites(count: number, retryAfterMs = 1000): void {
    this.failuresLeft = count;
    this.failureRetryMs = retryAfterMs;
  }

  async listTabs(sheetId: string): Promise<string[]> {
    return [...this.sheet(sheetId).keys()];
  }

  async readRows(sheetId: string, tab: string): Promise<string[][]> {
    return this.tab(sheetId, tab).map((r) => [...r]);
  }

  async writeCells(sheetId: string, tab: string, updates: CellUpdate[]): Promise<void> {
    const rows = this.tab(sheetId, tab);
    if (this.failuresLeft > 0) {
      this.failuresLeft--;
      throw new RateLimitError(this.failureRetryMs);
    }
    for (const { row, col, value } of updates) setCell(rows, row, col, value);
    this.writes.push({ sheetId, tab, updates: updates.map((u) => ({ ...u })) });
  }

  // Edits made "by a person in the sheet", outside the CRM.

  setCell(sheetId: string, tab: string, row: number, col: number, value: string): void {
    setCell(this.tab(sheetId, tab), row, col, value);
  }

  insertRow(sheetId: string, tab: string, at: number, values: string[]): void {
    this.tab(sheetId, tab).splice(at, 0, [...values]);
  }

  deleteRow(sheetId: string, tab: string, row: number): void {
    this.tab(sheetId, tab).splice(row, 1);
  }

  /** Sorts data rows by one column, leaving the header in place. */
  sortRows(sheetId: string, tab: string, col: number, direction: "asc" | "desc" = "asc"): void {
    const rows = this.tab(sheetId, tab);
    const sign = direction === "asc" ? 1 : -1;
    const [header, ...data] = rows;
    data.sort((a, b) => sign * (a[col] ?? "").localeCompare(b[col] ?? ""));
    rows.splice(0, rows.length, header, ...data);
  }

  private sheet(sheetId: string): Map<string, string[][]> {
    const sheet = this.sheets.get(sheetId);
    if (!sheet) throw new SheetNotFoundError(sheetId);
    return sheet;
  }

  private tab(sheetId: string, tab: string): string[][] {
    const rows = this.sheet(sheetId).get(tab);
    if (!rows) throw new SheetNotFoundError(sheetId, tab);
    return rows;
  }
}

function setCell(rows: string[][], row: number, col: number, value: string): void {
  while (rows.length <= row) rows.push([]);
  const r = rows[row];
  while (r.length < col) r.push("");
  r[col] = value;
}
