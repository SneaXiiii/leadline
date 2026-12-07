import { faker } from "@faker-js/faker";
import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../client.ts";
import { v7 } from "uuid";
import {
  accounts,
  casePriorities,
  caseStatuses,
  cases,
  contacts,
  deals,
  leads,
  pipelineStages,
  pipelines,
  type LeadStatus,
  type LifecycleStage,
} from "../schema.ts";

/** How much fictional data the seed loads. Task 2.4's list views are tested on 5,000 contacts. */
export const SEED_COUNTS = { accounts: 200, contacts: 5000, leads: 300, deals: 120, cases: 60 };

// Fixed, so every run produces the same data (ids and timestamps included).
const RANDOM_SEED = 20261204;
const REFERENCE_TIME = Date.parse("2026-12-01T09:00:00Z");
const DAY = 86_400_000;

const CITIES = ["Karachi", "Lahore", "Islamabad", "Rawalpindi", "Faisalabad", "Multan", "Peshawar"];
const INDUSTRIES = [
  "Retail",
  "Textiles",
  "Logistics",
  "Food",
  "Construction",
  "Education",
  "Health",
];
const SOURCES = ["Website", "Referral", "Trade show", "Cold call", "Facebook", "Imported sheet"];

const pick = <T>(items: readonly T[]): T => faker.helpers.arrayElement(items);
const daysAgo = (max: number) => new Date(REFERENCE_TIME - faker.number.int({ min: 0, max }) * DAY);
/** A valid Pakistani mobile number in E.164, and how someone might have typed it. */
function mobile() {
  const operator = faker.number.int({ min: 300, max: 345 });
  const rest = faker.string.numeric(7);
  return { raw: `0${operator} ${rest}`, e164: `+92${operator}${rest}` };
}

async function insertInBatches<T>(rows: T[], insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 1000) await insert(rows.slice(i, i + 1000));
}

