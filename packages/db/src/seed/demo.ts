import { faker } from "@faker-js/faker";
import { v7 } from "uuid";
import type { Db } from "../client.ts";
import { DEFAULT_CASE_PRIORITIES, DEFAULT_CASE_STATUSES, DEFAULT_PIPELINE } from "../defaults.ts";
import {
  accounts,
  auditLog,
  casePriorities,
  caseStatuses,
  cases,
  contacts,
  deals,
  interactions,
  leads,
  pipelineStages,
  pipelines,
  tasks,
  type InteractionType,
  type LeadStatus,
  type LifecycleStage,
  type MembershipRole,
} from "../schema.ts";

// The demo seed (task 6.1): Crescent Packaging, a fictional Lahore supplier of boxes, bags and
// labels, with four staff working ~2,000 contacts, their companies, leads, deals in every stage,
// support cases, tasks and three months of calls, emails, WhatsApp messages, meetings and notes.
//
// Every run loads the same data: one fixed random seed draws everything against a fixed
// reference day, ids included. Only the dates move: they're shifted by whole days so the
// reference day becomes the day of the run, and "this week" or "overdue" always mean something.

/** How much the demo loads. */
export const DEMO_COUNTS = {
  accounts: 300,
  contacts: 2000,
  leads: 400,
  deals: 200,
  cases: 100,
} as const;

const RANDOM_SEED = 20261207;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** Pakistan Standard Time, UTC+5 all year. */
const PKT = 5 * HOUR;
/** Midnight in Lahore on the day the data is drawn for. */
const REFERENCE_DAY = Date.parse("2026-12-01T00:00:00+05:00");
/** How far back the timeline goes. */
const HISTORY_DAYS = 90;

/** Whole days from the reference day to the day `now` falls on in Lahore, in milliseconds. */
export function demoShift(now: Date): number {
  const today = Math.floor((now.getTime() + PKT) / DAY) * DAY - PKT;
  return today - REFERENCE_DAY;
}

const FIRST_NAMES = [
  "Ahmed",
  "Ali",
  "Hassan",
  "Usman",
  "Bilal",
  "Zain",
  "Fahad",
  "Imran",
  "Kamran",
  "Asad",
  "Faisal",
  "Saad",
  "Tariq",
  "Waqas",
  "Adnan",
  "Junaid",
  "Rizwan",
  "Shahid",
  "Naveed",
  "Danish",
  "Ayesha",
  "Fatima",
  "Sana",
  "Hira",
  "Maryam",
  "Amna",
  "Zainab",
  "Nida",
  "Saba",
  "Rabia",
  "Mehwish",
  "Sadia",
  "Iqra",
  "Komal",
  "Anum",
  "Farah",
  "Uzma",
  "Huma",
  "Mahnoor",
  "Areeba",
] as const;
const LAST_NAMES = [
  "Khan",
  "Ahmed",
  "Malik",
  "Qureshi",
  "Siddiqui",
  "Butt",
  "Sheikh",
  "Chaudhry",
  "Raza",
  "Hussain",
  "Shah",
  "Iqbal",
  "Aslam",
  "Javed",
  "Rana",
  "Mirza",
  "Baig",
  "Akhtar",
  "Abbasi",
  "Hashmi",
  "Zafar",
  "Nawaz",
  "Anwar",
  "Saleem",
  "Rehman",
  "Haider",
  "Farooqi",
  "Bhatti",
  "Gill",
  "Awan",
] as const;
const PLACES = [
  "Al-Noor",
  "Indus",
  "Ravi",
  "Margalla",
  "Shalimar",
  "Mehran",
  "Chenab",
  "Jhelum",
  "Karakoram",
  "Sutlej",
  "Green Valley",
  "Falcon",
  "Unity",
  "Star",
  "Gulberg",
  "Anarkali",
  "Model Town",
  "Canal View",
  "New Horizon",
  "Five Rivers",
] as const;
const INDUSTRIES = {
  Food: ["Foods", "Bakers", "Sweets", "Dairy", "Spices"],
  Retail: ["Mart", "Stores", "Superstore", "Traders"],
  Textiles: ["Textiles", "Fabrics", "Garments", "Knitwear"],
  Pharma: ["Pharma", "Medical Store", "Herbals"],
  Restaurants: ["Restaurant", "Caterers", "Grill", "Café"],
  Electronics: ["Electronics", "Appliances"],
  Online: ["Online Store", "E-Shop"],
} as const;
const INDUSTRY_NAMES = Object.keys(INDUSTRIES) as (keyof typeof INDUSTRIES)[];
const CITIES = ["Lahore", "Lahore", "Lahore", "Faisalabad", "Gujranwala", "Sialkot", "Karachi"];
const TITLES = [
  "Owner",
  "Owner",
  "Director",
  "Purchase manager",
  "Purchase manager",
  "Procurement officer",
  "Operations manager",
  "Store manager",
  "Accounts officer",
  "Marketing manager",
];
const PRODUCTS = [
  "corrugated boxes",
  "printed carrier bags",
  "food-grade containers",
  "shipping cartons",
  "custom labels",
  "gift boxes",
  "paper bags",
  "bubble wrap",
  "pizza boxes",
  "shrink film",
];
const SOURCES = ["Website", "Referral", "Trade show", "Cold call", "Facebook", "Walk-in"];
const DEAL_KINDS = ["Annual supply", "Trial order", "Bulk order", "Reorder", "Eid season order"];
const CASE_SUBJECTS = [
  "Delivery is late",
  "Boxes arrived damaged",
  "Printing doesn't match the proof",
  "Invoice doesn't match the order",
  "Short by two cartons",
  "Wants to change the delivery address",
  "Asks for a credit note",
  "Labels peel off in the cold store",
];

