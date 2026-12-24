// The change fund in each store's safe: what it should hold, and the counts that check it.
// Managers and admins only; employees never reach these.
import type { Express } from "express";
import { z } from "zod";
import { storage } from "./storage";
import { isAuthenticated, requireRole } from "./auth";
import { businessDay, countWindow, openCheck, weekday } from "./localTime";
import { isCompanyLevel } from "@shared/roles";
import { DEFAULT_SAFE, countedTotal, mixTotal } from "@shared/safe";
import type { Employee, Store } from "@shared/schema";

const COMPANY_LEVEL = ["admin", "owner", "company_admin"];
const STAFF_ADMINS = [...COMPANY_LEVEL, "manager"];

const pieces = z.coerce.number().int("Whole numbers only").min(0).max(100_000);
const mixSchema = z.object({
  twenties: pieces, tens: pieces, fives: pieces, ones: pieces,
  quarters: pieces, dimes: pieces, nickels: pieces, pennies: pieces,
});
const countSchema = z.object({
  counts: mixSchema.extend({
    hundreds: pieces.default(0), fifties: pieces.default(0),
    loose: z.coerce.number().min(0).max(10_000),
  }),
});
const settingsSchema = z.object({
  amount: z.coerce.number().min(0).max(100_000),
  countDay: z.coerce.number().int().min(0).max(6),
  mix: mixSchema,
});
const noteSchema = z.object({ note: z.string().trim().min(1, "Say what you found").max(500) });

interface Scope {
  company: (employee: Employee, requested: unknown) => number | undefined;
  stores: (employee: Employee) => Promise<number[] | undefined>;
}

/** Has nobody counted since the store's last counting day (today included)? */
async function isDue(store: Store, countDay: number, lastCount: Date | undefined): Promise<boolean> {
  const { timeZone, closedDays } = await storage.getNotificationSettings(store.companyId!);
  let day = businessDay(new Date(), timeZone);
  while (weekday(day) !== countDay) day -= 1;
  return !lastCount || businessDay(lastCount, timeZone) < countWindow(day, openCheck(store.openDays, closedDays)).since;
}

export function registerSafeRoutes(app: Express, scope: Scope) {
  async function loadStore(employee: Employee, id: unknown): Promise<Store | null> {
    const store = await storage.getStore(parseInt(String(id)));
    if (!store) return null;
    if (employee.role !== "admin" && store.companyId !== employee.companyId) return null;
    const mine = await scope.stores(employee);
    return mine && !mine.includes(store.id) ? null : store;
  }

  const fail = (res: any, error: any) =>
    res.status(400).json({ error: error?.issues?.[0]?.message ?? error.message });

  app.get("/api/safe", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const employee: Employee = req.employee;
      const companyId = scope.company(employee, req.query.companyId);
      if (companyId === undefined) return res.status(400).json({ error: "Pick a company." });
      const stores = await storage.getStores({ companyId, storeIds: await scope.stores(employee) });
      res.json(await Promise.all(stores.map(async (store) => {
        const settings = store.safeSettings ?? DEFAULT_SAFE;
        const counts = await storage.getSafeCounts(store.id, 8);
        return {
          storeId: store.id, name: store.name, settings, counts,
          due: await isDue(store, settings.countDay, counts[0]?.createdAt),
        };
      })));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/safe/:storeId/settings", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const settings = settingsSchema.parse(req.body);
      const store = await loadStore(req.employee, req.params.storeId);
      if (!store) return res.status(404).json({ error: "Store not found" });
      const total = mixTotal(settings.mix);
      if (Math.abs(total - settings.amount) >= 0.005) {
        return res.status(400).json({ error: `The bills and rolls add up to $${total.toFixed(2)}, not $${settings.amount.toFixed(2)}.` });
      }
      await storage.setSafeSettings(store.id, settings);
      res.json(settings);
    } catch (error: any) {
      fail(res, error);
    }
  });

  app.post("/api/safe/:storeId/counts", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const employee: Employee = req.employee;
      const { counts } = countSchema.parse(req.body);
      const store = await loadStore(employee, req.params.storeId);
      if (!store) return res.status(404).json({ error: "Store not found" });
      // Saved as entered, before the person sees how it compares. A recount is a new entry.
      res.status(201).json(await storage.addSafeCount({
        storeId: store.id, companyId: store.companyId!, countedBy: employee.id, countedByName: employee.name,
        counts, total: countedTotal(counts).toFixed(2), expected: (store.safeSettings ?? DEFAULT_SAFE).amount.toFixed(2),
      }));
    } catch (error: any) {
      fail(res, error);
    }
  });

  // The reason for a count that was off. Written once.
  app.put("/api/safe/counts/:id/note", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const employee: Employee = req.employee;
      const { note } = noteSchema.parse(req.body);
      const count = await storage.getSafeCount(parseInt(req.params.id));
      if (!count || !(await loadStore(employee, count.storeId))) return res.status(404).json({ error: "Count not found" });
      if (count.countedBy !== employee.id && !isCompanyLevel(employee.role)) {
        return res.status(403).json({ error: "Only the person who counted can explain it." });
      }
      if (count.note) return res.status(400).json({ error: "A reason was already given." });
      await storage.setSafeNote(count.id, employee.id === count.countedBy ? note : `${note} (${employee.name})`);
      res.json({ ok: true });
    } catch (error: any) {
      fail(res, error);
    }
  });
}
