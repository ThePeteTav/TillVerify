import type { Express } from "express";
import { createServer, type Server } from "http";
import { z } from "zod";
import { storage } from "./storage";
import {
  insertReconciliationSchema,
  insertEmployeeSchema,
  updateEmployeeSchema,
  storeSchema,
  companySchema,
  newCompanySchema,
  companyBrandingSchema,
  voidSchema,
  voidDecisionSchema,
  vendorCheckSchema,
  verifySchema, approveSchema,
  notificationSchema,
  notificationSettingsSchema,
  type Employee,
  type NotificationDestination,
  type NotificationSettings,
  type ReconciliationWithVendorChecks,
} from "@shared/schema";
import { credentialProblem, isCompanyLevel, isOwnerLevel, manageableRoles, seesWholeCompany } from "@shared/roles";
import { setupAuth, isAuthenticated, requireRole, publicCompany } from "./auth";
import { generateReconciliationPDF, generateStoreWorkbook } from "./reportGenerator";
import { registerInquiryRoute } from "./inquiries";
import { registerSafeRoutes } from "./safe";
import { registerSetupRoutes } from "./setup";
import { submitToGoogleSheets } from "./googleSheets";
import {
  webhookProblem, slackTokenProblem, sealWebhook, sealDmLink, sealSlackToken, sendTest, sendTestDirect,
  notifyCloseSubmitted, notifyApproved, notifyDepositOff, notifyVoid, inBackground,
} from "./notifications";
import { closerTotal, finalDeposit, tmSales } from "@shared/deposit";
import { pool } from "./db";

const PLATFORM = ["admin"]; // the platform owner (you)
const COMPANY_LEVEL = ["admin", "owner", "company_admin"];
const STAFF_ADMINS = ["admin", "owner", "company_admin", "manager"];

const cents = (n: number) => Math.round(n * 100) / 100;
const num = (v: unknown) => {
  const n = parseFloat(String(v ?? 0));
  return Number.isFinite(n) ? n : NaN;
};

function errorMessage(error: any): string {
  if (error?.code === "23505") return "That name, link name or Employee ID is already in use.";
  if (error?.issues?.[0]) {
    const issue = error.issues[0];
    return issue.path?.length ? `${issue.path.join(".")}: ${issue.message}` : issue.message;
  }
  return error?.message ?? "Something went wrong";
}

// The platform owner picks a company with ?companyId=; everyone else is fixed to their own.
function companyScope(employee: Employee, requested: unknown): number | undefined {
  if (employee.role === "admin") {
    const id = parseInt(String(requested ?? ""));
    return Number.isFinite(id) ? id : undefined;
  }
  return employee.companyId ?? -1; // -1 matches nothing
}

// Managers (and employees) only see the stores they are assigned to.
async function storeScope(employee: Employee): Promise<number[] | undefined> {
  if (isCompanyLevel(employee.role)) return undefined;
  return storage.getEmployeeStoreIds(employee.id);
}

// The stores whose records and safes can be used right now: the same as storeScope, minus paused ones.
async function liveStoreScope(employee: Employee): Promise<number[] | undefined> {
  const scope = await storeScope(employee);
  if (employee.role === "admin") return scope;
  const all = await storage.getStores({ companyId: employee.companyId ?? -1 });
  if (!all.some((s) => s.pausedAt)) return scope;
  return all.filter((s) => !s.pausedAt && (!scope || scope.includes(s.id))).map((s) => s.id);
}

async function isStorePaused(storeId: number | null): Promise<boolean> {
  return !!storeId && !!(await storage.getStore(storeId))?.pausedAt;
}

async function canSeeReconciliation(employee: Employee, rec: ReconciliationWithVendorChecks): Promise<boolean> {
  if (employee.role === "admin") return true;
  if (await isStorePaused(rec.storeId)) return false;
  if (rec.userId === employee.id) return true;
  if (seesWholeCompany(employee.role)) return rec.companyId === employee.companyId;
  if (employee.role === "manager") {
    const mine = await storage.getEmployeeStoreIds(employee.id);
    return !!rec.storeId && mine.includes(rec.storeId);
  }
  return false;
}

// A manager counts the deposit bag without knowing what should be in it, so the money
// figures of a deposit stay hidden from managers until it has been verified.
function isLockedFor(employee: Employee, rec: ReconciliationWithVendorChecks) {
  return employee.role === "manager" && rec.verificationStatus === "pending";
}

// What a manager may still see of a locked deposit: who, when, the flags and the vendor checks.
function lockFor(employee: Employee, rec: ReconciliationWithVendorChecks) {
  if (!isLockedFor(employee, rec)) return rec;
  const {
    id, storeId, storeName, companyId, userId, userName, createdAt, submittedAt, isSubmitted,
    difference, needsReview, checkMismatchOverride, verificationStatus, vendorChecks, vendorCheckTotal,
    voidStatus, voidRequestedBy, voidLog,
  } = rec;
  return {
    id, storeId, storeName, companyId, userId, userName, createdAt, submittedAt, isSubmitted,
    difference, needsReview, checkMismatchOverride, verificationStatus, vendorChecks, vendorCheckTotal,
    voidStatus, voidRequestedBy, voidLog,
    locked: true,
    countsLocked: rec.verifyCount2 !== null,
  };
}

// Employees are never told when their count is off. Anything that would reveal
// the POS comparison or manager flags is removed before it is sent to them.
function redactForStaff<T extends ReconciliationWithVendorChecks>(rec: T) {
  const {
    difference, expectedCash, needsReview, checkMismatchOverride,
    verificationStatus, verifiedAt, verifiedBy, verifiedByName,
    verifyCount1, verifyCount2, verificationNote,
    approvedAt, approvedBy, approvedByName, approvedAmount, approvalReason, approvalNote, changeLog,
    voidStatus, voidRequestedBy, voidLog,
    ...safe
  } = rec;
  return safe;
}