const pick = <T>(items: readonly T[]): T => faker.helpers.arrayElement(items);
const int = (min: number, max: number) => faker.number.int({ min, max });
const chance = (probability: number) => faker.datatype.boolean({ probability });

/** A moment `daysBefore` days before the reference day, in office hours (9:00 to 18:00). */
const officeTime = (daysBefore: number) =>
  REFERENCE_DAY - daysBefore * DAY + 9 * HOUR + int(0, 9 * 60 - 1) * MINUTE;

/** A valid Pakistani mobile number in E.164, and how someone might have typed it. */
function mobile() {
  const operator = int(300, 345);
  const rest = faker.string.numeric(7);
  return { raw: `0${String(operator)} ${rest}`, e164: `+92${String(operator)}${rest}` };
}

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "");

async function insertInBatches<T>(rows: T[], insert: (batch: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += 1000) await insert(rows.slice(i, i + 1000));
}

export interface DemoPerson {
  id: string;
  role: MembershipRole;
}

/** Timeline entry before its dates are shifted. */
interface Entry {
  at: number;
  type: InteractionType;
  by: string;
  direction?: "inbound" | "outbound";
  subject?: string;
  body: string;
  callOutcome?: "connected" | "no_answer" | "busy" | "voicemail";
  durationSeconds?: number;
  contactId?: string | null;
  accountId?: string | null;
  leadId?: string;
  dealId?: string;
  caseId?: string;
}

/**
 * Loads the demo records into `workspaceId`, owned by `people` (members get most of the work,
 * the admin the least), with dates shifted so the reference day is the day `now` falls on.
 */
