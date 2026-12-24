import { sql } from "drizzle-orm";
import type { SafeSettings, SafeCounted } from "./safe";
import { bigint,
  pgTable, text, varchar, serial, timestamp, decimal, integer, boolean, jsonb, index,
  unique, uniqueIndex, primaryKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import {
  NOTIFICATION_EVENTS, TITLE_MAX, BODY_MAX, unknownFields, type MessageTemplates,
} from "./notificationTemplates";
import { PASSWORD_MAX_LENGTH, credentialProblem } from "./roles";
import { RESERVED_SLUGS } from "./domain";

export { credentialProblem } from "./roles";
export { NOTIFICATION_EVENTS, type NotificationEvent } from "./notificationTemplates";

export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// A company is one customer of TillVerify (it owns stores, employees, branding).
// NOTE: the database table is still called "store_groups" because that is what
// it started as; renaming would need a risky data migration for no benefit.
export const companies = pgTable("store_groups", {
  id: serial("id").primaryKey(),
  name: varchar("name").notNull().unique(),
  slug: varchar("slug").notNull().unique(),
  logo: text("logo"),
  primaryColor: varchar("primary_color").notNull().default('#1e5fb4'),
  // Set by the platform owner to suspend service. Nothing is deleted.
  pausedAt: timestamp("paused_at"),
  setupDone: jsonb("setup_done").$type<string[]>().notNull().default(sql`'[]'::jsonb`), // setup guide steps finished
  createdAt: timestamp("created_at").defaultNow(),
});

export const stores = pgTable("stores", {
  id: serial("id").primaryKey(),
  name: varchar("name").notNull(),
  companyId: integer("group_id"), // column is still named group_id (see note above)
  startingCash: decimal("starting_cash", { precision: 10, scale: 2 }).notNull().default('200.00'),
  tolerance: decimal("tolerance", { precision: 10, scale: 2 }).notNull().default('5.00'),
  requireManagerApproval: boolean("require_manager_approval").notNull().default(true),
  googleSheetId: text("google_sheet_id"),
  openDays: jsonb("open_days").$type<number[]>().notNull().default(sql`'[1,2,3,4,5]'::jsonb`), // 0 = Sunday
  safeSettings: jsonb("safe_settings").$type<SafeSettings>(), // null = the standard change fund
  pausedAt: timestamp("paused_at"), // suspended by the platform owner; its history is kept
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [unique("stores_company_name_unique").on(t.companyId, t.name)]);

export const employees = pgTable("employees", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: integer("company_id"), // null = platform owner
  loginId: varchar("login_id").notNull(),
  storeId: integer("store_id"), // DEPRECATED: replaced by employee_stores; kept so no column is dropped
  name: varchar("name").notNull(),
  email: varchar("email"), // work email, for Teams direct messages
  pinHash: varchar("pin_hash").notNull(),
  // 'employee' | 'manager' | 'company_admin' | 'owner' (one per company) | 'admin' (platform owner)
  role: text("role").notNull().default('employee'),
  active: boolean("active").notNull().default(true),
  // Two-step login (authenticator app). The secret is stored encrypted; recovery codes are stored hashed.
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  totpSecret: text("totp_secret"),
  totpLastStep: integer("totp_last_step"), // last 30-second step accepted, so a code can't be reused
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  // Set when someone else chose this PIN/password: they pick their own before doing anything else.
  mustChangePin: boolean("must_change_pin").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [
  unique("employees_company_login_unique").on(t.companyId, t.loginId),
  uniqueIndex("employees_platform_login_unique").on(t.loginId).where(sql`${t.companyId} IS NULL`),
  uniqueIndex("employees_one_owner_per_company").on(t.companyId).where(sql`${t.role} = 'owner'`),
]);

// What visitors send through the public "get in touch" form, kept in case the e-mail goes astray.
// Only the platform owner can read these.
export const inquiries = pgTable("inquiries", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  company: text("company").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull().default(''),
  stores: text("stores").notNull().default(''),
  message: text("message").notNull().default(''),
  emailed: boolean("emailed").notNull().default(false), // handed to the e-mail flow
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Passkeys (Face ID, Windows Hello and so on) that can stand in for the authenticator code.
export const passkeys = pgTable("passkeys", {
  id: serial("id").primaryKey(),
  employeeId: varchar("employee_id").notNull(),
  credentialId: text("credential_id").notNull().unique(),
  publicKey: text("public_key").notNull(),
  algorithm: integer("algorithm").notNull(),
  rpId: text("rp_id").notNull(), // the address it was made for
  name: text("name").notNull(),
  counter: bigint("counter", { mode: "number" }).notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  lastUsedAt: timestamp("last_used_at"),
}, (t) => [index("passkeys_employee_idx").on(t.employeeId)]);

// Each count of a store's safe. Kept as entered; only the reason can be added afterwards.
export const safeCounts = pgTable("safe_counts", {
  id: serial("id").primaryKey(),
  storeId: integer("store_id").notNull(),
  companyId: integer("company_id").notNull(),
  countedBy: varchar("counted_by").notNull(),
  countedByName: text("counted_by_name").notNull(),
  counts: jsonb("counts").$type<SafeCounted>().notNull(),
  total: decimal("total", { precision: 10, scale: 2 }).notNull(),
  expected: decimal("expected", { precision: 10, scale: 2 }).notNull(),
  note: text("note"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [index("safe_counts_store_idx").on(t.storeId)]);

// Extra companies an Owner or Company Admin may also work in (their own company is employees.company_id).
// Only the platform owner assigns these.
export const employeeCompanies = pgTable("employee_companies", {
  employeeId: varchar("employee_id").notNull(),
  companyId: integer("company_id").notNull(),
}, (t) => [primaryKey({ columns: [t.employeeId, t.companyId] })]);

// Who a company's notifications go to, besides each store's own managers: a Teams chat/channel or
// Slack channel or Google Chat space (a webhook link) or one person (their email, for a Teams direct message).
// Webhook links are secrets (anyone holding one can post there), so they are stored encrypted.
export const notificationDestinations = pgTable("notification_destinations", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull(),
  name: varchar("name").notNull(),
  kind: text("kind").notNull(), // 'teams' | 'slack' | 'gchat' | 'person'
  webhook: text("webhook"), // encrypted; channels only
  webhookHint: varchar("webhook_hint"), // shown on screen instead of the link
  email: varchar("email"), // people only
  events: jsonb("events").$type<string[]>().notNull(),
  storeIds: jsonb("store_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`), // empty = all stores
  includeAmounts: boolean("include_amounts").notNull().default(false), // no longer used; kept so nothing is dropped
  enabled: boolean("enabled").notNull().default(true),
  isBookkeeper: boolean("is_bookkeeper").notNull().default(false), // always told about voided deposits
  lastSentAt: timestamp("last_sent_at"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("notification_destinations_company_idx").on(t.companyId)]);

// One row per company: the Teams direct-message link, timing, wording, and what store managers get.
/** A date the whole company is closed, such as "2026-12-25". */
export interface ClosedDay {
  date: string;
  name: string;
}

export const notificationSettings = pgTable("notification_settings", {
  companyId: integer("company_id").primaryKey(),
  dmService: text("dm_service").notNull().default("teams"), // 'teams' | 'slack': how direct messages go out
  dmWebhook: text("dm_webhook"), // encrypted Teams flow link
  dmWebhookHint: varchar("dm_webhook_hint"),
  slackToken: text("slack_token"), // encrypted Slack bot token
  slackTokenHint: varchar("slack_token_hint"),
  timeZone: varchar("time_zone").notNull().default("America/Chicago"),
  reminderTime: varchar("reminder_time").notNull().default("10:00"),
  overdueTime: varchar("overdue_time").notNull().default("17:00"),
  closeByTime: varchar("close_by_time").notNull().default("20:00"),
  managerEvents: jsonb("manager_events").$type<string[]>().notNull()
    .default(sql`'["verify_needed","count_off","reminder","deposit_off","safe_due"]'::jsonb`),
  templates: jsonb("templates").$type<MessageTemplates>().notNull().default(sql`'{}'::jsonb`), // missing = default wording
  closedDays: jsonb("closed_days").$type<ClosedDay[]>().notNull().default(sql`'[]'::jsonb`), // holidays: nothing is sent
  dmLastSentAt: timestamp("dm_last_sent_at"),
  dmLastError: text("dm_last_error"),
});

// Remembers which timed messages have gone out, so a restart never sends one twice.
export const notificationLog = pgTable("notification_log", {
  key: text("key").primaryKey(),
  createdAt: timestamp("created_at").defaultNow(),
});

// Which stores an employee or manager works at (many-to-many).
export const employeeStores = pgTable("employee_stores", {
  employeeId: varchar("employee_id").notNull(),
  storeId: integer("store_id").notNull(),
}, (t) => [primaryKey({ columns: [t.employeeId, t.storeId] })]);

export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  companyLogo: text("company_logo"), // DEPRECATED: logos now live on the company
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

/** One approval or later correction of a deposit, with the values it replaced. */
export interface DepositChange {
  at: string;
  byId: string;
  byName: string;
  kind: "approval" | "correction";
  amount: number;
  reason: string;
  note: string | null;
  changes: { field: string; from: number; to: number }[];
}

/** One step in voiding a close: asked for, turned down, or done. */
export interface VoidEntry {
  at: string;
  byId: string;
  byName: string;
  action: "requested" | "declined" | "withdrawn" | "voided";
  reason: string | null;
}

export const reconciliations = pgTable("reconciliations", {
  id: serial("id").primaryKey(),
  userId: varchar("user_id").notNull(),
  userName: text("user_name").notNull(),
  storeId: integer("store_id"),
  storeName: text("store_name"),
  companyId: integer("company_id"),

  cashSales: decimal("cash_sales", { precision: 10, scale: 2 }).notNull(),
  checkSales: decimal("check_sales", { precision: 10, scale: 2 }).notNull(),
  cashOut: decimal("cash_out", { precision: 10, scale: 2 }).notNull(),
  startingCash: decimal("starting_cash", { precision: 10, scale: 2 }).notNull(),

  check1Date: text("check1_date"),
  check1Number: text("check1_number"),
  check1Name: text("check1_name"),
  check1Amount: decimal("check1_amount", { precision: 10, scale: 2 }).default('0.00'),

  check2Date: text("check2_date"),
  check2Number: text("check2_number"),
  check2Name: text("check2_name"),
  check2Amount: decimal("check2_amount", { precision: 10, scale: 2 }).default('0.00'),

  check3Date: text("check3_date"),
  check3Number: text("check3_number"),
  check3Name: text("check3_name"),
  check3Amount: decimal("check3_amount", { precision: 10, scale: 2 }).default('0.00'),

  hundreds: integer("hundreds").notNull().default(0),
  fifties: integer("fifties").notNull().default(0),
  twenties: integer("twenties").notNull().default(0),
  tens: integer("tens").notNull().default(0),
  fives: integer("fives").notNull().default(0),
  ones: integer("ones").notNull().default(0),
  quarters: integer("quarters").notNull().default(0),
  dimes: integer("dimes").notNull().default(0),
  nickels: integer("nickels").notNull().default(0),
  pennies: integer("pennies").notNull().default(0),

  cashCount: decimal("cash_count", { precision: 10, scale: 2 }).notNull(),
  expectedCash: decimal("expected_cash", { precision: 10, scale: 2 }).notNull(),
  difference: decimal("difference", { precision: 10, scale: 2 }).notNull(),

  notes: text("notes"),
  status: text("status").notNull().default('completed'),
  isSubmitted: boolean("is_submitted").notNull().default(false),
  submittedAt: timestamp("submitted_at"),

  // Flags for the manager's morning review
  // Set silently (employees are never told); managers see it in the morning review.
  needsReview: boolean("needs_review").notNull().default(false),
  checkMismatchOverride: boolean("check_mismatch_override").notNull().default(false),

  // Morning deposit verification: 'pending' (not counted) | 'verified' (matched) | 'awaiting_approval'
  // (counted, something is off) | 'approved' | 'not_required' | 'confirmed_off' (before approvals)
  verificationStatus: text("verification_status").notNull().default('pending'),
  verifiedAt: timestamp("verified_at"),
  verifiedBy: varchar("verified_by"),
  verifiedByName: text("verified_by_name"),
  verifyCount1: decimal("verify_count1", { precision: 10, scale: 2 }),
  verifyCount2: decimal("verify_count2", { precision: 10, scale: 2 }),
  verificationNote: text("verification_note"),

  // The amount the deposit was signed off at, and every change made while doing so
  approvedAt: timestamp("approved_at"),
  approvedBy: varchar("approved_by"),
  approvedByName: text("approved_by_name"),
  approvedAmount: decimal("approved_amount", { precision: 10, scale: 2 }),
  approvalReason: text("approval_reason"),
  approvalNote: text("approval_note"),
  changeLog: jsonb("change_log").$type<DepositChange[]>().notNull().default(sql`'[]'::jsonb`),

  // A close is never deleted. Voiding takes it out of reports and follow-ups but keeps all of it.
  voidStatus: text("void_status").notNull().default('none'), // 'none' | 'requested' | 'voided'
  voidRequestedBy: varchar("void_requested_by"),
  voidLog: jsonb("void_log").$type<VoidEntry[]>().notNull().default(sql`'[]'::jsonb`),

  createdAt: timestamp("created_at").notNull().defaultNow(),
});

// Vendor checks are deposited with the day's money but aren't in the POS, so
// they never count for or against the reconciliation.
export const vendorChecks = pgTable("vendor_checks", {
  id: serial("id").primaryKey(),
  reconciliationId: integer("reconciliation_id").notNull(),
  checkDate: text("check_date").notNull(),
  checkNumber: text("check_number").notNull(),
  name: text("name").notNull(),
  amount: decimal("amount", { precision: 10, scale: 2 }).notNull(),
}, (t) => [index("vendor_checks_reconciliation_idx").on(t.reconciliationId)]);

const loginIdSchema = z.string().regex(/^\d{1,8}$/, "Employee ID must be 1-8 digits");
// Which rule applies depends on the role, so the routes check it with credentialProblem().
const pinSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);
const assignableRole = z.enum(['employee', 'manager', 'company_admin', 'owner']);
const workEmail = z.union([z.literal(""), z.string().trim().email("That doesn't look like an email address").max(200)]);

export const insertEmployeeSchema = z.object({
  companyId: z.number().int().optional(), // platform owner must say which company
  loginId: loginIdSchema,
  name: z.string().min(1),
  email: workEmail.optional(), // Company Admins and the owner only
  role: assignableRole.default('employee'),
  storeIds: z.array(z.number().int()).default([]),
  extraCompanyIds: z.array(z.number().int()).default([]), // platform owner only; Owners and Company Admins
  active: z.boolean().optional(),
  pin: pinSchema,
});

export const updateEmployeeSchema = z.object({
  loginId: loginIdSchema.optional(),
  name: z.string().min(1).optional(),
  email: workEmail.optional(),
  role: assignableRole.optional(),
  storeIds: z.array(z.number().int()).optional(),
  extraCompanyIds: z.array(z.number().int()).optional(), // platform owner only
  active: z.boolean().optional(),
  pin: pinSchema.optional(),
  resetTwoFactor: z.boolean().optional(), // platform owner only: turn off someone's two-step login
});

const money = z.preprocess(
  (val) => String(val),
  z.string().regex(/^\d+(\.\d{1,2})?$/, "Enter a dollar amount"),
);

export const storeSchema = z.object({
  companyId: z.number().int().optional(), // platform owner must say which company
  name: z.string().min(1),
  startingCash: money,
  tolerance: money,
  requireManagerApproval: z.boolean(),
  googleSheetId: z.string().nullable().optional(),
  openDays: z.array(z.number().int().min(0).max(6)).optional(),
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #1e5fb4");

export const companySchema = z.object({
  name: z.string().min(1),
  // The link name is also the company's web address: <link name>.tillverify.com.
  slug: z.string().max(63, "Link name is too long")
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Link name can only use lowercase letters, numbers and dashes")
    .refine((name) => !RESERVED_SLUGS.includes(name), "That link name is reserved. Pick another one."),
});

// A new company can be given its Owner in the same step.
export const newCompanySchema = companySchema.extend({
  owner: z.object({
    name: z.string().trim().min(1, "Enter the Owner's name"),
    loginId: loginIdSchema,
    email: workEmail.optional(),
    pin: pinSchema,
  }).optional(),
});

export const companyBrandingSchema = z.object({
  logo: z.string().nullable().optional(),
  primaryColor: hexColor.optional(),
});

const messageTemplate = z.object({
  title: z.string().trim().min(1, "Every message needs a title").max(TITLE_MAX),
  body: z.string().max(BODY_MAX, "That message is too long"),
});

const messageTemplates = z
  .record(z.enum(NOTIFICATION_EVENTS), messageTemplate)
  .superRefine((templates, ctx) => {
    for (const event of NOTIFICATION_EVENTS) {
      const template = templates[event];
      const unknown = template ? unknownFields(event, template) : [];
      if (unknown.length) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: `{${unknown[0]}} can't be used in this message` });
      }
    }
  });

export const notificationSchema = z.object({
  companyId: z.number().int().optional(), // platform owner must say which company
  name: z.string().trim().min(1, "Give it a name").max(60),
  kind: z.enum(['teams', 'slack', 'gchat', 'person']),
  webhookUrl: z.string().trim().max(2000).optional(), // channels: required when adding; blank keeps the current one
  email: workEmail.optional(), // people
  events: z.array(z.enum(NOTIFICATION_EVENTS)).optional(), // left out keeps the current ticks
  storeIds: z.array(z.number().int()).default([]),
  enabled: z.boolean().default(true),
  isBookkeeper: z.boolean().optional(), // Company Owner or platform owner only
});

const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a time like 17:00");
const timeZoneName = z.string().max(64).refine((zone) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}, "Unknown time zone");

export const notificationSettingsSchema = z.object({
  companyId: z.number().int().optional(),
  dmService: z.enum(['teams', 'slack']).optional(),
  dmWebhookUrl: z.string().trim().max(2000).nullable().optional(), // null removes it
  slackToken: z.string().trim().max(300).nullable().optional(), // null removes it
  timeZone: timeZoneName.optional(),
  reminderTime: clockTime.optional(),
  overdueTime: clockTime.optional(),
  closeByTime: clockTime.optional(),
  managerEvents: z.array(z.enum(NOTIFICATION_EVENTS)).optional(),
  templates: messageTemplates.optional(),
  closedDays: z.array(z.object({
    date: z.string().refine((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(`${d}T00:00:00Z`).toJSON()?.startsWith(d) === true, "Pick a date"),
    name: z.string().trim().max(60),
  })).max(200).optional(),
});

export const vendorCheckSchema = z.object({
  checkDate: z.string().min(1, "Vendor check date is required"),
  checkNumber: z.string().trim().min(1, "Vendor check number is required"),
  name: z.string().trim().min(1, "Vendor name is required"),
  amount: z.coerce.number().positive("Vendor check amount must be more than $0"),
});

export const verifySchema = z.object({
  count1: z.coerce.number().min(0),
  count2: z.coerce.number().min(0).optional(),
  note: z.string().optional(),
});

const dollars = z.coerce.number().min(0, "Amounts can't be negative").max(99_999_999);

export const approveSchema = z.object({
  amount: dollars,
  reason: z.enum(["counting_error", "tm_entry_error", "money_missing", "other"], {
    errorMap: () => ({ message: "Pick a reason" }),
  }),
  note: z.string().trim().max(500).optional(),
  // Typos being fixed; anything left out stays as it was
  cashSales: dollars.optional(),
  checkSales: dollars.optional(),
  cashOut: dollars.optional(),
  check1Amount: dollars.optional(),
  check2Amount: dollars.optional(),
  check3Amount: dollars.optional(),
  vendorChecks: z.array(z.object({ id: z.number().int(), amount: dollars })).max(50).optional(),
}).refine((v) => v.reason !== "other" || !!v.note, { message: "Add a note to explain", path: ["note"] });

export const voidSchema = z.object({
  reason: z.string().trim().min(3, "Say why it should be voided").max(500),
});
export const voidDecisionSchema = z.object({ approve: z.boolean() });

export const insertReconciliationSchema = createInsertSchema(reconciliations).omit({
  id: true,
  createdAt: true,
  // Only approval sets these
  approvedAt: true,
  approvedBy: true,
  approvedByName: true,
  approvedAmount: true,
  approvalReason: true,
  approvalNote: true,
  changeLog: true,
  // Only voiding sets these
  voidStatus: true,
  voidRequestedBy: true,
  voidLog: true,
}).extend({
  cashSales: z.preprocess((val) => String(val), z.string()),
  checkSales: z.preprocess((val) => String(val), z.string()),
  cashOut: z.preprocess((val) => String(val), z.string()),
  startingCash: z.preprocess((val) => String(val), z.string()),
  cashCount: z.preprocess((val) => String(val), z.string()),
  expectedCash: z.preprocess((val) => String(val), z.string()),
  difference: z.preprocess((val) => String(val), z.string()),
  check1Amount: z.preprocess((val) => val ? String(val) : '0.00', z.string().optional()),
  check2Amount: z.preprocess((val) => val ? String(val) : '0.00', z.string().optional()),
  check3Amount: z.preprocess((val) => val ? String(val) : '0.00', z.string().optional()),
});

export type Company = typeof companies.$inferSelect;
export type SavedInquiry = typeof inquiries.$inferSelect;
export type SafeCount = typeof safeCounts.$inferSelect;
export type Passkey = typeof passkeys.$inferSelect;
export type Store = typeof stores.$inferSelect;
export type StoreInput = z.infer<typeof storeSchema>;
export type Employee = typeof employees.$inferSelect;
export type PublicEmployee = Omit<Employee, 'pinHash' | 'totpSecret' | 'totpLastStep' | 'recoveryCodes'>;
export type NotificationDestination = typeof notificationDestinations.$inferSelect;
export type NotificationSettings = typeof notificationSettings.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type UpdateEmployee = z.infer<typeof updateEmployeeSchema>;
export type VendorCheck = typeof vendorChecks.$inferSelect;
export type VendorCheckInput = z.infer<typeof vendorCheckSchema>;
export type Reconciliation = typeof reconciliations.$inferSelect;
export type InsertReconciliation = z.infer<typeof insertReconciliationSchema>;
export type ReconciliationWithVendorChecks = Reconciliation & {
  vendorChecks: VendorCheck[];
  vendorCheckTotal: number;
};

export type { Role } from "./roles";