/** Fictional companies, contacts, leads, deals and cases for the seeded workspace. */
export async function seedRecords(
  db: Db,
  workspaceId: string,
  userIds: readonly string[],
  counts = SEED_COUNTS,
): Promise<void> {
  faker.seed(RANDOM_SEED);
  const owner = () => {
    const id = pick(userIds);
    // Records belong to whoever added them, spread across the team (task 5.1).
    return { createdBy: id, updatedBy: id, ownerId: id };
  };
  const ownedLike = (record: { ownerId: string }) => ({
    createdBy: record.ownerId,
    updatedBy: record.ownerId,
    ownerId: record.ownerId,
  });
  // Time-ordered UUIDv7 ids like the app's, made deterministic from the seeded random stream.
  const idAt = (createdAt: Date) =>
    v7({
      msecs: createdAt.getTime(),
      random: Uint8Array.from({ length: 16 }, () => faker.number.int(255)),
    });

  const accountRows = Array.from({ length: counts.accounts }, () => {
    const name = faker.company.name();
    const phone = mobile();
    const createdAt = daysAgo(365);
    return {
      id: idAt(createdAt),
      workspaceId,
      name,
      domain: `${faker.internet.domainWord()}.pk`,
      industry: pick(INDUSTRIES),
      city: pick(CITIES),
      country: "PK",
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      createdAt,
      updatedAt: createdAt,
      ...owner(),
    };
  });
  await insertInBatches(accountRows, (batch) => db.insert(accounts).values(batch));

  const stages: LifecycleStage[] = [
    "lead",
    "lead",
    "prospect",
    "prospect",
    "customer",
    "former_customer",
  ];
  const contactRows = Array.from({ length: counts.contacts }, (_, i) => {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const account = faker.datatype.boolean({ probability: 0.7 }) ? pick(accountRows) : null;
    const email = `${firstName}.${lastName}.${i}@${account?.domain ?? "example.pk"}`.toLowerCase();
    const invalidPhone = faker.datatype.boolean({ probability: 0.02 });
    const phone = mobile();
    const createdAt = daysAgo(180);
    return {
      id: idAt(createdAt),
      workspaceId,
      firstName,
      lastName,
      email,
      emailNormalized: email,
      phoneRaw: invalidPhone ? "call after 5pm" : phone.raw,
      phoneE164: invalidPhone ? null : phone.e164,
      phoneInvalid: invalidPhone,
      title: faker.person.jobTitle(),
      accountId: account?.id ?? null,
      lifecycleStage: pick(stages),
      createdAt,
      updatedAt: createdAt,
      ...owner(),
    };
  });
  await insertInBatches(contactRows, (batch) => db.insert(contacts).values(batch));

  const leadStatuses: LeadStatus[] = ["new", "new", "contacted", "qualified", "unqualified"];
  const leadRows = Array.from({ length: counts.leads }, () => {
    const firstName = faker.person.firstName();
    const lastName = faker.person.lastName();
    const email = `${firstName}.${lastName}@${faker.internet.domainWord()}.pk`.toLowerCase();
    const phone = mobile();
    const createdAt = daysAgo(60);
    return {
      id: idAt(createdAt),
      workspaceId,
      firstName,
      lastName,
      companyName: faker.company.name(),
      email,
      emailNormalized: email,
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      source: pick(SOURCES),
      status: pick(leadStatuses),
      createdAt,
      updatedAt: createdAt,
      ...owner(),
    };
  });
  await insertInBatches(leadRows, (batch) => db.insert(leads).values(batch));

  const [pipeline] = await db
    .select({ id: pipelines.id })
    .from(pipelines)
    .where(eq(pipelines.workspaceId, workspaceId))
    .orderBy(asc(pipelines.position))
    .limit(1);
  if (!pipeline) throw new Error("seed needs the default pipeline");
  const stageRows = await db
    .select({ id: pipelineStages.id, kind: pipelineStages.kind })
    .from(pipelineStages)
    .where(eq(pipelineStages.pipelineId, pipeline.id));
  const dealRows = Array.from({ length: counts.deals }, () => {
    const contact = pick(contactRows.filter((c) => c.accountId));
    const stage = pick(stageRows);
    const createdAt = daysAgo(90);
    return {
      id: idAt(createdAt),
      workspaceId,
      name: `${pick(["Annual supply", "Pilot", "Renewal", "Bulk order", "Expansion"])} – ${faker.commerce.product()}`,
      accountId: contact.accountId,
      contactId: contact.id,
      pipelineId: pipeline.id,
      stageId: stage.id,
      amountMinor: faker.number.int({ min: 50_000, max: 5_000_000 }) * 100,
      currency: "PKR",
      expectedCloseDate: new Date(REFERENCE_TIME + faker.number.int({ min: 5, max: 120 }) * DAY)
        .toISOString()
        .slice(0, 10),
      closedAt: stage.kind === "open" ? null : createdAt,
      createdAt,
      updatedAt: createdAt,
      ...owner(),
      // A deal belongs to whoever owns its contact (task 5.2: they can open both).
      ...ownedLike(contact),
    };
  });
  await insertInBatches(dealRows, (batch) => db.insert(deals).values(batch));

  const statuses = await db
    .select({ id: caseStatuses.id, kind: caseStatuses.kind })
    .from(caseStatuses)
    .where(eq(caseStatuses.workspaceId, workspaceId));
  const priorities = await db
    .select({ id: casePriorities.id })
    .from(casePriorities)
    .where(and(eq(casePriorities.workspaceId, workspaceId)));
  const caseRows = Array.from({ length: counts.cases }, () => {
    const contact = pick(contactRows);
    const status = pick(statuses);
    const createdAt = daysAgo(30);
    return {
      id: idAt(createdAt),
      workspaceId,
      subject: pick([
        "Delivery is late",
        "Invoice doesn't match the order",
        "Wants a refund",
        "Can't reach their account manager",
        "Damaged goods",
        "Asks for a price list",
      ]),
      description: faker.lorem.sentences(2),
      contactId: contact.id,
      accountId: contact.accountId,
      statusId: status.id,
      priorityId: pick(priorities).id,
      closedAt: status.kind === "closed" ? createdAt : null,
      createdAt,
      updatedAt: createdAt,
      ...owner(),
      // A case belongs to whoever owns its contact.
      ...ownedLike(contact),
    };
  });
  await insertInBatches(caseRows, (batch) => db.insert(cases).values(batch));
}
