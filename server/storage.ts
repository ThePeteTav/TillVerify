import { and, desc, eq, gte, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "./db";
import {
  employees, employeeStores, employeeCompanies, notificationDestinations, notificationSettings, notificationLog,
  reconciliations, stores, companies, vendorChecks,
  type Employee,
  type NotificationDestination,
  type NotificationSettings,
  type PublicEmployee,
  type UpdateEmployee,
  type Reconciliation,
  type InsertReconciliation,
  type ReconciliationWithVendorChecks,
  type Store,
  type Company,
  type StoreInput,
  type VendorCheckInput,
  inquiries, type SavedInquiry,
  safeCounts, type SafeCount,
  passkeys, type Passkey,
} from "@shared/schema";
import type { SafeSettings } from "@shared/safe";
import { seesWholeCompany } from "@shared/roles";

export type StoreRef = { id: number; name: string };
export type EmployeeView = PublicEmployee & { companyName: string | null; stores: StoreRef[]; extraCompanyIds: number[] };
export type StoreWithCompany = Store & { companyName: string | null };

export interface NewEmployee {
  companyId: number | null;
  loginId: string;
  name: string;
  role: string;
  storeIds?: number[];
  extraCompanyIds?: number[];
  active?: boolean;
  pin: string;
  mustChangePin?: boolean;
  email?: string;
}

export interface ReconciliationFilter {
  companyId?: number;
  storeIds?: number[];
  from?: Date;
  to?: Date;
  limit?: number;
  pendingReview?: boolean; // waiting on someone: a count, an approval or a decision on a void
  includeVoided?: boolean; // voided closes are left out unless asked for
}

function toPublic(employee: Employee): PublicEmployee {
  const { pinHash, totpSecret, totpLastStep, recoveryCodes, ...rest } = employee;
  return rest;
}

const cents = (value: string | number | null | undefined) => Math.round(parseFloat(String(value ?? 0)) * 100) / 100;

export class DatabaseStorage {
  // ---- Companies ----

  async getCompanies(ids?: number[]): Promise<Company[]> {
    if (ids && ids.length === 0) return [];
    return db.select().from(companies).where(ids ? inArray(companies.id, ids) : undefined).orderBy(companies.name);
  }

  async getCompany(id: number): Promise<Company | undefined> {
    const [row] = await db.select().from(companies).where(eq(companies.id, id));
    return row;
  }

  async setCompanyPaused(id: number, paused: boolean): Promise<Company | undefined> {
    const [row] = await db.update(companies).set({ pausedAt: paused ? new Date() : null }).where(eq(companies.id, id)).returning();
    return row;
  }

  async setSetupDone(id: number, steps: string[]): Promise<void> {
    await db.update(companies).set({ setupDone: steps }).where(eq(companies.id, id));
  }

  async getCompanyBySlug(slug: string): Promise<Company | undefined> {
    const [row] = await db.select().from(companies).where(eq(companies.slug, slug));
    return row;
  }

  async createCompany(input: { name: string; slug: string }): Promise<Company> {
    const [created] = await db.insert(companies).values(input).returning();
    return created;
  }

  async updateCompany(
    id: number,
    patch: Partial<{ name: string; slug: string; logo: string | null; primaryColor: string }>,
  ): Promise<Company | undefined> {
    if (Object.keys(patch).length === 0) return this.getCompany(id);
    const [updated] = await db.update(companies).set(patch).where(eq(companies.id, id)).returning();
    return updated;
  }

  async companyHasData(id: number): Promise<boolean> {
    const [s] = await db.select({ n: sql<number>`count(*)::int` }).from(stores).where(eq(stores.companyId, id));
    const [e] = await db.select({ n: sql<number>`count(*)::int` }).from(employees).where(eq(employees.companyId, id));
    const [v] = await db.select({ n: sql<number>`count(*)::int` }).from(employeeCompanies).where(eq(employeeCompanies.companyId, id));
    return s.n > 0 || e.n > 0 || v.n > 0;
  }

  async deleteCompany(id: number): Promise<void> {
    await db.delete(notificationDestinations).where(eq(notificationDestinations.companyId, id));
    await db.delete(companies).where(eq(companies.id, id));
  }

  // ---- Notifications ----

  async getNotificationDestinations(companyId: number): Promise<NotificationDestination[]> {
    return db.select().from(notificationDestinations).where(eq(notificationDestinations.companyId, companyId)).orderBy(notificationDestinations.id);
  }

  async getNotificationDestination(id: number): Promise<NotificationDestination | undefined> {
    const [row] = await db.select().from(notificationDestinations).where(eq(notificationDestinations.id, id));
    return row;
  }

  async createNotificationDestination(input: typeof notificationDestinations.$inferInsert): Promise<NotificationDestination> {
    const [row] = await db.insert(notificationDestinations).values(input).returning();
    return row;
  }

  async updateNotificationDestination(
    id: number,
    patch: Partial<typeof notificationDestinations.$inferInsert>,
  ): Promise<NotificationDestination | undefined> {
    const [row] = await db.update(notificationDestinations).set(patch).where(eq(notificationDestinations.id, id)).returning();
    return row;
  }

  async deleteNotificationDestination(id: number): Promise<void> {
    await db.delete(notificationDestinations).where(eq(notificationDestinations.id, id));
  }

  /** The company's notification settings; one with the defaults until something is saved. */
  async getNotificationSettings(companyId: number): Promise<NotificationSettings> {
    const [row] = await db.select().from(notificationSettings).where(eq(notificationSettings.companyId, companyId));
    if (row) return row;
    await db.insert(notificationSettings).values({ companyId }).onConflictDoNothing();
    return this.getNotificationSettings(companyId);
  }

  async updateNotificationSettings(
    companyId: number,
    patch: Partial<typeof notificationSettings.$inferInsert>,
  ): Promise<NotificationSettings> {
    await this.getNotificationSettings(companyId);
    if (Object.keys(patch).length) {
      await db.update(notificationSettings).set(patch).where(eq(notificationSettings.companyId, companyId));
    }
    return this.getNotificationSettings(companyId);
  }

  /** True the first time a key is claimed, so each timed message goes out once. */
  async claimNotification(key: string): Promise<boolean> {
    const rows = await db.insert(notificationLog).values({ key }).onConflictDoNothing().returning();
    return rows.length > 0;
  }

  /** The people who get a store's "store manager" messages: its active managers, with their work email if set. */
  async getStoreManagers(storeId: number): Promise<{ name: string; email: string | null }[]> {
    return db
      .select({ name: employees.name, email: employees.email })
      .from(employeeStores)
      .innerJoin(employees, eq(employees.id, employeeStores.employeeId))
      .where(and(eq(employeeStores.storeId, storeId), eq(employees.role, "manager"), eq(employees.active, true)));
  }

  // Belongs to the company, or was assigned to it from another one.
  private inCompany(companyId: number) {
    const assigned = db.select({ id: employeeCompanies.employeeId }).from(employeeCompanies).where(eq(employeeCompanies.companyId, companyId));
    return or(eq(employees.companyId, companyId), inArray(employees.id, assigned))!;
  }

  async getCompanyOwner(companyId: number): Promise<Employee | undefined> {
    const [row] = await db.select().from(employees).where(and(this.inCompany(companyId), eq(employees.role, "owner")));
    return row;
  }

  /** Work emails of the people who can decide on a void: the Owner and Company Admins. */
  async getVoidApproverEmails(companyId: number): Promise<string[]> {
    const rows = await db
      .select({ email: employees.email })
      .from(employees)
      .where(and(this.inCompany(companyId), inArray(employees.role, ["owner", "company_admin"]), eq(employees.active, true)));
    return rows.flatMap((r) => (r.email ? [r.email] : []));
  }

  // ---- Stores ----

  async getStores(filter: { companyId?: number; storeIds?: number[] } = {}): Promise<StoreWithCompany[]> {
    if (filter.storeIds && filter.storeIds.length === 0) return [];
    const conditions = [];
    if (filter.companyId !== undefined) conditions.push(eq(stores.companyId, filter.companyId));
    if (filter.storeIds) conditions.push(inArray(stores.id, filter.storeIds));
    const rows = await db
      .select({ store: stores, companyName: companies.name })
      .from(stores)
      .leftJoin(companies, eq(stores.companyId, companies.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(stores.name);
    return rows.map((r) => ({ ...r.store, companyName: r.companyName }));
  }

  async getStore(id: number): Promise<Store | undefined> {
    const [store] = await db.select().from(stores).where(eq(stores.id, id));
    return store;
  }

  async createStore(companyId: number, input: StoreInput): Promise<Store> {
    const { companyId: _ignored, ...rest } = input;
    const [created] = await db
      .insert(stores)
      .values({ ...rest, companyId, googleSheetId: input.googleSheetId || null })
      .returning();
    return created;
  }

  async updateStore(id: number, input: StoreInput): Promise<Store | undefined> {
    const { companyId: _ignored, ...rest } = input;
    const [updated] = await db
      .update(stores)
      .set({ ...rest, googleSheetId: input.googleSheetId || null })
      .where(eq(stores.id, id))
      .returning();
    return updated;
  }

  async setStorePaused(id: number, paused: boolean): Promise<Store | undefined> {
    const [updated] = await db.update(stores).set({ pausedAt: paused ? new Date() : null }).where(eq(stores.id, id)).returning();
    return updated;
  }

  async countEmployeesInStore(storeId: number): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(employeeStores)
      .where(eq(employeeStores.storeId, storeId));
    return row.count;
  }

  async deleteStore(id: number): Promise<void> {
    await db.delete(stores).where(eq(stores.id, id));
  }

  // ---- Employees ----

  async getEmployee(id: string): Promise<Employee | undefined> {
    const [employee] = await db.select().from(employees).where(eq(employees.id, id));
    return employee;
  }

  async getEmployeeStoreIds(employeeId: string): Promise<number[]> {
    const rows = await db.select({ id: employeeStores.storeId }).from(employeeStores).where(eq(employeeStores.employeeId, employeeId));
    return rows.map((r) => r.id);
  }

  /** Extra companies (besides their own) an Owner or Company Admin has been assigned to. */
  async getExtraCompanyIds(employeeId: string): Promise<number[]> {
    const rows = await db.select({ id: employeeCompanies.companyId }).from(employeeCompanies).where(eq(employeeCompanies.employeeId, employeeId));
    return rows.map((r) => r.id);
  }

  /** Every company this person may work in: their own, plus assigned extras for an Owner or Company Admin. */
  async getAccessibleCompanyIds(employee: Employee): Promise<number[]> {
    if (!employee.companyId) return [];
    if (!seesWholeCompany(employee.role)) return [employee.companyId];
    return [employee.companyId, ...(await this.getExtraCompanyIds(employee.id))];
  }

  /**
   * An Employee ID has to be unique inside a company, counting both the people who belong to it
   * and Company Admins from elsewhere who were assigned to it. True if another person already uses it.
   */
  async loginIdTakenIn(companyId: number, loginId: string, exceptEmployeeId?: string): Promise<boolean> {
    const home = await db.select({ id: employees.id }).from(employees).where(and(eq(employees.companyId, companyId), eq(employees.loginId, loginId)));
    const visiting = await db
      .select({ id: employees.id })
      .from(employeeCompanies)
      .innerJoin(employees, eq(employees.id, employeeCompanies.employeeId))
      .where(and(eq(employeeCompanies.companyId, companyId), eq(employees.loginId, loginId)));
    return [...home, ...visiting].some((r) => r.id !== exceptEmployeeId);
  }

  /** Stores this person can reconcile for / see: all company stores for a company admin, assigned ones otherwise. */
  /** The stores a person can work in. Paused ones are left out unless asked for. */
  async getStoresForEmployee(employee: Employee, includePaused = false): Promise<Store[]> {
    const all = await this.assignedStores(employee);
    return includePaused ? all : all.filter((s) => !s.pausedAt);
  }

  private async assignedStores(employee: Employee): Promise<Store[]> {
    if (employee.role === "admin" || !employee.companyId) return [];
    if (seesWholeCompany(employee.role)) return this.getStores({ companyId: employee.companyId });
    const ids = await this.getEmployeeStoreIds(employee.id);
    return this.getStores({ storeIds: ids, companyId: employee.companyId });
  }

  private async attachStores(rows: { employee: Employee; companyName: string | null }[]): Promise<EmployeeView[]> {
    if (rows.length === 0) return [];
    const links = await db
      .select({ employeeId: employeeStores.employeeId, id: stores.id, name: stores.name })
      .from(employeeStores)
      .innerJoin(stores, eq(employeeStores.storeId, stores.id))
      .where(inArray(employeeStores.employeeId, rows.map((r) => r.employee.id)))
      .orderBy(stores.name);
    const extras = await db
      .select()
      .from(employeeCompanies)
      .where(inArray(employeeCompanies.employeeId, rows.map((r) => r.employee.id)));
    return rows.map((r) => ({
      ...toPublic(r.employee),
      companyName: r.companyName,
      stores: links.filter((l) => l.employeeId === r.employee.id).map((l) => ({ id: l.id, name: l.name })),
      extraCompanyIds: extras.filter((x) => x.employeeId === r.employee.id).map((x) => x.companyId),
    }));
  }

  /**
   * companyId limits to one company (including Company Admins from other companies who were assigned to it,
   * so nobody with access is hidden); storeIds limits to people assigned to at least one of those stores.
   */
  async getAllEmployees(filter: { companyId?: number; storeIds?: number[] } = {}): Promise<EmployeeView[]> {
    if (filter.storeIds && filter.storeIds.length === 0) return [];
    const conditions = [];
    if (filter.companyId !== undefined) {
      conditions.push(
        filter.storeIds
          ? eq(employees.companyId, filter.companyId)
          : or(
              eq(employees.companyId, filter.companyId),
              inArray(employees.id, db.select({ id: employeeCompanies.employeeId }).from(employeeCompanies).where(eq(employeeCompanies.companyId, filter.companyId))),
            ),
      );
    }
    if (filter.storeIds) {
      const linked = await db
        .selectDistinct({ id: employeeStores.employeeId })
        .from(employeeStores)
        .where(inArray(employeeStores.storeId, filter.storeIds));
      if (linked.length === 0) return [];
      conditions.push(inArray(employees.id, linked.map((l) => l.id)));
    }
    const rows = await db
      .select({ employee: employees, companyName: companies.name })
      .from(employees)
      .leftJoin(companies, eq(employees.companyId, companies.id))
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(employees.loginId);
    return this.attachStores(rows);
  }

  async getEmployeeView(id: string): Promise<EmployeeView | undefined> {
    const rows = await db
      .select({ employee: employees, companyName: companies.name })
      .from(employees)
      .leftJoin(companies, eq(employees.companyId, companies.id))
      .where(eq(employees.id, id));
    return (await this.attachStores(rows))[0];
  }

  async createEmployee(input: NewEmployee): Promise<EmployeeView> {
    const pinHash = await bcrypt.hash(input.pin, 12);
    const id = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(employees)
        .values({
          companyId: input.companyId,
          loginId: input.loginId,
          name: input.name,
          email: input.email || null,
          role: input.role,
          active: input.active ?? true,
          pinHash,
          mustChangePin: input.mustChangePin ?? false,
        })
        .returning();
      if (input.storeIds?.length) {
        await tx.insert(employeeStores).values(input.storeIds.map((storeId) => ({ employeeId: created.id, storeId })));
      }
      if (input.extraCompanyIds?.length) {
        await tx.insert(employeeCompanies).values(input.extraCompanyIds.map((companyId) => ({ employeeId: created.id, companyId })));
      }
      return created.id;
    });
    return (await this.getEmployeeView(id))!;
  }

  async updateEmployee(id: string, updates: UpdateEmployee & { mustChangePin?: boolean }): Promise<EmployeeView | undefined> {
    const patch: Partial<typeof employees.$inferInsert> = { updatedAt: new Date() };
    if (updates.loginId !== undefined) patch.loginId = updates.loginId;
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.email !== undefined) patch.email = updates.email || null;
    if (updates.role !== undefined) patch.role = updates.role;
    if (updates.active !== undefined) patch.active = updates.active;
    if (updates.pin !== undefined) patch.pinHash = await bcrypt.hash(updates.pin, 12);
    if (updates.mustChangePin !== undefined) patch.mustChangePin = updates.mustChangePin;
    if (updates.resetTwoFactor) Object.assign(patch, { totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] });

    const found = await db.transaction(async (tx) => {
      const [updated] = await tx.update(employees).set(patch).where(eq(employees.id, id)).returning();
      if (!updated) return false;
      if (updates.resetTwoFactor) await tx.delete(passkeys).where(eq(passkeys.employeeId, id));
      if (updates.storeIds !== undefined) {
        await tx.delete(employeeStores).where(eq(employeeStores.employeeId, id));
        if (updates.storeIds.length) {
          await tx.insert(employeeStores).values(updates.storeIds.map((storeId) => ({ employeeId: id, storeId })));
        }
      }
      // Only Owners and Company Admins can work in several companies; anyone else loses the extras.
      const extras = seesWholeCompany(updated.role) ? updates.extraCompanyIds : [];
      if (extras !== undefined) {
        await tx.delete(employeeCompanies).where(eq(employeeCompanies.employeeId, id));
        if (extras.length) {
          await tx.insert(employeeCompanies).values(extras.map((companyId) => ({ employeeId: id, companyId })));
        }
      }
      return true;
    });
    return found ? this.getEmployeeView(id) : undefined;
  }

  async deleteEmployee(id: string): Promise<void> {
    await db.transaction(async (tx) => {
      await tx.delete(employeeStores).where(eq(employeeStores.employeeId, id));
      await tx.delete(employeeCompanies).where(eq(employeeCompanies.employeeId, id));
      await tx.delete(passkeys).where(eq(passkeys.employeeId, id));
      await tx.delete(employees).where(eq(employees.id, id));
    });
  }

  /**
   * companyId null = the platform owner's own login on the main page. Otherwise a person belongs to that
   * company, or is a Company Admin who was assigned to it.
   */
  async verifyLogin(companyId: number | null, loginId: string, pin: string): Promise<Employee | undefined> {
    const inCompany =
      companyId === null
        ? isNull(employees.companyId)
        : or(
            eq(employees.companyId, companyId),
            and(
              inArray(employees.role, ["owner", "company_admin"]),
              inArray(employees.id, db.select({ id: employeeCompanies.employeeId }).from(employeeCompanies).where(eq(employeeCompanies.companyId, companyId))),
            ),
          );
    const [employee] = await db.select().from(employees).where(and(eq(employees.loginId, loginId), inCompany));
    if (!employee || !employee.active) return undefined;
    const matches = await bcrypt.compare(pin, employee.pinHash);
    return matches ? employee : undefined;
  }

  // ---- Two-step login ----

  async enableTwoFactor(id: string, encryptedSecret: string, hashedRecoveryCodes: string[], step: number): Promise<void> {
    await db
      .update(employees)
      .set({ totpEnabled: true, totpSecret: encryptedSecret, totpLastStep: step, recoveryCodes: hashedRecoveryCodes, updatedAt: new Date() })
      .where(eq(employees.id, id));
  }

  async disableTwoFactor(id: string): Promise<void> {
    await db.delete(passkeys).where(eq(passkeys.employeeId, id));
    await db
      .update(employees)
      .set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [], updatedAt: new Date() })
      .where(eq(employees.id, id));
  }

  /** Marks a 30-second step as used, but only if it is newer than the last one. Returns false on a replay. */
  async useTotpStep(id: string, step: number): Promise<boolean> {
    const updated = await db
      .update(employees)
      .set({ totpLastStep: step })
      .where(and(eq(employees.id, id), sql`(${employees.totpLastStep} IS NULL OR ${employees.totpLastStep} < ${step})`))
      .returning({ id: employees.id });
    return updated.length > 0;
  }

  async setRecoveryCodes(id: string, hashed: string[]): Promise<void> {
    await db.update(employees).set({ recoveryCodes: hashed }).where(eq(employees.id, id));
  }

  /** Turns off two-step login for the platform owner(s); used by the RESET_OWNER_2FA recovery switch. */
  async disableTwoFactorForOwners(): Promise<number> {
    const rows = await db
      .update(employees)
      .set({ totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [] })
      .where(and(isNull(employees.companyId), eq(employees.role, "admin"), eq(employees.totpEnabled, true)))
      .returning({ id: employees.id });
    for (const row of rows) await db.delete(passkeys).where(eq(passkeys.employeeId, row.id));
    return rows.length;
  }

  // ---- Reconciliations ----

  private async attachVendorChecks(rows: Reconciliation[]): Promise<ReconciliationWithVendorChecks[]> {
    if (rows.length === 0) return [];
    const checks = await db
      .select()
      .from(vendorChecks)
      .where(inArray(vendorChecks.reconciliationId, rows.map((r) => r.id)))
      .orderBy(vendorChecks.id);
    return rows.map((r) => {
      const mine = checks.filter((c) => c.reconciliationId === r.id);
      return { ...r, vendorChecks: mine, vendorCheckTotal: cents(mine.reduce((sum, c) => sum + parseFloat(c.amount), 0)) };
    });
  }

  async createReconciliation(input: InsertReconciliation, vendor: VendorCheckInput[] = []): Promise<ReconciliationWithVendorChecks> {
    const id = await db.transaction(async (tx) => {
      const [created] = await tx.insert(reconciliations).values(input).returning();
      if (vendor.length) {
        await tx.insert(vendorChecks).values(
          vendor.map((v) => ({
            reconciliationId: created.id,
            checkDate: v.checkDate,
            checkNumber: v.checkNumber,
            name: v.name,
            amount: v.amount.toFixed(2),
          })),
        );
      }
      return created.id;
    });
    return (await this.getReconciliation(id))!;
  }

  async getReconciliation(id: number): Promise<ReconciliationWithVendorChecks | undefined> {
    const [row] = await db.select().from(reconciliations).where(eq(reconciliations.id, id));
    return row ? (await this.attachVendorChecks([row]))[0] : undefined;
  }

  async getReconciliations(filter: ReconciliationFilter = {}): Promise<ReconciliationWithVendorChecks[]> {
    if (filter.storeIds && filter.storeIds.length === 0) return [];
    const conditions = [];
    if (filter.companyId !== undefined) conditions.push(eq(reconciliations.companyId, filter.companyId));
    if (filter.storeIds) conditions.push(inArray(reconciliations.storeId, filter.storeIds));
    if (filter.from) conditions.push(gte(reconciliations.createdAt, filter.from));
    if (filter.to) conditions.push(lte(reconciliations.createdAt, filter.to));
    if (!filter.includeVoided) conditions.push(ne(reconciliations.voidStatus, 'voided'));
    if (filter.pendingReview) {
      // Still to be counted, counted and waiting for approval, or waiting on a void decision
      conditions.push(
        or(
          and(
            eq(reconciliations.isSubmitted, true),
            inArray(reconciliations.verificationStatus, ['pending', 'awaiting_approval']),
          ),
          eq(reconciliations.voidStatus, 'requested'),
        )!,
      );
    }
    const rows = await db
      .select()
      .from(reconciliations)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(reconciliations.createdAt))
      .limit(filter.limit ?? 1000);
    return this.attachVendorChecks(rows);
  }

  async markReconciliationAsSubmitted(id: number): Promise<void> {
    await db
      .update(reconciliations)
      .set({ isSubmitted: true, submittedAt: new Date() })
      .where(eq(reconciliations.id, id));
  }

  /** Saves a void request or decision, unless someone else got there first. */
  async saveVoid(id: number, expected: string, patch: Partial<typeof reconciliations.$inferInsert>): Promise<boolean> {
    const updated = await db
      .update(reconciliations)
      .set(patch)
      .where(and(eq(reconciliations.id, id), eq(reconciliations.voidStatus, expected)))
      .returning({ id: reconciliations.id });
    return updated.length > 0;
  }

  async saveVerification(
    id: number,
    data: {
      status: 'verified' | 'awaiting_approval';
      verifiedBy: string;
      verifiedByName: string;
      count1: number;
      count2?: number;
      note?: string;
    },
  ): Promise<void> {
    await db
      .update(reconciliations)
      .set({
        verificationStatus: data.status,
        verifiedAt: new Date(),
        verifiedBy: data.verifiedBy,
        verifiedByName: data.verifiedByName,
        verifyCount1: data.count1.toFixed(2),
        verifyCount2: data.count2 === undefined ? null : data.count2.toFixed(2),
        verificationNote: data.note || null,
        // A count that matched needs no separate approval
        approvedAmount: data.status === 'verified' ? (data.count2 ?? data.count1).toFixed(2) : null,
      })
      .where(eq(reconciliations.id, id));
  }

  /**
   * Keeps both bag counts when neither matched, before the manager is shown what should be in the bag,
   * so they can't be re-entered. The deposit stays unverified until a reason is added.
   */
  async lockCounts(
    id: number,
    data: { verifiedBy: string; verifiedByName: string; count1: number; count2: number },
  ): Promise<void> {
    await db
      .update(reconciliations)
      .set({
        verifiedBy: data.verifiedBy,
        verifiedByName: data.verifiedByName,
        verifyCount1: data.count1.toFixed(2),
        verifyCount2: data.count2.toFixed(2),
      })
      .where(and(eq(reconciliations.id, id), eq(reconciliations.verificationStatus, "pending"), isNull(reconciliations.verifyCount2)));
  }

  // ---- Passkeys ----

  async getPasskeys(employeeId: string): Promise<Passkey[]> {
    return db.select().from(passkeys).where(eq(passkeys.employeeId, employeeId)).orderBy(passkeys.id);
  }

  async addPasskey(input: Omit<Passkey, "id" | "createdAt" | "lastUsedAt">): Promise<void> {
    await db.insert(passkeys).values(input);
  }

  async markPasskeyUsed(id: number, counter: number): Promise<void> {
    await db.update(passkeys).set({ counter, lastUsedAt: new Date() }).where(eq(passkeys.id, id));
  }

  async deletePasskey(id: number, employeeId: string): Promise<void> {
    await db.delete(passkeys).where(and(eq(passkeys.id, id), eq(passkeys.employeeId, employeeId)));
  }

  // ---- The safe ----

  async setSafeSettings(storeId: number, settings: SafeSettings): Promise<void> {
    await db.update(stores).set({ safeSettings: settings }).where(eq(stores.id, storeId));
  }

  async getSafeCounts(storeId: number, limit: number): Promise<SafeCount[]> {
    return db.select().from(safeCounts).where(eq(safeCounts.storeId, storeId)).orderBy(desc(safeCounts.id)).limit(limit);
  }

  async getSafeCount(id: number): Promise<SafeCount | undefined> {
    const [row] = await db.select().from(safeCounts).where(eq(safeCounts.id, id));
    return row;
  }

  async addSafeCount(input: Omit<SafeCount, "id" | "note" | "createdAt">): Promise<SafeCount> {
    const [row] = await db.insert(safeCounts).values(input).returning();
    return row;
  }

  async setSafeNote(id: number, note: string): Promise<void> {
    await db.update(safeCounts).set({ note }).where(and(eq(safeCounts.id, id), isNull(safeCounts.note)));
  }

  // ---- Website inquiries ----

  async saveInquiry(input: Omit<SavedInquiry, "id" | "emailed" | "createdAt">): Promise<number> {
    const [row] = await db.insert(inquiries).values(input).returning({ id: inquiries.id });
    return row.id;
  }

  async markInquiryEmailed(id: number): Promise<void> {
    await db.update(inquiries).set({ emailed: true }).where(eq(inquiries.id, id));
  }

  async getInquiries(): Promise<SavedInquiry[]> {
    return db.select().from(inquiries).orderBy(desc(inquiries.id)).limit(200);
  }

  /** Saves an approval or correction, unless someone else changed the deposit's status first. */
  async saveApproval(
    id: number,
    expectedStatus: string,
    patch: Partial<typeof reconciliations.$inferInsert>,
    vendorAmounts: { id: number; amount: number }[],
  ): Promise<boolean> {
    return db.transaction(async (tx) => {
      const updated = await tx
        .update(reconciliations)
        .set(patch)
        .where(and(eq(reconciliations.id, id), eq(reconciliations.verificationStatus, expectedStatus), eq(reconciliations.voidStatus, 'none')))
        .returning({ id: reconciliations.id });
      if (!updated.length) return false;
      for (const v of vendorAmounts) {
        await tx
          .update(vendorChecks)
          .set({ amount: v.amount.toFixed(2) })
          .where(and(eq(vendorChecks.id, v.id), eq(vendorChecks.reconciliationId, id)));
      }
      return true;
    });
  }
}

export const storage = new DatabaseStorage();