const logoField = z
  .string()
  .max(3_000_000, "That logo file is too large")
  .refine((v) => /^data:image\/(png|jpe?g|webp|gif);base64,/.test(v), "Logo must be a PNG, JPG, WEBP or GIF image");

// A voided close, or one waiting on a void decision, can't be submitted, counted or approved.
function voidBlock(rec: ReconciliationWithVendorChecks): string | null {
  if (rec.voidStatus === "voided") return "This close was voided.";
  if (rec.voidStatus === "requested") return "A void is waiting for a decision on this close.";
  return null;
}

const companyUpdateSchema = z.object({
  name: companySchema.shape.name.optional(),
  slug: companySchema.shape.slug.optional(),
  logo: logoField.nullable().optional(),
  primaryColor: companyBrandingSchema.shape.primaryColor,
});

export async function registerRoutes(app: Express): Promise<Server> {
  setupAuth(app);
  registerInquiryRoute(app);
  registerSafeRoutes(app, { company: companyScope, stores: liveStoreScope });
  registerSetupRoutes(app, { company: companyScope });

  // --- Public: what a company's login page needs for branding ---

  app.get("/api/public/company/:slug", async (req, res) => {
    try {
      const company = await storage.getCompanyBySlug(req.params.slug.toLowerCase());
      if (!company) return res.status(404).json({ error: "Company not found" });
      res.json(publicCompany(company));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Companies (the platform owner's customers) ---

  app.get("/api/companies", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const list = emp.role === "admin" ? await storage.getCompanies() : await storage.getCompanies(emp.companyId ? [emp.companyId] : []);
      res.json(list.map(publicCompany));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/companies", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const { owner, ...company } = newCompanySchema.parse(req.body);
      const problem = owner && credentialProblem("owner", owner.pin);
      if (problem) return res.status(400).json({ error: problem });

      const created = await storage.createCompany(company);
      if (owner) {
        try {
          await storage.createEmployee({ ...owner, companyId: created.id, role: "owner", storeIds: [], mustChangePin: true });
        } catch (error) {
          await storage.deleteCompany(created.id); // all or nothing
          throw error;
        }
      }
      res.status(201).json(publicCompany(created));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // Platform owner and Company Owner: name, link, logo, color. Company admin: logo and color only.
  app.put("/api/companies/:id", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const id = parseInt(req.params.id);
      if (emp.role !== "admin" && emp.companyId !== id) return res.status(403).json({ error: "Forbidden" });

      const body = companyUpdateSchema.parse(req.body);
      const patch: Record<string, unknown> = {};
      if (body.logo !== undefined) patch.logo = body.logo;
      if (body.primaryColor !== undefined) patch.primaryColor = body.primaryColor;
      if (isOwnerLevel(emp.role)) {
        if (body.name !== undefined) patch.name = body.name;
        if (body.slug !== undefined) patch.slug = body.slug;
      }
      const updated = await storage.updateCompany(id, patch);
      if (!updated) return res.status(404).json({ error: "Company not found" });
      res.json(publicCompany(updated));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/companies/:id", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (await storage.companyHasData(id)) {
        return res.status(400).json({ error: "Remove this company's stores and employees first." });
      }
      await storage.deleteCompany(id);
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Stores ---
  // Only the platform owner adds or removes stores (stores are what a company pays for).
  // A company admin can adjust the settings of the stores they already have.

  app.get("/api/my-stores", isAuthenticated, async (req: any, res) => {
    try {
      // What's kept in the safe is for managers and admins, so it isn't sent here.
      const mine = await storage.getStoresForEmployee(req.employee);
      res.json(mine.map(({ safeSettings, ...store }) => store));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/stores", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      res.json(await storage.getStores({ companyId: companyScope(emp, req.query.companyId), storeIds: await storeScope(emp) }));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/stores", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const body = storeSchema.parse(req.body);
      if (!body.companyId || !(await storage.getCompany(body.companyId))) {
        return res.status(400).json({ error: "Pick which company this store belongs to." });
      }
      res.status(201).json(await storage.createStore(body.companyId, body));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/stores/:id", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const store = await storage.getStore(parseInt(req.params.id));
      if (!store) return res.status(404).json({ error: "Store not found" });
      if (emp.role !== "admin" && store.companyId !== emp.companyId) return res.status(403).json({ error: "Forbidden" });
      if (emp.role !== "admin" && store.pausedAt) return res.status(403).json({ error: "This store is paused." });
      res.json(await storage.updateStore(store.id, storeSchema.parse(req.body)));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // Suspending service (for a store or a whole company) is the platform owner's alone. Nothing is deleted.
  const pausedBody = z.object({ paused: z.boolean() });

  app.put("/api/stores/:id/paused", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const { paused } = pausedBody.parse(req.body);
      const store = await storage.setStorePaused(parseInt(req.params.id), paused);
      if (!store) return res.status(404).json({ error: "Store not found" });
      res.json(store);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/companies/:id/paused", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const { paused } = pausedBody.parse(req.body);
      const company = await storage.setCompanyPaused(parseInt(req.params.id), paused);
      if (!company) return res.status(404).json({ error: "Company not found" });
      res.json(publicCompany(company));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/stores/:id", isAuthenticated, requireRole(PLATFORM), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if ((await storage.countEmployeesInStore(id)) > 0) {
        return res.status(400).json({ error: "Move or remove this store's employees first." });
      }
      await storage.deleteStore(id);
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Employee management ---
  // Platform owner: anyone, any company. Company Owner: Company Admins, managers and employees.
  // Company Admin: managers and employees. Manager: regular employees who share one of their stores.

  async function checkStoreAssignment(actor: Employee, companyId: number, role: string, storeIds: number[]): Promise<string | null> {
    if (seesWholeCompany(role)) return null; // sees every store in the company anyway
    if (storeIds.length === 0) return "Pick at least one store.";
    const companyStores = await storage.getStores({ companyId });
    const valid = new Set(companyStores.map((s) => s.id));
    if (storeIds.some((id) => !valid.has(id))) return "One of those stores doesn't belong to this company.";
    if (actor.role === "manager") {
      const mine = new Set(await storage.getEmployeeStoreIds(actor.id));
      if (storeIds.some((id) => !mine.has(id))) return "You can only use your own stores.";
    }
    return null;
  }

  const ID_TAKEN = "That Employee ID is already in use.";

  // The extra companies for a Company Admin: must exist, and can't repeat their own company.
  async function checkExtraCompanies(homeCompanyId: number, ids: number[]): Promise<string | null> {
    for (const id of ids) {
      if (id === homeCompanyId) return "That is already this person's own company.";
      if (!(await storage.getCompany(id))) return "One of those companies doesn't exist.";
    }
    return null;
  }

  // Each company has one Owner, though one person can own several.
  async function ownerTaken(companyIds: number[], exceptId?: string): Promise<string | null> {
    for (const id of companyIds) {
      const owner = await storage.getCompanyOwner(id);
      if (owner && owner.id !== exceptId) {
        return `${(await storage.getCompany(id))?.name ?? "That company"} already has an Owner (${owner.name}). Change their role first.`;
      }
    }
    return null;
  }

  // An Employee ID must be free in every company the person works in (their own and any assigned).
  async function checkLoginFree(companyIds: number[], loginId: string, exceptId?: string): Promise<string | null> {
    for (const id of companyIds) {
      if (await storage.loginIdTakenIn(id, loginId, exceptId)) return ID_TAKEN;
    }
    return null;
  }

  app.get("/api/employees", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const list = await storage.getAllEmployees({ companyId: companyScope(emp, req.query.companyId), storeIds: await storeScope(emp) });
      // A manager only manages regular employees; hide higher roles from them.
      res.json(emp.role === "manager" ? list.filter((e) => e.role === "employee" || e.id === emp.id) : list);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/employees", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const actor: Employee = req.employee;
      const body = insertEmployeeSchema.parse(req.body);

      if (!manageableRoles(actor.role).includes(body.role)) {
        return res.status(403).json({ error: "You aren't allowed to add someone with that role." });
      }
      // Work emails decide who receives messages, so managers can't set them.
      if (actor.role === "manager" && body.email) {
        return res.status(403).json({ error: "Only a Company Admin can set notification emails." });
      }
      const secretProblem = credentialProblem(body.role, body.pin);
      if (secretProblem) return res.status(400).json({ error: secretProblem });
      const companyId = actor.role === "admin" ? body.companyId : actor.companyId;
      if (!companyId || !(await storage.getCompany(companyId))) {
        return res.status(400).json({ error: "Pick which company this person works for." });
      }
      const storeIds = seesWholeCompany(body.role) ? [] : Array.from(new Set(body.storeIds));
      const problem = await checkStoreAssignment(actor, companyId, body.role, storeIds);
      if (problem) return res.status(400).json({ error: problem });

      // Working in several companies: only the platform owner can assign it, and only for Owners and Company Admins.
      const extraCompanyIds = Array.from(new Set(body.extraCompanyIds));
      if (extraCompanyIds.length) {
        if (actor.role !== "admin") return res.status(403).json({ error: "Only the platform owner can assign other companies." });
        if (!seesWholeCompany(body.role)) return res.status(400).json({ error: "Only Owners and Company Admins can work in more than one company." });
        const extraProblem = await checkExtraCompanies(companyId, extraCompanyIds);
        if (extraProblem) return res.status(400).json({ error: extraProblem });
      }
      if (body.role === "owner") {
        const taken = await ownerTaken([companyId, ...extraCompanyIds]);
        if (taken) return res.status(400).json({ error: taken });
      }
      const idProblem = await checkLoginFree([companyId, ...extraCompanyIds], body.loginId);
      if (idProblem) return res.status(400).json({ error: idProblem });

      // Whoever adds them chose this PIN/password, so it is temporary.
      res.status(201).json(await storage.createEmployee({ ...body, companyId, storeIds, extraCompanyIds, mustChangePin: true }));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  async function loadManageable(actor: Employee, id: string) {
    const target = await storage.getEmployee(id);
    if (!target) return { error: { status: 404, message: "Employee not found" } };
    if (target.role === "admin" && actor.role !== "admin") return { error: { status: 403, message: "Forbidden" } };
    if (actor.role !== "admin" && target.companyId !== actor.companyId) return { error: { status: 403, message: "Forbidden" } };
    if (actor.role !== "admin" && target.id !== actor.id) {
      if (!manageableRoles(actor.role).includes(target.role as any)) {
        return { error: { status: 403, message: "You aren't allowed to change someone with that role." } };
      }
      // Otherwise resetting their password here would open the other companies too.
      if ((await storage.getExtraCompanyIds(target.id)).length) {
        return { error: { status: 403, message: "This person also works in other companies, so only the platform owner can change them." } };
      }
    }
    if (actor.role === "manager") {
      const mine = await storage.getEmployeeStoreIds(actor.id);
      const theirs = await storage.getEmployeeStoreIds(target.id);
      if (target.role !== "employee" || !theirs.some((s) => mine.includes(s))) {
        return { error: { status: 403, message: "Managers can only manage regular employees at their own stores." } };
      }
    }
    return { target };
  }

  app.put("/api/employees/:id", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const actor: Employee = req.employee;
      const body = updateEmployeeSchema.parse(req.body);
      const found = await loadManageable(actor, req.params.id);
      if (found.error) return res.status(found.error.status).json({ error: found.error.message });
      const target = found.target!;

      if (body.role && body.role !== target.role && !manageableRoles(actor.role).includes(body.role)) {
        return res.status(403).json({ error: "You aren't allowed to give that role." });
      }
      if (actor.role === "manager" && body.email !== undefined && (body.email || null) !== target.email) {
        return res.status(403).json({ error: "Only a Company Admin can set notification emails." });
      }
      // For a lost phone. Never your own: that needs your password and a code.
      if (body.resetTwoFactor && (!isOwnerLevel(actor.role) || target.id === actor.id)) {
        return res.status(403).json({ error: "Only the Owner can reset someone else's two-step login." });
      }
      if (target.id === actor.id && (body.active === false || (body.role && body.role !== target.role))) {
        return res.status(400).json({ error: "You can't deactivate your own account or change your own role." });
      }
      if (target.role === "admin" && body.role) {
        return res.status(400).json({ error: "The platform owner's role can't be changed here." });
      }

      const role = body.role ?? target.role;
      if (role === "owner" && target.role !== "owner") {
        if (!target.companyId) return res.status(400).json({ error: "Only someone in a company can be its Owner." });
        if (body.pin === undefined) return res.status(400).json({ error: "Set a password of 12 or more characters to make them the Owner." });
      }

      // Assigning other companies to an Owner or Company Admin: platform owner only.
      if (body.extraCompanyIds !== undefined) {
        if (actor.role !== "admin") return res.status(403).json({ error: "Only the platform owner can assign other companies." });
        if (body.extraCompanyIds.length) {
          if (!seesWholeCompany(role) || !target.companyId) {
            return res.status(400).json({ error: "Only Owners and Company Admins can work in more than one company." });
          }
          body.extraCompanyIds = Array.from(new Set(body.extraCompanyIds));
          const extraProblem = await checkExtraCompanies(target.companyId, body.extraCompanyIds);
          if (extraProblem) return res.status(400).json({ error: extraProblem });
        }
      }
      // None of the companies an Owner will have can already have a different one.
      if (role === "owner" && target.companyId && (target.role !== "owner" || body.extraCompanyIds !== undefined)) {
        const extras = body.extraCompanyIds ?? (await storage.getExtraCompanyIds(target.id));
        const taken = await ownerTaken([target.companyId, ...extras], target.id);
        if (taken) return res.status(400).json({ error: taken });
      }
      // The Employee ID has to stay free in every company this person works in.
      if (target.companyId && (body.loginId !== undefined || body.extraCompanyIds !== undefined)) {
        const extras = body.extraCompanyIds ?? (seesWholeCompany(role) ? await storage.getExtraCompanyIds(target.id) : []);
        const idProblem = await checkLoginFree([target.companyId, ...extras], body.loginId ?? target.loginId, target.id);
        if (idProblem) return res.status(400).json({ error: idProblem });
      }

      // A new PIN/password must fit the role they will have after this change.
      if (body.pin !== undefined) {
        const secretProblem = credentialProblem(role, body.pin);
        if (secretProblem) return res.status(400).json({ error: secretProblem });
      }
      if (body.storeIds !== undefined || body.role !== undefined) {
        const storeIds = seesWholeCompany(role) ? [] : Array.from(new Set(body.storeIds ?? (await storage.getEmployeeStoreIds(target.id))));
        if (target.companyId && role !== "admin") {
          const problem = await checkStoreAssignment(actor, target.companyId, role, storeIds);
          if (problem) return res.status(400).json({ error: problem });
        }
        body.storeIds = target.role === "admin" ? undefined : storeIds;
      }

      // A PIN/password set for someone else is temporary, and ends any sign-in they have open.
      const reset = body.pin !== undefined && target.id !== actor.id;
      const updated = await storage.updateEmployee(target.id, {
        ...body,
        ...(body.pin !== undefined ? { mustChangePin: reset } : {}),
      });
      if (reset) await pool.query(`DELETE FROM sessions WHERE sess->>'employeeId' = $1`, [target.id]);
      res.json(updated);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/employees/:id", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const actor: Employee = req.employee;
      if (req.params.id === actor.id) return res.status(400).json({ error: "You cannot delete your own account" });
      const found = await loadManageable(actor, req.params.id);
      if (found.error) return res.status(found.error.status).json({ error: found.error.message });
      await storage.deleteEmployee(req.params.id);
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Reconciliations ---

  app.post("/api/reconciliations", isAuthenticated, async (req: any, res) => {
    try {
      const employee: Employee = req.employee;
      const allowedStores = await storage.getStoresForEmployee(employee);
      const wanted = req.body.storeId !== undefined ? parseInt(String(req.body.storeId)) : undefined;
      const store = wanted !== undefined ? allowedStores.find((s) => s.id === wanted) : allowedStores.length === 1 ? allowedStores[0] : undefined;
      if (!store) {
        return res.status(400).json({
          error: allowedStores.length === 0
            ? "Your account isn't assigned to a store. Ask your manager."
            : "Pick which store you're reconciling for.",
        });
      }

      // Every check with an amount needs its date, number and name.
      const checks = [1, 2, 3].map((n) => ({
        n,
        amount: num(req.body[`check${n}Amount`]),
        date: String(req.body[`check${n}Date`] ?? "").trim(),
        number: String(req.body[`check${n}Number`] ?? "").trim(),
        name: String(req.body[`check${n}Name`] ?? "").trim(),
      }));
      for (const c of checks) {
        if (Number.isNaN(c.amount)) return res.status(400).json({ error: `Check ${c.n} amount isn't a number.` });
        if (c.amount > 0 && (!c.date || !c.number || !c.name)) {
          return res.status(400).json({ error: `Check ${c.n} needs a date, check number and name.` });
        }
      }

      const vendor = z.array(vendorCheckSchema).max(50).parse(req.body.vendorChecks ?? []);

      const startingCash = num(req.body.startingCash);
      const cashSales = num(req.body.cashSales);
      const checkSales = num(req.body.checkSales);
      const cashOut = num(req.body.cashOut);
      const cashCount = num(req.body.cashCount);
      if ([startingCash, cashSales, checkSales, cashOut, cashCount].some(Number.isNaN)) {
        return res.status(400).json({ error: "One of the dollar amounts isn't a number." });
      }

      const totalChecks = checks.reduce((sum, c) => sum + c.amount, 0);
      const checksMatch = Math.abs(totalChecks - checkSales) < 0.01;
      const override = req.body.checkMismatchOverride === true;
      if (!checksMatch && !override) {
        return res.status(400).json({
          code: "CHECK_MISMATCH",
          error: `Check sales ($${checkSales.toFixed(2)}) doesn't match the checks entered ($${totalChecks.toFixed(2)}).`,
        });
      }

      const expectedDeposit = cashSales + checkSales - cashOut;
      const actualDeposit = (cashCount - startingCash) + totalChecks;
      const difference = cents(actualDeposit - expectedDeposit);
      const expectedCash = cents(startingCash + cashSales - cashOut);

      // Silent flag for the manager's morning review. The employee is never told.
      const needsReview = Math.abs(difference) > parseFloat(store.tolerance) || (!checksMatch && override);

      const validated = insertReconciliationSchema.parse({
        cashSales: req.body.cashSales,
        checkSales: req.body.checkSales,
        cashOut: req.body.cashOut,
        startingCash: req.body.startingCash,
        check1Date: checks[0].date || null,
        check1Number: checks[0].number || null,
        check1Name: checks[0].name || null,
        check1Amount: checks[0].amount || '0.00',
        check2Date: checks[1].date || null,
        check2Number: checks[1].number || null,
        check2Name: checks[1].name || null,
        check2Amount: checks[1].amount || '0.00',
        check3Date: checks[2].date || null,
        check3Number: checks[2].number || null,
        check3Name: checks[2].name || null,
        check3Amount: checks[2].amount || '0.00',
        hundreds: req.body.hundreds,
        fifties: req.body.fifties,
        twenties: req.body.twenties,
        tens: req.body.tens,
        fives: req.body.fives,
        ones: req.body.ones,
        quarters: req.body.quarters,
        dimes: req.body.dimes,
        nickels: req.body.nickels,
        pennies: req.body.pennies,
        cashCount: req.body.cashCount,
        expectedCash,
        difference,
        notes: req.body.notes,
        status: 'completed',
        userId: employee.id,
        userName: employee.name,
        storeId: store.id,
        storeName: store.name,
        companyId: store.companyId,
        needsReview,
        checkMismatchOverride: !checksMatch && override,
      });

      const reconciliation = await storage.createReconciliation(validated, vendor);
      res.status(201).json(redactForStaff(reconciliation));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // History: platform owner (pick a company), company admin (their company), manager (their stores).
  // ?review=1 lists submitted deposits still waiting for a manager to verify.
  app.get("/api/reconciliations", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const companyId = companyScope(emp, req.query.companyId);
      let storeIds = await liveStoreScope(emp);
      const wanted = req.query.storeId ? parseInt(req.query.storeId as string) : undefined;
      if (wanted !== undefined) storeIds = storeIds && !storeIds.includes(wanted) ? [] : [wanted];
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 200;
      const records = await storage.getReconciliations({
        companyId, storeIds, limit, pendingReview: req.query.review === "1", includeVoided: req.query.voided === "1",
      });
      res.json(records.map((r) => lockFor(emp, r)));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Excel log: one workbook, one tab per store. ?storeId= for one store, or ?companyId= (platform owner)
  // for everything the company owns; optional ?from=YYYY-MM-DD&to=YYYY-MM-DD.
  app.get("/api/export/excel", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const companyId = companyScope(emp, req.query.companyId);
      let storeIds = await liveStoreScope(emp);
      const wanted = req.query.storeId ? parseInt(req.query.storeId as string) : undefined;
      if (wanted !== undefined) storeIds = storeIds && !storeIds.includes(wanted) ? [] : [wanted];
      if (companyId === undefined && wanted === undefined) {
        return res.status(400).json({ error: "Pick a company to export." });
      }

      const from = req.query.from ? new Date(`${req.query.from}T00:00:00`) : undefined;
      const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : undefined;

      const storeList = await storage.getStores({ companyId, storeIds });
      const found = await storage.getReconciliations({
        storeIds: storeList.map((s) => s.id), from, to, limit: 100000, includeVoided: req.query.voided === "1",
      });
      const records = found.filter((r) => !isLockedFor(emp, r));

      const buffer = generateStoreWorkbook(
        storeList.map((s) => ({ name: s.name, reconciliations: records.filter((r) => r.storeId === s.id) })),
      );

      const stamp = new Date().toISOString().slice(0, 10);
      const label = (wanted !== undefined ? "store" : (storeList[0]?.companyName ?? "company")).replace(/[^A-Za-z0-9]+/g, "-");
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=TillVerify-${label}-${stamp}.xlsx`);
      res.send(buffer);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/reconciliations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const reconciliation = await storage.getReconciliation(parseInt(req.params.id));
      if (!reconciliation) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(emp, reconciliation))) return res.status(403).json({ error: "Forbidden" });
      res.json(emp.role === "employee" ? redactForStaff(reconciliation) : lockFor(emp, reconciliation));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/reconciliations/:id/pdf", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const reconciliation = await storage.getReconciliation(id);
      if (!reconciliation) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(req.employee, reconciliation))) return res.status(403).json({ error: "Forbidden" });
      if (isLockedFor(req.employee, reconciliation)) {
        return res.status(403).json({ error: "This report unlocks once the deposit has been verified." });
      }

      const company = reconciliation.companyId ? await storage.getCompany(reconciliation.companyId) : undefined;
      const pdfBuffer = generateReconciliationPDF(reconciliation, company?.logo);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=reconciliation-${id}.pdf`);
      res.send(pdfBuffer);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Submitting is required: it finalizes the record in the app's own log (the source
  // for the Excel export). A store's Google Sheet copy is optional and never blocks it.
  app.post("/api/reconciliations/:id/submit", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const reconciliation = await storage.getReconciliation(id);

      if (!reconciliation) return res.status(404).json({ error: "Reconciliation not found" });
      if (reconciliation.userId !== req.employee.id) {
        return res.status(403).json({ error: "Forbidden: You can only submit your own reconciliations" });
      }
      if (reconciliation.isSubmitted) return res.status(400).json({ error: "This reconciliation has already been submitted" });
      if (await isStorePaused(reconciliation.storeId)) return res.status(403).json({ error: "This store is paused." });
      const blocked = voidBlock(reconciliation);
      if (blocked) return res.status(400).json({ error: blocked });

      await storage.markReconciliationAsSubmitted(id);
      inBackground(notifyCloseSubmitted(id));

      const store = reconciliation.storeId ? await storage.getStore(reconciliation.storeId) : undefined;
      if (store?.googleSheetId) {
        try {
          await submitToGoogleSheets(reconciliation, store.googleSheetId);
        } catch (sheetError: any) {
          console.error(`Google Sheets copy failed for reconciliation ${id}:`, sheetError.message);
        }
      }

      res.json(redactForStaff((await storage.getReconciliation(id))!));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Morning deposit verification. The manager counts the deposit bag BEFORE seeing
  // what was submitted. Match = verified. No match = count again; if the second
  // count still doesn't match, it is recorded as confirmed off (a note is required).
  app.post("/api/reconciliations/:id/verify", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const body = verifySchema.parse(req.body);
      const rec = await storage.getReconciliation(parseInt(req.params.id));
      if (!rec) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(emp, rec))) return res.status(403).json({ error: "Forbidden" });
      if (!rec.isSubmitted) return res.status(400).json({ error: "This deposit hasn't been submitted yet." });
      if (voidBlock(rec)) return res.status(400).json({ error: voidBlock(rec) });
      if (rec.verificationStatus !== "pending") return res.status(400).json({ error: "This deposit was already verified." });

      const expected = closerTotal(rec);
      const matches = (n: number) => Math.abs(n - expected) < 0.005;
      // Once both counts are locked, whoever adds the reason doesn't replace who counted.
      const locked = rec.verifyCount2 !== null;
      const who = locked
        ? { verifiedBy: rec.verifiedBy!, verifiedByName: rec.verifiedByName! }
        : { verifiedBy: emp.id, verifiedByName: emp.name };

      // The bag can match the closer's count while that count doesn't match TM. Either way of
      // being off goes on to approval, where the figures are shown for the first time.
      const record = async (counts: { count1: number; count2?: number; note?: string }, bagMatched: boolean) => {
        const status = bagMatched && !rec.needsReview ? "verified" : "awaiting_approval";
        await storage.saveVerification(rec.id, { ...who, ...counts, status });
        if (status === "verified") {
          inBackground(notifyApproved(rec.id));
          return res.json({ result: "verified", firstCountWasOff: counts.count2 !== undefined });
        }
        const bag = counts.count2 ?? counts.count1;
        if (!bagMatched) inBackground(notifyDepositOff(rec.id, expected, bag, who.verifiedByName, counts.note ?? ""));
        return res.json({ result: "approval_needed", bagMatched, record: await storage.getReconciliation(rec.id) });
      };

      const note = body.note?.trim();
      if (!locked) {
        if (matches(body.count1)) return await record({ count1: body.count1 }, true);
        if (body.count2 === undefined) return res.json({ result: "recount_needed" });
        if (matches(body.count2)) return await record({ count1: body.count1, count2: body.count2, note }, true);
      }
      const counts = locked
        ? { count1: num(rec.verifyCount1), count2: num(rec.verifyCount2), note }
        : { count1: body.count1, count2: body.count2!, note };
      if (!counts.note) {
        // Still off after two counts: keep them, then show what should be there so a reason can be given.
        if (!locked) await storage.lockCounts(rec.id, { ...who, ...counts });
        return res.json({ result: "note_needed", record: await storage.getReconciliation(rec.id) });
      }
      await record(counts, false);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // Sign off a deposit that was off, fixing typed amounts if need be. A store manager may
  // approve once; after that only a Company Admin or the platform owner can correct it.
  app.post("/api/reconciliations/:id/approve", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const body = approveSchema.parse(req.body);
      const rec = await storage.getReconciliation(parseInt(req.params.id));
      if (!rec) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(emp, rec))) return res.status(403).json({ error: "Forbidden" });
      if (!rec.isSubmitted) return res.status(400).json({ error: "This deposit hasn't been submitted yet." });
      if (voidBlock(rec)) return res.status(400).json({ error: voidBlock(rec) });
      if (rec.verificationStatus === "pending") return res.status(400).json({ error: "Count the deposit bag first." });
      const correction = rec.verificationStatus !== "awaiting_approval";
      if (correction && emp.role === "manager") {
        return res.status(403).json({ error: "This deposit is already approved. Ask a Company Admin to change it." });
      }

      const changes: { field: string; from: number; to: number }[] = [];
      const patch: Record<string, unknown> = {};
      const fields = [
        ["cashSales", "TM cash"], ["checkSales", "TM checks"], ["cashOut", "Cash out"],
        ["check1Amount", "Check 1"], ["check2Amount", "Check 2"], ["check3Amount", "Check 3"],
      ] as const;
      for (const [key, label] of fields) {
        const next = body[key];
        if (next === undefined || cents(next) === cents(num(rec[key]))) continue;
        changes.push({ field: label, from: num(rec[key]), to: cents(next) });
        patch[key] = next.toFixed(2);
      }
      const vendorAmounts: { id: number; amount: number }[] = [];
      for (const v of body.vendorChecks ?? []) {
        const current = rec.vendorChecks.find((c) => c.id === v.id);
        if (!current) return res.status(400).json({ error: "That vendor check isn't on this deposit." });
        if (cents(v.amount) === cents(num(current.amount))) continue;
        changes.push({ field: `Vendor check #${current.checkNumber}`, from: num(current.amount), to: cents(v.amount) });
        vendorAmounts.push({ id: v.id, amount: v.amount });
      }

      const amount = cents(body.amount);
      if (correction && cents(finalDeposit(rec)) !== amount) {
        changes.push({ field: "Approved deposit", from: finalDeposit(rec), to: amount });
      }

      // Keep the stored comparison in step with any corrected figures
      const fixed = {
        ...rec,
        ...patch,
        vendorCheckTotal: cents(
          rec.vendorChecks.reduce((sum, c) => sum + (vendorAmounts.find((v) => v.id === c.id)?.amount ?? num(c.amount)), 0),
        ),
        approvedAmount: null,
      };
      const note = body.note || null;
      const now = new Date();
      const saved = await storage.saveApproval(
        rec.id,
        rec.verificationStatus,
        {
          ...patch,
          expectedCash: (num(rec.startingCash) + num(fixed.cashSales) - num(fixed.cashOut)).toFixed(2),
          difference: (closerTotal(fixed) - fixed.vendorCheckTotal - tmSales(fixed)).toFixed(2),
          verificationStatus: "approved",
          approvedAt: now,
          approvedBy: emp.id,
          approvedByName: emp.name,
          approvedAmount: amount.toFixed(2),
          approvalReason: body.reason,
          approvalNote: note,
          changeLog: [
            ...rec.changeLog,
            {
              at: now.toISOString(), byId: emp.id, byName: emp.name,
              kind: correction ? "correction" : "approval", amount, reason: body.reason, note, changes,
            },
          ],
        },
        vendorAmounts,
      );
      if (!saved) return res.status(409).json({ error: "Someone else just changed this deposit. Close and open it again." });

      inBackground(notifyApproved(rec.id, { correction, previousTotal: finalDeposit(rec) }));
      res.json({ result: "approved" });
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // --- Voids. Nothing is deleted: a voided close keeps its figures and its history. ---

  const voidStep = (emp: Employee, action: "requested" | "declined" | "withdrawn" | "voided", reason: string | null) =>
    ({ at: new Date().toISOString(), byId: emp.id, byName: emp.name, action, reason });
  const CHANGED = "Someone else just changed this close. Refresh and try again.";

  // Managers and Company Admins ask; the Owner and the platform owner can void in one step.
  app.post("/api/reconciliations/:id/void", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const { reason } = voidSchema.parse(req.body);
      const rec = await storage.getReconciliation(parseInt(req.params.id));
      if (!rec) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(emp, rec))) return res.status(403).json({ error: "Forbidden" });
      if (voidBlock(rec)) return res.status(400).json({ error: voidBlock(rec) });

      // Nobody signs off on voiding their own close.
      const now = isOwnerLevel(emp.role) && rec.userId !== emp.id;
      const saved = await storage.saveVoid(rec.id, "none", {
        voidStatus: now ? "voided" : "requested",
        voidRequestedBy: emp.id,
        voidLog: [...rec.voidLog, voidStep(emp, now ? "voided" : "requested", reason)],
      });
      if (!saved) return res.status(409).json({ error: CHANGED });
      inBackground(notifyVoid(rec.id));
      res.json({ result: now ? "voided" : "requested" });
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.post("/api/reconciliations/:id/void/decision", isAuthenticated, requireRole(STAFF_ADMINS), async (req: any, res) => {
    try {
      const emp: Employee = req.employee;
      const { approve } = voidDecisionSchema.parse(req.body);
      const rec = await storage.getReconciliation(parseInt(req.params.id));
      if (!rec) return res.status(404).json({ error: "Reconciliation not found" });
      if (!(await canSeeReconciliation(emp, rec))) return res.status(403).json({ error: "Forbidden" });
      if (rec.voidStatus !== "requested") return res.status(400).json({ error: "There's no void waiting on this close." });

      const mine = rec.voidRequestedBy === emp.id;
      if (approve) {
        if (!isCompanyLevel(emp.role)) return res.status(403).json({ error: "A Company Admin or the Owner has to approve a void." });
        if (mine) return res.status(403).json({ error: "Someone else needs to approve your void request." });
        if (rec.userId === emp.id) return res.status(403).json({ error: "Someone else needs to approve a void of your own close." });
      } else if (!isCompanyLevel(emp.role) && !mine) {
        return res.status(403).json({ error: "Only the person who asked, a Company Admin or the Owner can cancel this." });
      }

      const action = approve ? "voided" : mine ? "withdrawn" : "declined";
      const saved = await storage.saveVoid(rec.id, "requested", {
        voidStatus: approve ? "voided" : "none",
        ...(approve ? {} : { voidRequestedBy: null }),
        voidLog: [...rec.voidLog, voidStep(emp, action, null)],
      });
      if (!saved) return res.status(409).json({ error: CHANGED });
      if (approve) inBackground(notifyVoid(rec.id));
      res.json({ result: action });
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // --- Notifications (platform owner, Company Owner and company admins; managers don't set these up) ---

  // Secret links and tokens are never sent back to the browser, only a short hint of them.
  const publicDestination = ({ webhook, includeAmounts, ...rest }: NotificationDestination) => rest;
  const publicSettings = ({ dmWebhook, slackToken, companyId, ...rest }: NotificationSettings) => rest;

  // The platform owner names the company; everyone else gets their own.
  const notificationCompany = async (actor: Employee, requested: unknown) => {
    const id = actor.role === "admin" ? Number(requested) || 0 : actor.companyId;
    return id && (await storage.getCompany(id)) ? id : undefined;
  };

  async function loadDestination(actor: Employee, id: string) {
    const dest = await storage.getNotificationDestination(parseInt(id) || 0);
    if (!dest || (actor.role !== "admin" && dest.companyId !== actor.companyId)) return undefined;
    return dest;
  }

  async function storesProblem(companyId: number, storeIds: number[]): Promise<string | null> {
    const valid = new Set((await storage.getStores({ companyId })).map((s) => s.id));
    return storeIds.every((id) => valid.has(id)) ? null : "One of those stores doesn't belong to this company.";
  }

  app.get("/api/notifications", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const companyId = await notificationCompany(req.employee, req.query.companyId);
      if (!companyId) return res.status(400).json({ error: "Pick a company." });
      const stores = await storage.getStores({ companyId });
      const managers = await Promise.all(stores.map((s) => storage.getStoreManagers(s.id)));
      const owner = await storage.getCompanyOwner(companyId);
      res.json({
        // Who hears about a voided deposit (that part can't be switched off).
        owner: owner ? { name: owner.name, email: owner.email, active: owner.active } : null,
        settings: publicSettings(await storage.getNotificationSettings(companyId)),
        recipients: (await storage.getNotificationDestinations(companyId)).map(publicDestination),
        managersByStore: stores.map((s, i) => ({ store: s.name, managers: managers[i] })),
        // Stores whose manager messages would reach nobody.
        storesWithoutManagerEmail: stores.filter((_, i) => !managers[i].some((m) => m.email)).map((s) => s.name),
      });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/notifications/settings", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const { companyId: requested, dmWebhookUrl, slackToken, ...body } = notificationSettingsSchema.parse(req.body);
      const companyId = await notificationCompany(req.employee, requested);
      if (!companyId) return res.status(400).json({ error: "Pick a company." });
      // Void messages travel over this, so only an Owner can change or remove it.
      const connection = dmWebhookUrl !== undefined || slackToken !== undefined || body.dmService !== undefined;
      if (connection && !isOwnerLevel(req.employee.role)) {
        return res.status(403).json({ error: "Only the Owner can change the message connection." });
      }
      const problem =
        (dmWebhookUrl ? webhookProblem("teams", dmWebhookUrl) : null) ?? (slackToken ? slackTokenProblem(slackToken) : null);
      if (problem) return res.status(400).json({ error: problem });
      const patch = {
        ...body,
        ...(dmWebhookUrl === undefined ? {} : dmWebhookUrl ? sealDmLink(dmWebhookUrl) : { dmWebhook: null, dmWebhookHint: null }),
        ...(slackToken === undefined ? {} : slackToken ? sealSlackToken(slackToken) : { slackToken: null, slackTokenHint: null }),
        ...(dmWebhookUrl !== undefined || slackToken !== undefined || body.dmService ? { dmLastError: null } : {}),
      };
      res.json(publicSettings(await storage.updateNotificationSettings(companyId, patch)));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.post("/api/notifications/test-dm", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const companyId = await notificationCompany(req.employee, req.body?.companyId);
      if (!companyId) return res.status(400).json({ error: "Pick a company." });
      const email = z.string().trim().email("Enter the email address to send the test to").parse(req.body?.email);
      const problem = await sendTestDirect(companyId, email);
      if (problem) return res.status(400).json({ error: problem });
      res.json({ ok: true });
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.post("/api/notifications", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const { webhookUrl, email, events, companyId: requested, ...body } = notificationSchema.parse(req.body);
      const companyId = await notificationCompany(req.employee, requested);
      if (!companyId) return res.status(400).json({ error: "Pick a company." });
      const person = body.kind === "person";
      if (body.isBookkeeper && !isOwnerLevel(req.employee.role)) {
        return res.status(403).json({ error: "Only the Owner can choose the bookkeeper." });
      }
      if (person && !email) return res.status(400).json({ error: "Enter their work email." });
      if (!person && !webhookUrl) return res.status(400).json({ error: "Paste the webhook link." });
      const problem =
        (body.kind === "person" ? null : webhookProblem(body.kind, webhookUrl!)) ?? (await storesProblem(companyId, body.storeIds));
      if (problem) return res.status(400).json({ error: problem });
      if ((await storage.getNotificationDestinations(companyId)).length >= 20) {
        return res.status(400).json({ error: "That's the most recipients a company can have." });
      }
      const created = await storage.createNotificationDestination({
        ...body,
        companyId,
        events: events ?? [],
        ...(person ? { email } : sealWebhook(webhookUrl!)),
      });
      res.status(201).json(publicDestination(created));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/notifications/:id", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const dest = await loadDestination(req.employee, req.params.id);
      if (!dest) return res.status(404).json({ error: "Not found" });
      const { webhookUrl, email, events, companyId: _ignored, ...body } = notificationSchema.parse(req.body);
      const person = body.kind === "person";
      if (!isOwnerLevel(req.employee.role)) {
        const flagging = body.isBookkeeper !== undefined && body.isBookkeeper !== dest.isBookkeeper;
        const moving = dest.isBookkeeper && (body.kind !== dest.kind || !!webhookUrl || (!!email && email !== dest.email));
        if (flagging || moving) return res.status(403).json({ error: "Only the Owner can change who the bookkeeper is." });
      }
      if (person && !(email || dest.email)) return res.status(400).json({ error: "Enter their work email." });
      if (!person && body.kind !== dest.kind && !webhookUrl) return res.status(400).json({ error: "Paste the new webhook link." });
      const problem =
        (body.kind !== "person" && webhookUrl ? webhookProblem(body.kind, webhookUrl) : null) ??
        (await storesProblem(dest.companyId, body.storeIds));
      if (problem) return res.status(400).json({ error: problem });
      const patch = {
        ...body,
        ...(events ? { events } : {}),
        ...(person
          ? { email: email || dest.email, webhook: null, webhookHint: null }
          : { email: null, ...(webhookUrl ? { ...sealWebhook(webhookUrl), lastError: null } : {}) }),
      };
      res.json(publicDestination((await storage.updateNotificationDestination(dest.id, patch))!));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/notifications/:id", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const dest = await loadDestination(req.employee, req.params.id);
      if (!dest) return res.status(404).json({ error: "Not found" });
      if (dest.isBookkeeper && !isOwnerLevel(req.employee.role)) {
        return res.status(403).json({ error: "Only the Owner can remove the bookkeeper." });
      }
      await storage.deleteNotificationDestination(dest.id);
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/notifications/:id/test", isAuthenticated, requireRole(COMPANY_LEVEL), async (req: any, res) => {
    try {
      const dest = await loadDestination(req.employee, req.params.id);
      if (!dest) return res.status(404).json({ error: "Not found" });
      const problem = await sendTest(dest);
      if (problem) return res.status(400).json({ error: problem });
      res.json({ ok: true });
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
