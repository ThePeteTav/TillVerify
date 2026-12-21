import { and, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import bcrypt from "bcryptjs";
import { db } from "./db";
import { employees, settings, reconciliations, stores, storeGroups } from "@shared/schema";
import {
  type Employee,
  type PublicEmployee,
  type InsertEmployee,
  type UpdateEmployee,
  type Reconciliation,
  type InsertReconciliation,
  type Settings,
  type InsertSettings,
  type Store,
  type StoreGroup,
  type StoreInput,
} from "@shared/schema";

const SETTINGS_ID = 1;

export type EmployeeWithStore = PublicEmployee & { storeName: string | null };
export type StoreWithGroup = Store & { groupName: string | null };

export interface ReconciliationFilter {
  storeIds?: number[];
  from?: Date;
  to?: Date;
  limit?: number;
}

function toPublic(employee: Employee): PublicEmployee {
  const { pinHash, ...rest } = employee;
  return rest;
}

export class DatabaseStorage {
  // ---- Employees ----

  async getEmployee(id: string): Promise<Employee | undefined> {
    const [employee] = await db.select().from(employees).where(eq(employees.id, id));
    return employee;
  }

  async getAllEmployees(storeIds?: number[]): Promise<EmployeeWithStore[]> {
    if (storeIds && storeIds.length === 0) return [];
    const rows = await db
      .select({ employee: employees, storeName: stores.name })
      .from(employees)
      .leftJoin(stores, eq(employees.storeId, stores.id))
      .where(storeIds ? inArray(employees.storeId, storeIds) : undefined)
      .orderBy(employees.loginId);
    return rows.map((r) => ({ ...toPublic(r.employee), storeName: r.storeName }));
  }

  async createEmployee(input: InsertEmployee): Promise<PublicEmployee> {
    const pinHash = await bcrypt.hash(input.pin, 10);
    const [created] = await db
      .insert(employees)
      .values({
        loginId: input.loginId,
        name: input.name,
        role: input.role,
        storeId: input.storeId ?? null,
        active: input.active ?? true,
        pinHash,
      })
      .returning();
    return toPublic(created);
  }

  async updateEmployee(id: string, updates: UpdateEmployee): Promise<PublicEmployee | undefined> {
    const patch: Partial<typeof employees.$inferInsert> = { updatedAt: new Date() };
    if (updates.loginId !== undefined) patch.loginId = updates.loginId;
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.role !== undefined) patch.role = updates.role;
    if (updates.storeId !== undefined) patch.storeId = updates.storeId;
    if (updates.active !== undefined) patch.active = updates.active;
    if (updates.pin !== undefined) patch.pinHash = await bcrypt.hash(updates.pin, 10);

    const [updated] = await db.update(employees).set(patch).where(eq(employees.id, id)).returning();
    return updated ? toPublic(updated) : undefined;
  }

  async deleteEmployee(id: string): Promise<void> {
    await db.delete(employees).where(eq(employees.id, id));
  }

  async verifyLogin(loginId: string, pin: string): Promise<Employee | undefined> {
    const [employee] = await db.select().from(employees).where(eq(employees.loginId, loginId));
    if (!employee || !employee.active) return undefined;
    const matches = await bcrypt.compare(pin, employee.pinHash);
    return matches ? employee : undefined;
  }

  // ---- Stores & groups ----

  async getStores(storeIds?: number[]): Promise<StoreWithGroup[]> {
    if (storeIds && storeIds.length === 0) return [];
    const rows = await db
      .select({ store: stores, groupName: storeGroups.name })
      .from(stores)
      .leftJoin(storeGroups, eq(stores.groupId, storeGroups.id))
      .where(storeIds ? inArray(stores.id, storeIds) : undefined)
      .orderBy(stores.name);
    return rows.map((r) => ({ ...r.store, groupName: r.groupName }));
  }

  async getStore(id: number): Promise<Store | undefined> {
    const [store] = await db.select().from(stores).where(eq(stores.id, id));
    return store;
  }

  async getStoreIdsInGroup(groupId: number): Promise<number[]> {
    const rows = await db.select({ id: stores.id }).from(stores).where(eq(stores.groupId, groupId));
    return rows.map((r) => r.id);
  }

  async createStore(input: StoreInput): Promise<Store> {
    const [created] = await db
      .insert(stores)
      .values({ ...input, googleSheetId: input.googleSheetId || null, groupId: input.groupId ?? null })
      .returning();
    return created;
  }

  async updateStore(id: number, input: StoreInput): Promise<Store | undefined> {
    const [updated] = await db
      .update(stores)
      .set({ ...input, googleSheetId: input.googleSheetId || null, groupId: input.groupId ?? null })
      .where(eq(stores.id, id))
      .returning();
    return updated;
  }

  async countEmployeesInStore(storeId: number): Promise<number> {
    const [row] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(employees)
      .where(eq(employees.storeId, storeId));
    return row.count;
  }

  async deleteStore(id: number): Promise<void> {
    await db.delete(stores).where(eq(stores.id, id));
  }

  async getGroups(): Promise<StoreGroup[]> {
    return db.select().from(storeGroups).orderBy(storeGroups.name);
  }

  async createGroup(name: string): Promise<StoreGroup> {
    const [created] = await db.insert(storeGroups).values({ name }).returning();
    return created;
  }

  async updateGroup(id: number, name: string): Promise<StoreGroup | undefined> {
    const [updated] = await db.update(storeGroups).set({ name }).where(eq(storeGroups.id, id)).returning();
    return updated;
  }

  async deleteGroup(id: number): Promise<void> {
    await db.update(stores).set({ groupId: null }).where(eq(stores.groupId, id));
    await db.delete(storeGroups).where(eq(storeGroups.id, id));
  }

  // ---- Company-wide settings (logo) ----

  async getSettings(): Promise<Settings> {
    const [existing] = await db.select().from(settings).where(eq(settings.id, SETTINGS_ID));
    if (existing) return existing;
    await db.insert(settings).values({ id: SETTINGS_ID }).onConflictDoNothing();
    const [created] = await db.select().from(settings).where(eq(settings.id, SETTINGS_ID));
    return created;
  }

  async updateSettings(input: InsertSettings): Promise<Settings> {
    await this.getSettings();
    const [updated] = await db
      .update(settings)
      .set({ companyLogo: input.companyLogo || null, updatedAt: new Date() })
      .where(eq(settings.id, SETTINGS_ID))
      .returning();
    return updated;
  }

  // ---- Reconciliations ----

  async createReconciliation(input: InsertReconciliation): Promise<Reconciliation> {
    const [created] = await db.insert(reconciliations).values(input).returning();
    return created;
  }

  async getReconciliation(id: number): Promise<Reconciliation | undefined> {
    const [row] = await db.select().from(reconciliations).where(eq(reconciliations.id, id));
    return row;
  }

  async getReconciliations(filter: ReconciliationFilter = {}): Promise<Reconciliation[]> {
    if (filter.storeIds && filter.storeIds.length === 0) return [];
    const conditions = [];
    if (filter.storeIds) conditions.push(inArray(reconciliations.storeId, filter.storeIds));
    if (filter.from) conditions.push(gte(reconciliations.createdAt, filter.from));
    if (filter.to) conditions.push(lte(reconciliations.createdAt, filter.to));
    return db
      .select()
      .from(reconciliations)
      .where(conditions.length ? and(...conditions) : undefined)
      .orderBy(desc(reconciliations.createdAt))
      .limit(filter.limit ?? 1000);
  }

  async markReconciliationAsSubmitted(id: number): Promise<void> {
    await db
      .update(reconciliations)
      .set({ isSubmitted: true, submittedAt: new Date() })
      .where(eq(reconciliations.id, id));
  }
}

export const storage = new DatabaseStorage();
