// The setup guide: which steps a company has finished. The settings themselves are saved
// through the same routes as the rest of the Manage screens.
import type { Express } from "express";
import { z } from "zod";
import { storage } from "./storage";
import { isAuthenticated, requireRole } from "./auth";
import { dateKey, localTime } from "./localTime";
import { SETUP_STEPS, type SetupStep } from "@shared/setup";
import type { Employee } from "@shared/schema";

const COMPANY_LEVEL = ["admin", "owner", "company_admin"];

const stepSchema = z.object({
  companyId: z.number().int().optional(),
  step: z.enum(SETUP_STEPS),
  done: z.boolean(),
});

interface Scope {
  company: (employee: Employee, requested: unknown) => number | undefined;
}

export function registerSetupRoutes(app: Express, scope: Scope) {
  // A step counts as done if it was marked done here, or it was clearly filled in some other way.
  async function progress(companyId: number) {
    const company = await storage.getCompany(companyId);
    if (!company) return null;
    const marked = new Set<string>(company.setupDone);
    const stores = await storage.getStores({ companyId });
    const settings = await storage.getNotificationSettings(companyId);
    const destinations = await storage.getNotificationDestinations(companyId);
    const staff = await storage.getAllEmployees({ companyId });
    const today = dateKey(localTime(new Date(), settings.timeZone).day);
    const filled: Record<SetupStep, boolean> = {
      stores: (await storage.getReconciliations({ companyId, limit: 1 })).length > 0, // already in use
      safe: stores.length > 0 && stores.every((s) => s.safeSettings),
      people: staff.some((e) => e.active && (e.role === "employee" || e.role === "manager")),
      holidays: settings.closedDays.some((c) => c.date >= today),
      messages: (!!(settings.dmWebhook || settings.slackToken) && settings.managerEvents.length > 0) ||
        destinations.some((d) => d.enabled && d.events.length > 0),
    };
    return { done: SETUP_STEPS.filter((step) => marked.has(step) || filled[step]) };
  }

  app.get("/api/setup", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const companyId = scope.company(req.employee, req.query.companyId);
      const result = companyId ? await progress(companyId) : null;
      if (!result) return res.status(400).json({ error: "Pick a company." });
      res.json(result);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/setup", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const { companyId: requested, step, done } = stepSchema.parse(req.body);
      const companyId = scope.company(req.employee, requested);
      const company = companyId ? await storage.getCompany(companyId) : undefined;
      if (!company) return res.status(400).json({ error: "Pick a company." });
      const marked = company.setupDone.filter((s) => s !== step);
      await storage.setSetupDone(company.id, done ? [...marked, step] : marked);
      res.json(await progress(company.id));
    } catch (error: any) {
      res.status(400).json({ error: error.message });
    }
  });
}
