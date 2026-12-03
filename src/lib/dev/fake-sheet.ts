import { eq, like } from "drizzle-orm";
import { schema, type Db } from "@/db";
import { SheetNotFoundError, type CellUpdate, type SheetProvider } from "@/providers/sheet";

const { devState } = schema;
const PREFIX = "fake_sheet:";

type Tabs = Record<string, string[][]>;

/** The sheet the seed creates, so there is always something to connect to locally. */
export const DEMO_SHEET_ID = "demo-leads";

export function demoSheet(): Tabs {
  return {
    Leads: [
      ["Name", "Company", "Phone", "Email", "Status", "City"],
      ["Rabia Anwar", "Indus Textiles", "0300 5550101", "rabia.anwar@example.com", "New", "Lahore"],
      ["Tariq Mehmood", "Crescent Traders", "0321-5550102", "Tariq@Example.com", "New", "Karachi"],
      ["Saima Riaz", "Bright Path Academy", "+92 333 5550103", "", "Contacted", "Islamabad"],
      ["Grace Miller", "Summit Dental", "+1 212 555 0104", "grace.miller@example.com", "New", "New York"],
      ["Henry Clark", "Atlas Motors", "+44 7400 123405", "henry.clark@example.com", "Interested", "London"],
      ["Noor Al Farsi", "Pearl Travel", "+971 50 555 0106", "noor@example.com", "New", "Dubai"],
      ["Waqas Ali", "Northwind Logistics", "0345 55501", "waqas.ali@example.com", "New", "Multan"],
      ["Mehwish Zafar", "Kite Digital", "0312 5550108", "mehwish.zafar@example", "New", "Faisalabad"],
    ], // prettier-ignore
    Archive: [
      ["Name", "Phone"],
      ["Old Lead", "0300 5550199"],
    ],
  };
}

/**
 * The fake spreadsheet used by the running app when PROVIDERS=fake. It is kept in the database
 * (the `dev_state` table) because the web app and the worker are separate processes and both
 * read the same sheet. Unit tests use the in-memory `FakeSheetProvider` instead.
 */
export class SharedFakeSheetProvider implements SheetProvider {
  constructor(private readonly getDb: () => Db) {}

  private async load(sheetId: string): Promise<Tabs> {
    const [row] = await this.getDb()
      .select()
      .from(devState)
      .where(eq(devState.key, PREFIX + sheetId));
    if (!row) throw new SheetNotFoundError(sheetId);
    return row.value as Tabs;
  }

  async createSheet(sheetId: string, tabs: Tabs): Promise<void> {
    await this.getDb()
      .insert(devState)
      .values({ key: PREFIX + sheetId, value: tabs })
      .onConflictDoUpdate({ target: devState.key, set: { value: tabs, updatedAt: new Date() } });
  }

  /** Ids of every fake sheet, for the dev panel. */
  async listSheets(): Promise<string[]> {
    const rows = await this.getDb()
      .select({ key: devState.key })
      .from(devState)
      .where(like(devState.key, `${PREFIX}%`));
    return rows.map((row) => row.key.slice(PREFIX.length)).sort();
  }

  async listTabs(sheetId: string): Promise<string[]> {
    return Object.keys(await this.load(sheetId));
  }

  async readRows(sheetId: string, tab: string): Promise<string[][]> {
    const rows = (await this.load(sheetId))[tab];
    if (!rows) throw new SheetNotFoundError(sheetId, tab);
    return rows;
  }

  async writeCells(sheetId: string, tab: string, updates: CellUpdate[]): Promise<void> {
    const tabs = await this.load(sheetId);
    const rows = tabs[tab];
    if (!rows) throw new SheetNotFoundError(sheetId, tab);
    for (const { row, col, value } of updates) {
      while (rows.length <= row) rows.push([]);
      while (rows[row].length < col) rows[row].push("");
      rows[row][col] = value;
    }
    await this.createSheet(sheetId, tabs);
  }
}
