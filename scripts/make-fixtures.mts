// Writes the sample spreadsheets in fixtures/: `npm run fixtures` (add `-- --big` for the 50k CSV).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BIG_CSV,
  bigCsv,
  csvFixtures,
  FIXTURES_DIR,
  fixturesReadme,
  xlsxFixtures,
} from "../src/test/fixture-files";

mkdirSync(FIXTURES_DIR, { recursive: true });
const files: Record<string, string | Buffer> = {
  ...csvFixtures(),
  ...(await xlsxFixtures()),
  "README.md": fixturesReadme(),
};
if (process.argv.includes("--big")) files[BIG_CSV] = bigCsv();

for (const [name, content] of Object.entries(files)) {
  writeFileSync(join(FIXTURES_DIR, name), content);
  console.log(`fixtures/${name}`);
}