export async function seedDemoRecords(
  db: Db,
  workspaceId: string,
  people: readonly DemoPerson[],
  now: Date,
): Promise<void> {
  faker.seed(RANDOM_SEED);
  const shift = demoShift(now);
  const at = (ms: number) => new Date(ms + shift);
  const dateOf = (ms: number) => new Date(ms + shift + PKT).toISOString().slice(0, 10);
  // Time-ordered UUIDv7 ids like the app's, drawn from the seeded random stream (and from the
  // unshifted time, so they are the same whatever day the seed runs).
  const idAt = (ms: number) =>
    v7({ msecs: ms, random: Uint8Array.from({ length: 16 }, () => int(0, 255)) });

  const weights: Record<MembershipRole, number> = { admin: 1, manager: 2, member: 4 };
  const pool = people.flatMap((p) => Array.from({ length: weights[p.role] }, () => p.id));
  const [first] = people;
  if (!first) throw new Error("the demo needs people");
  const admin = people.find((p) => p.role === "admin")?.id ?? first.id;
  const someone = () => pick(pool);
  const authored = (by: string, ms: number) => ({
    workspaceId,
    createdBy: by,
    updatedBy: by,
    createdAt: at(ms),
    updatedAt: at(ms),
  });
  const audit: (typeof auditLog.$inferInsert)[] = [];
  const created = (type: string, id: string, by: string, ms: number, name: string) =>
    audit.push({
      id: idAt(ms),
      workspaceId,
      actorId: by,
      action: `${type}.created`,
      entityType: type,
      entityId: id,
      newValues: { name },
      createdAt: at(ms),
    });

  // Settings: the default pipeline, case statuses and priorities, with fixed ids.
  const setupAt = REFERENCE_DAY - 400 * DAY;
  const pipelineId = idAt(setupAt);
  await db.insert(pipelines).values({
    id: pipelineId,
    name: DEFAULT_PIPELINE.name,
    position: 0,
    ...authored(admin, setupAt),
  });
  const stages = DEFAULT_PIPELINE.stages.map((stage, position) => ({
    id: idAt(setupAt),
    pipelineId,
    position,
    ...stage,
    ...authored(admin, setupAt),
  }));
  await db.insert(pipelineStages).values(stages);
  const statuses = DEFAULT_CASE_STATUSES.map((status, position) => ({
    id: idAt(setupAt),
    position,
    ...status,
    ...authored(admin, setupAt),
  }));
  await db.insert(caseStatuses).values(statuses);
  const priorities = DEFAULT_CASE_PRIORITIES.map((name, position) => ({
    id: idAt(setupAt),
    name,
    position,
    ...authored(admin, setupAt),
  }));
  await db.insert(casePriorities).values(priorities);

  // Companies.
  const takenNames = new Set<string>();
  const accountRows = Array.from({ length: DEMO_COUNTS.accounts }, () => {
    const industry = pick(INDUSTRY_NAMES);
    let name = "";
    do {
      name = `${pick(PLACES)} ${pick(INDUSTRIES[industry])}`;
      if (takenNames.has(name)) name = `${name} ${pick(["& Co.", "(Pvt) Ltd", "Brothers"])}`;
    } while (takenNames.has(name));
    takenNames.add(name);
    const phone = mobile();
    const createdMs = officeTime(int(30, 700));
    const owner = someone();
    return {
      id: idAt(createdMs),
      name,
      domain: `${slug(name)}.test`,
      industry,
      city: pick(CITIES),
      country: "PK",
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      ownerId: owner,
      lastContactedAt: null as Date | null,
      lastInteractionType: null as string | null,
      ...authored(owner, createdMs),
    };
  });

  // People, most of them at a company. The leads converted below add the rest of the 2,000.
  const leadStatuses: LeadStatus[] = [
    "new",
    "new",
    "new",
    "contacted",
    "contacted",
    "contacted",
    "qualified",
    "qualified",
    "unqualified",
    "unqualified",
    "converted",
    "converted",
  ];
  const leadPlan = Array.from({ length: DEMO_COUNTS.leads }, () => pick(leadStatuses));
  const converted = leadPlan.filter((s) => s === "converted").length;
  let emailNumber = 0;
  const email = (firstName: string, lastName: string, domain: string) => {
    emailNumber += 1;
    return `${slug(firstName)}.${slug(lastName)}${String(emailNumber)}@${domain}`;
  };
  const person = (account: (typeof accountRows)[number] | null, createdMs: number) => {
    const firstName = pick(FIRST_NAMES);
    const lastName = pick(LAST_NAMES);
    const phone = mobile();
    const address = chance(0.85)
      ? email(firstName, lastName, account?.domain ?? "gmail.test")
      : null;
    const owner = account && chance(0.8) ? account.ownerId : someone();
    return {
      id: idAt(createdMs),
      firstName,
      lastName,
      email: address,
      emailNormalized: address,
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      title: pick(TITLES),
      accountId: account?.id ?? null,
      lifecycleStage: pick<LifecycleStage>(["lead", "prospect", "prospect", "customer"]),
      ownerId: owner,
      lastContactedAt: null as Date | null,
      lastInteractionType: null as string | null,
      createdMs,
      ...authored(owner, createdMs),
    };
  };
  const contactRows = Array.from({ length: DEMO_COUNTS.contacts - converted }, () =>
    person(chance(0.85) ? pick(accountRows) : null, officeTime(int(1, 540))),
  );
  type Contact = (typeof contactRows)[number];

  const timeline: Entry[] = [];
  const said = (contact: { firstName: string }) =>
    pick([
      `Spoke to ${contact.firstName}. Interested in ${pick(PRODUCTS)}; wants a quote this week.`,
      `${contact.firstName} is happy with the last delivery and may reorder next month.`,
      `${contact.firstName} asked for samples of ${pick(PRODUCTS)}.`,
      `Went through prices with ${contact.firstName}; they're comparing us with another supplier.`,
      `Confirmed the delivery date with ${contact.firstName}.`,
      `${contact.firstName} wants 30-day credit terms before ordering.`,
    ]);
  /** A call to (or from) `contact`; most get through. */
  const call = (contact: { firstName: string }, by: string, ms: number): Entry => {
    const outcome = pick([
      "connected",
      "connected",
      "connected",
      "no_answer",
      "busy",
      "voicemail",
    ] as const);
    return {
      at: ms,
      by,
      type: "call",
      direction: chance(0.8) ? "outbound" : "inbound",
      callOutcome: outcome,
      durationSeconds: outcome === "connected" ? int(40, 900) : 0,
      body:
        outcome === "connected"
          ? said(contact)
          : {
              no_answer: "No answer.",
              busy: "Line busy; will try again.",
              voicemail: "Left a voicemail.",
            }[outcome],
    };
  };
  /** A call, email, WhatsApp message, meeting or note with `contact`, by `by` at `ms`. */
  const touch = (contact: { firstName: string }, by: string, ms: number): Entry => {
    const kind = pick<InteractionType>([
      "call",
      "call",
      "call",
      "email",
      "whatsapp",
      "meeting",
      "note",
    ]);
    switch (kind) {
      case "call":
        return call(contact, by, ms);
      case "email":
        return {
          at: ms,
          by,
          type: "email",
          direction: chance(0.6) ? "outbound" : "inbound",
          subject: pick([
            `Quotation for ${pick(PRODUCTS)}`,
            "Samples sent",
            "Delivery schedule",
            "Price list",
          ]),
          body: `Dear ${contact.firstName}, please find the details attached. Regards.`,
        };
      case "whatsapp":
        return {
          at: ms,
          by,
          type: "whatsapp",
          direction: chance(0.5) ? "outbound" : "inbound",
          body: pick([
            "Sent the price list on WhatsApp.",
            `Shared photos of the ${pick(PRODUCTS)} samples.`,
            "They sent their logo for the print proof.",
          ]),
        };
      case "meeting":
        return {
          at: ms,
          by,
          type: "meeting",
          subject: "Visit",
          body: `Visited their office; met ${contact.firstName} and went through the samples.`,
        };
      default:
        return {
          at: ms,
          by,
          type: "note",
          body: pick([
            "Prefers calls after 2pm.",
            "Pays by cheque, 30-day terms.",
            "The owner makes the decisions.",
            "Orders peak before Eid and in December.",
          ]),
        };
    }
  };
  /** `count` touches with a contact over the timeline, never before they were added. */
  const touches = (contact: Contact, count: number) => {
    const oldest = Math.min(HISTORY_DAYS, Math.floor((REFERENCE_DAY - contact.createdMs) / DAY));
    for (let i = 0; i < count && oldest >= 1; i++) {
      timeline.push({
        ...touch(contact, contact.ownerId, officeTime(int(1, oldest))),
        contactId: contact.id,
        accountId: contact.accountId,
      });
    }
  };
  for (const contact of contactRows) touches(contact, chance(0.7) ? int(1, 5) : 0);

  // Deals. Each moved through the pipeline to where it is now; the moves are in its history.
  const openStages = stages.filter((s) => s.kind === "open");
  const won = stages.find((s) => s.kind === "won");
  const lost = stages.find((s) => s.kind === "lost");
  if (!won || !lost) throw new Error("the demo needs won and lost stages");
  const stagePlan = [
    ...openStages.flatMap((s, i) => Array.from({ length: [3, 3, 4, 2][i] ?? 1 }, () => s)),
    won,
    won,
    won,
    won,
    lost,
    lost,
  ];
  const withCompany = contactRows.filter((c) => c.accountId);
  const dealRows: (typeof deals.$inferInsert & { id: string })[] = [];
  const addDeal = (contact: Contact, createdMs: number) => {
    const stage = pick(stagePlan);
    const id = idAt(createdMs);
    const by = contact.ownerId;
    // The stages it went through: up to its own; a lost deal was lost from wherever it got to.
    const path =
      stage.kind === "lost"
        ? [...openStages.slice(0, int(1, openStages.length)), stage]
        : [
            ...openStages.filter((s) => s.position <= stage.position),
            ...(stage.kind === "won" ? [stage] : []),
          ];
    // Moves are spread between the day it was added and yesterday evening, in order.
    const end = Math.max(createdMs + HOUR, REFERENCE_DAY - 7 * HOUR);
    const step = (end - createdMs) / path.length;
    let moveMs = createdMs;
    for (const [i, next] of path.entries()) {
      const prev = path[i - 1];
      if (!prev) continue;
      moveMs = Math.round(createdMs + step * (i - faker.number.float({ min: 0, max: 0.5 })));
      audit.push({
        id: idAt(moveMs),
        workspaceId,
        actorId: by,
        action: "deal.updated",
        entityType: "deal",
        entityId: id,
        oldValues: { stageId: prev.id },
        newValues: { stageId: next.id },
        createdAt: at(moveMs),
      });
    }
    const closed = stage.kind !== "open";
    const product = pick(PRODUCTS);
    const deal = {
      id,
      name: `${pick(DEAL_KINDS)}: ${product}`,
      accountId: contact.accountId,
      contactId: contact.id,
      pipelineId,
      stageId: stage.id,
      amountMinor: int(20, 2_500) * 1_000 * 100,
      currency: "PKR",
      expectedCloseDate: closed ? dateOf(moveMs) : dateOf(REFERENCE_DAY + int(3, 75) * DAY),
      closedAt: closed ? at(moveMs) : null,
      ownerId: by,
      ...authored(by, createdMs),
      updatedAt: at(moveMs),
    };
    dealRows.push(deal);
    created("deal", id, by, createdMs, deal.name);
    // Talks along the way.
    const days = Math.max(1, Math.floor((Math.min(moveMs, REFERENCE_DAY) - createdMs) / DAY));
    for (let i = int(1, 4); i > 0; i--) {
      timeline.push({
        ...touch(
          contact,
          by,
          Math.max(createdMs + 5 * MINUTE, Math.min(createdMs + int(0, days) * DAY, officeTime(1))),
        ),
        contactId: contact.id,
        accountId: contact.accountId,
        dealId: id,
      });
    }
    if (stage.kind === "won") contact.lifecycleStage = "customer";
    else if (stage.kind === "open" && contact.lifecycleStage === "lead")
      contact.lifecycleStage = "prospect";
    return deal;
  };
  for (let i = 0; i < DEMO_COUNTS.deals - Math.round(converted / 2); i++) {
    const contact = pick(withCompany);
    addDeal(contact, Math.max(contact.createdMs, officeTime(int(2, HISTORY_DAYS))));
  }

  // Leads: new ones nobody has called yet, others called, qualified or not, and some converted
  // into a contact (with their company and, for about half, a deal).
  const newContacts: Contact[] = [];
  const newAccounts: (typeof accountRows)[number][] = [];
  const leadRows = leadPlan.map((status) => {
    const createdMs = officeTime(status === "new" ? int(1, 10) : int(4, HISTORY_DAYS));
    const firstName = pick(FIRST_NAMES);
    const lastName = pick(LAST_NAMES);
    const industry = pick(INDUSTRY_NAMES);
    const companyName = chance(0.8) ? `${pick(PLACES)} ${pick(INDUSTRIES[industry])}` : null;
    const phone = mobile();
    const address = chance(0.7) ? email(firstName, lastName, "gmail.test") : null;
    const owner = someone();
    const id = idAt(createdMs);
    const lead = {
      id,
      firstName,
      lastName,
      companyName,
      title: companyName ? pick(TITLES) : null,
      email: address,
      emailNormalized: address,
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      source: pick(SOURCES),
      status,
      convertedAt: null as Date | null,
      convertedContactId: null as string | null,
      convertedAccountId: null as string | null,
      convertedDealId: null as string | null,
      ownerId: owner,
      lastContactedAt: null as Date | null,
      lastInteractionType: null as string | null,
      ...authored(owner, createdMs),
    };
    created("lead", id, owner, createdMs, `${firstName} ${lastName}`);
    if (status === "new") return lead;

    const ageDays = Math.max(1, Math.floor((REFERENCE_DAY - createdMs) / DAY));
    const calls = status === "contacted" ? int(1, 2) : int(2, 4);
    let lastMs = createdMs;
    for (let i = 0; i < calls; i++) {
      lastMs = Math.max(lastMs, officeTime(int(1, ageDays)));
      timeline.push({ ...call(lead, owner, lastMs), leadId: id });
    }
    lastMs += 30 * MINUTE;
    timeline.push({
      ...call(lead, owner, lastMs),
      leadId: id,
      callOutcome: "connected",
      direction: "outbound",
      durationSeconds: int(60, 600),
      body: {
        contacted: `Introduced Crescent to ${firstName}; sending our catalogue.`,
        qualified: `${firstName} needs ${pick(PRODUCTS)} every month. Good fit.`,
        unqualified: pick([
          "Only needs a few boxes once; too small for us.",
          "Already tied to a supplier for two years.",
          "Wrong number for the business; not interested.",
        ]),
        converted: `${firstName} is ready to order. Converted to a customer.`,
      }[status],
    });
    if (status !== "converted") return lead;

    // Converted: a contact (and company) carry on from the lead.
    const convertedMs = lastMs + 30 * MINUTE;
    let account: (typeof accountRows)[number] | null = null;
    if (companyName && !takenNames.has(companyName)) {
      takenNames.add(companyName);
      account = {
        id: idAt(convertedMs),
        name: companyName,
        domain: `${slug(companyName)}.test`,
        industry,
        city: pick(CITIES),
        country: "PK",
        phoneRaw: phone.raw,
        phoneE164: phone.e164,
        ownerId: owner,
        lastContactedAt: null,
        lastInteractionType: null,
        ...authored(owner, convertedMs),
      };
      newAccounts.push(account);
      created("account", account.id, owner, convertedMs, companyName);
    }
    const contact: Contact = {
      ...person(account, convertedMs),
      firstName,
      lastName,
      email: address,
      emailNormalized: address,
      phoneRaw: phone.raw,
      phoneE164: phone.e164,
      title: lead.title ?? "Owner",
      lifecycleStage: "prospect",
      ownerId: owner,
      ...authored(owner, convertedMs),
    };
    newContacts.push(contact);
    lead.status = "converted";
    lead.convertedAt = at(convertedMs);
    lead.convertedContactId = contact.id;
    lead.convertedAccountId = account?.id ?? null;
    lead.updatedAt = at(convertedMs);
    audit.push({
      id: idAt(convertedMs),
      workspaceId,
      actorId: owner,
      action: "lead.converted",
      entityType: "lead",
      entityId: id,
      oldValues: { status: "qualified" },
      newValues: { status: "converted", convertedContactId: contact.id },
      createdAt: at(convertedMs),
    });
    if (chance(0.5) && dealRows.length < DEMO_COUNTS.deals) {
      lead.convertedDealId = addDeal(contact, convertedMs).id;
    }
    touches(contact, int(0, 2));
    return lead;
  });
  contactRows.push(...newContacts);
  accountRows.push(...newAccounts);
  for (const account of accountRows) {
    if (!newAccounts.includes(account)) {
      created(
        "account",
        account.id,
        account.ownerId,
        account.createdAt.getTime() - shift,
        account.name,
      );
    }
  }
  for (const contact of contactRows) {
    created(
      "contact",
      contact.id,
      contact.ownerId,
      contact.createdMs,
      `${contact.firstName} ${contact.lastName}`,
    );
  }

  // Cases, mostly in the last two months; resolved ones were closed a few days after.
  const caseRows = Array.from({ length: DEMO_COUNTS.cases }, () => {
    const contact = pick(contactRows.filter((c) => c.lifecycleStage === "customer"));
    const status = pick([
      statuses[0],
      statuses[0],
      statuses[1],
      statuses[2],
      statuses[2],
      statuses[2],
    ]);
    const priority = pick([
      priorities[0],
      priorities[1],
      priorities[1],
      priorities[2],
      priorities[3],
    ]);
    if (!status || !priority) throw new Error("the demo needs case statuses and priorities");
    const createdMs = Math.max(contact.createdMs + HOUR, officeTime(int(1, 60)));
    const by = contact.ownerId;
    const id = idAt(createdMs);
    const closedMs = Math.min(createdMs + int(1, 6) * DAY, REFERENCE_DAY + 8 * HOUR);
    const subject = pick(CASE_SUBJECTS);
    created("case", id, by, createdMs, subject);
    timeline.push({
      ...call(contact, by, createdMs),
      direction: "inbound",
      callOutcome: "connected",
      durationSeconds: int(60, 400),
      body: `${contact.firstName} called: ${subject.toLowerCase()}.`,
      contactId: contact.id,
      accountId: contact.accountId,
      caseId: id,
    });
    if (status.kind === "closed") {
      timeline.push({
        at: closedMs,
        by,
        type: "note",
        body: "Sorted out with the warehouse; customer confirmed.",
        contactId: contact.id,
        accountId: contact.accountId,
        caseId: id,
      });
    }
    return {
      id,
      subject,
      description: `${contact.firstName} ${contact.lastName} reported: ${subject.toLowerCase()}.`,
      contactId: contact.id,
      accountId: contact.accountId,
      statusId: status.id,
      priorityId: priority.id,
      closedAt: status.kind === "closed" ? at(closedMs) : null,
      ownerId: by,
      ...authored(by, createdMs),
    };
  });

  // This morning: everyone has already made a few calls.
  for (const p of people) {
    const mine = contactRows.filter((c) => c.ownerId === p.id);
    for (let i = int(2, 4); i > 0; i--) {
      const contact = pick(mine);
      timeline.push({
        ...call(contact, p.id, REFERENCE_DAY + 8 * HOUR + int(0, 90) * MINUTE),
        callOutcome: "connected",
        durationSeconds: int(60, 500),
        direction: "outbound",
        body: said(contact),
        contactId: contact.id,
        accountId: contact.accountId,
      });
    }
  }

  // Last contact on the records the timeline is about.
  timeline.sort((a, b) => a.at - b.at);
  const latest = (
    row: { lastContactedAt: Date | null; lastInteractionType: string | null },
    e: Entry,
  ) => {
    row.lastContactedAt = at(e.at);
    row.lastInteractionType = e.type;
  };
  const byId = <T extends { id: string }>(rows: T[]) => new Map(rows.map((r) => [r.id, r]));
  const contactById = byId(contactRows);
  const accountById = byId(accountRows);
  const leadById = byId(leadRows);
  for (const e of timeline) {
    const contact = e.contactId ? contactById.get(e.contactId) : undefined;
    const account = e.accountId ? accountById.get(e.accountId) : undefined;
    const lead = e.leadId ? leadById.get(e.leadId) : undefined;
    for (const row of [contact, account, lead]) if (row) latest(row, e);
  }

  await insertInBatches(accountRows, (batch) => db.insert(accounts).values(batch));
  await insertInBatches(
    contactRows.map(({ createdMs: _, ...row }) => row),
    (batch) => db.insert(contacts).values(batch),
  );
  await insertInBatches(dealRows, (batch) => db.insert(deals).values(batch));
  await insertInBatches(leadRows, (batch) => db.insert(leads).values(batch));
  await insertInBatches(caseRows, (batch) => db.insert(cases).values(batch));
  await insertInBatches(
    timeline.map((e) => ({
      id: idAt(e.at),
      workspaceId,
      occurredAt: at(e.at),
      type: e.type,
      direction: e.direction ?? null,
      subject: e.subject ?? null,
      body: e.body,
      callOutcome: e.type === "call" ? (e.callOutcome ?? null) : null,
      durationSeconds: e.type === "call" ? (e.durationSeconds ?? null) : null,
      contactId: e.contactId ?? null,
      accountId: e.accountId ?? null,
      leadId: e.leadId ?? null,
      dealId: e.dealId ?? null,
      caseId: e.caseId ?? null,
      createdBy: e.by,
      updatedBy: e.by,
      createdAt: at(e.at),
      updatedAt: at(e.at),
    })),
    (batch) => db.insert(interactions).values(batch),
  );
  await insertInBatches(audit, (batch) => db.insert(auditLog).values(batch));
  await db.insert(tasks).values(demoTasks(people, contactRows, at, idAt));
}

