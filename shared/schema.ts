import { sql } from "drizzle-orm";
import {
  pgTable, text, varchar, serial, timestamp, decimal, integer, boolean, jsonb, index,
  unique, uniqueIndex, primaryKey,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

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
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [unique("stores_company_name_unique").on(t.companyId, t.name)]);

export const employees = pgTable("employees", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  companyId: integer("company_id"), // null = platform owner
  loginId: varchar("login_id").notNull(),
  storeId: integer("store_id"), // DEPRECATED: replaced by employee_stores; kept so no column is dropped
  name: varchar("name").notNull(),
  pinHash: varchar("pin_hash").notNull(),
  // 'employee' | 'manager' | 'company_admin' | 'admin' (admin = platform owner)
  role: text("role").notNull().default('employee'),
  active: boolean("active").notNull().default(true),
  // Two-step login (authenticator app). The secret is stored encrypted; recovery codes are stored hashed.
  totpEnabled: boolean("totp_enabled").notNull().default(false),
  totpSecret: text("totp_secret"),
  totpLastStep: integer("totp_last_step"), // last 30-second step accepted, so a code can't be reused
  recoveryCodes: jsonb("recovery_codes").$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
}, (t) => [
  unique("employees_company_login_unique").on(t.companyId, t.loginId),
  uniqueIndex("employees_platform_login_unique").on(t.loginId).where(sql`${t.companyId} IS NULL`),
]);

// Extra companies a Company Admin may also work in (their own company is employees.company_id).
// Only the platform owner assigns these.
export const employeeCompanies = pgTable("employee_companies", {
  employeeId: varchar("employee_id").notNull(),
  companyId: integer("company_id").notNull(),
}, (t) => [primaryKey({ columns: [t.employeeId, t.companyId] })]);

// Where a company's notifications go (a Teams chat/channel or a Slack channel).
// The webhook link is a secret (anyone holding it can post there), so it is stored encrypted.
export const notificationDestinations = pgTable("notification_destinations", {
  id: serial("id").primaryKey(),
  companyId: integer("company_id").notNull(),
  name: varchar("name").notNull(),
  kind: text("kind").notNull(), // 'teams' | 'slack'
  webhook: text("webhook").notNull(), // encrypted
  webhookHint: varchar("webhook_hint").notNull(), // shown on screen instead of the link
  events: jsonb("events").$type<string[]>().notNull(),
  storeIds: jsonb("store_ids").$type<number[]>().notNull().default(sql`'[]'::jsonb`), // empty = all stores
  includeAmounts: boolean("include_amounts").notNull().default(false),
  enabled: boolean("enabled").notNull().default(true),
  lastSentAt: timestamp("last_sent_at"),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow(),
}, (t) => [index("notification_destinations_company_idx").on(t.companyId)]);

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

  // Morning deposit verification: 'pending' | 'verified' | 'confirmed_off' | 'not_required'
  verificationStatus: text("verification_status").notNull().default('pending'),
  verifiedAt: timestamp("verified_at"),
  verifiedBy: varchar("verified_by"),
  verifiedByName: text("verified_by_name"),
  verifyCount1: decimal("verify_count1", { precision: 10, scale: 2 }),
  verifyCount2: decimal("verify_count2", { precision: 10, scale: 2 }),
  verificationNote: text("verification_note"),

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
// A login secret is a 4-5 digit PIN for everyone. Admin-level logins (platform owner and
// company admins) may use a longer password instead. Both are stored as a bcrypt hash.
// bcrypt only looks at the first 72 characters, so that is the longest we allow.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
export const MAY_USE_PASSWORD = ['admin', 'company_admin'];

export function credentialProblem(role: string, value: string): string | null {
  if (/^\d{4,5}$/.test(value)) return null;
  if (MAY_USE_PASSWORD.includes(role)) {
    if (value.length < PASSWORD_MIN_LENGTH || value.length > PASSWORD_MAX_LENGTH) {
      return `Use a 4-5 digit PIN, or a password of ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters.`;
    }
    return null;
  }
  return "PIN must be 4-5 digits";
}

// Which rule applies depends on the role, so the routes check it with credentialProblem().
const pinSchema = z.string().min(1).max(PASSWORD_MAX_LENGTH);
const assignableRole = z.enum(['employee', 'manager', 'company_admin']);

export const insertEmployeeSchema = z.object({
  companyId: z.number().int().optional(), // platform owner must say which company
  loginId: loginIdSchema,
  name: z.string().min(1),
  role: assignableRole.default('employee'),
  storeIds: z.array(z.number().int()).default([]),
  extraCompanyIds: z.array(z.number().int()).default([]), // platform owner only; Company Admins only
  active: z.boolean().optional(),
  pin: pinSchema,
});

export const updateEmployeeSchema = z.object({
  loginId: loginIdSchema.optional(),
  name: z.string().min(1).optional(),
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
});

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Color must look like #1e5fb4");

export const companySchema = z.object({
  name: z.string().min(1),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Link name can only use lowercase letters, numbers and dashes"),
});

export const companyBrandingSchema = z.object({
  logo: z.string().nullable().optional(),
  primaryColor: hexColor.optional(),
});

export const NOTIFICATION_EVENTS = ['verify_needed', 'count_off', 'deposit_off', 'vendor_check'] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export const notificationSchema = z.object({
  companyId: z.number().int().optional(), // platform owner must say which company
  name: z.string().trim().min(1, "Give it a name").max(60),
  kind: z.enum(['teams', 'slack']),
  webhookUrl: z.string().trim().max(2000).optional(), // required when adding; blank keeps the current one
  events: z.array(z.enum(NOTIFICATION_EVENTS)).min(1, "Pick at least one thing to be notified about"),
  storeIds: z.array(z.number().int()).default([]),
  includeAmounts: z.boolean().default(false),
  enabled: z.boolean().default(true),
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

export const insertReconciliationSchema = createInsertSchema(reconciliations).omit({
  id: true,
  createdAt: true,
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
export type Store = typeof stores.$inferSelect;
export type StoreInput = z.infer<typeof storeSchema>;
export type Employee = typeof employees.$inferSelect;
export type PublicEmployee = Omit<Employee, 'pinHash' | 'totpSecret' | 'totpLastStep' | 'recoveryCodes'>;
export type NotificationDestination = typeof notificationDestinations.$inferSelect;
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

export type Role = 'employee' | 'manager' | 'company_admin' | 'admin';