/**
 * Each person's to-do list around the day of the run: two tasks later today, a callback missed
 * yesterday, a few for the coming days, and some done last week. Each callback is with a
 * different contact, so no slots overlap.
 */
function demoTasks(
  people: readonly DemoPerson[],
  contactRows: readonly {
    id: string;
    ownerId: string;
    firstName: string;
    lastName: string;
    accountId: string | null;
    workspaceId: string;
  }[],
  at: (ms: number) => Date,
  idAt: (ms: number) => string,
): (typeof tasks.$inferInsert)[] {
  return people.flatMap((p) => {
    const mine = contactRows.filter((c) => c.ownerId === p.id && c.accountId);
    const task = (
      contact: (typeof mine)[number] | undefined,
      title: string,
      dueMs: number,
      kind: "task" | "callback" = "task",
      done = false,
    ) => {
      if (!contact) throw new Error("the demo needs more contacts per person");
      return {
        id: idAt(dueMs),
        workspaceId: contact.workspaceId,
        kind,
        title,
        dueAt: at(dueMs),
        endsAt: kind === "callback" ? at(dueMs + 15 * MINUTE) : null,
        timezone: "Asia/Karachi",
        status: done ? ("done" as const) : ("open" as const),
        completedAt: done ? at(dueMs + 20 * MINUTE) : null,
        assignedTo: p.id,
        contactId: contact.id,
        accountId: contact.accountId,
        createdBy: p.id,
        updatedBy: p.id,
        createdAt: at(dueMs - 3 * DAY),
        updatedAt: at(dueMs - 3 * DAY),
      };
    };
    const name = (c: (typeof mine)[number] | undefined) =>
      c ? `${c.firstName} ${c.lastName}` : "";
    const [a, b, c, d, e, f, g] = [0, 1, 2, 3, 4, 5, 6].map(() => pick(mine));
    return [
      task(a, `Send ${name(a)} the quotation`, REFERENCE_DAY + 15 * HOUR),
      task(b, `Follow up on ${name(b)}'s samples`, REFERENCE_DAY + 16 * HOUR + 30 * MINUTE),
      task(c, `Call back ${name(c)}`, REFERENCE_DAY - DAY + 11 * HOUR, "callback"),
      task(d, `Call back ${name(d)}`, REFERENCE_DAY + DAY + 12 * HOUR, "callback"),
      task(e, `Confirm the delivery with ${name(e)}`, REFERENCE_DAY + 2 * DAY + 10 * HOUR),
      task(f, `Check in with ${name(f)}`, REFERENCE_DAY + 6 * DAY + 11 * HOUR),
      task(g, `Send ${name(g)} the price list`, REFERENCE_DAY - 4 * DAY + 10 * HOUR, "task", true),
      task(a, `Email ${name(a)} the catalogue`, REFERENCE_DAY - 6 * DAY + 14 * HOUR, "task", true),
    ];
  });
}
