import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import {
  insertReconciliationSchema,
  insertSettingsSchema,
  insertEmployeeSchema,
  updateEmployeeSchema,
  storeSchema,
  storeGroupSchema,
  type Employee,
  type Reconciliation,
} from "@shared/schema";
import { setupAuth, isAuthenticated, requireRole } from "./auth";
import { generateReconciliationPDF, generateStoreWorkbook } from "./reportGenerator";
import { submitToGoogleSheets } from "./googleSheets";

const ADMIN_ONLY = ["admin"];
const ADMIN_ROLES = ["admin", "manager"];

// Admins see every store. Managers are limited to their own store.
// (undefined = no restriction.)
function visibleStoreIds(employee: Employee): number[] | undefined {
  if (employee.role === "admin") return undefined;
  return employee.storeId ? [employee.storeId] : [];
}

function canSeeReconciliation(employee: Employee, rec: Reconciliation): boolean {
  if (rec.userId === employee.id) return true;
  if (employee.role === "admin") return true;
  return employee.role === "manager" && !!employee.storeId && rec.storeId === employee.storeId;
}

function errorMessage(error: any): string {
  if (error?.code === "23505") return "That name or Employee ID is already in use.";
  if (error?.issues?.[0]) return `${error.issues[0].path.join(".")}: ${error.issues[0].message}`;
  return error?.message ?? "Something went wrong";
}

export async function registerRoutes(app: Express): Promise<Server> {
  setupAuth(app);

  // --- This employee's store (starting cash, tolerance) ---

  app.get("/api/my-store", isAuthenticated, async (req: any, res) => {
    try {
      const store = req.employee.storeId ? await storage.getStore(req.employee.storeId) : undefined;
      if (!store) {
        return res.status(404).json({ error: "Your account is not assigned to a store. Ask an admin." });
      }
      res.json(store);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Stores & store groups ---

  app.get("/api/stores", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      res.json(await storage.getStores(visibleStoreIds(req.employee)));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/stores", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      res.status(201).json(await storage.createStore(storeSchema.parse(req.body)));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/stores/:id", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      const store = await storage.updateStore(parseInt(req.params.id), storeSchema.parse(req.body));
      if (!store) return res.status(404).json({ error: "Store not found" });
      res.json(store);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/stores/:id", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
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

  app.get("/api/store-groups", isAuthenticated, requireRole(ADMIN_ONLY), async (_req, res) => {
    try {
      res.json(await storage.getGroups());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/store-groups", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      const { name } = storeGroupSchema.parse(req.body);
      res.status(201).json(await storage.createGroup(name));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/store-groups/:id", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      const { name } = storeGroupSchema.parse(req.body);
      const group = await storage.updateGroup(parseInt(req.params.id), name);
      if (!group) return res.status(404).json({ error: "Group not found" });
      res.json(group);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/store-groups/:id", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      await storage.deleteGroup(parseInt(req.params.id));
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Employee management ---
  // Admin: everyone, any store. Manager: only "employee" accounts in their own store.

  app.get("/api/employees", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      res.json(await storage.getAllEmployees(visibleStoreIds(req.employee)));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/employees", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      const validated = insertEmployeeSchema.parse(req.body);
      if (req.employee.role === "manager") {
        if (validated.role !== "employee") {
          return res.status(403).json({ error: "Managers can only add regular employees." });
        }
        validated.storeId = req.employee.storeId;
      }
      res.status(201).json(await storage.createEmployee(validated));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.put("/api/employees/:id", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      const validated = updateEmployeeSchema.parse(req.body);
      const target = await storage.getEmployee(req.params.id);
      if (!target) return res.status(404).json({ error: "Employee not found" });

      if (req.employee.role === "manager") {
        if (target.storeId !== req.employee.storeId || target.role !== "employee") {
          return res.status(403).json({ error: "Managers can only edit regular employees in their own store." });
        }
        if ((validated.role && validated.role !== "employee") ||
            (validated.storeId !== undefined && validated.storeId !== req.employee.storeId)) {
          return res.status(403).json({ error: "Managers can't change role or store." });
        }
      }
      if (target.id === req.employee.id && (validated.active === false || (validated.role && validated.role !== target.role))) {
        return res.status(400).json({ error: "You can't deactivate your own account or change your own role." });
      }

      res.json(await storage.updateEmployee(req.params.id, validated));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  app.delete("/api/employees/:id", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      if (req.params.id === req.employee.id) {
        return res.status(400).json({ error: "You cannot delete your own account" });
      }
      const target = await storage.getEmployee(req.params.id);
      if (!target) return res.status(404).json({ error: "Employee not found" });
      if (req.employee.role === "manager" &&
          (target.storeId !== req.employee.storeId || target.role !== "employee")) {
        return res.status(403).json({ error: "Managers can only remove regular employees in their own store." });
      }
      await storage.deleteEmployee(req.params.id);
      res.status(204).end();
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // --- Company-wide settings (logo) ---

  app.get("/api/settings", isAuthenticated, async (_req, res) => {
    try {
      res.json(await storage.getSettings());
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.put("/api/settings", isAuthenticated, requireRole(ADMIN_ONLY), async (req, res) => {
    try {
      res.json(await storage.updateSettings(insertSettingsSchema.parse(req.body)));
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // --- Reconciliations ---

  app.post("/api/reconciliations", isAuthenticated, async (req: any, res) => {
    try {
      const employee: Employee = req.employee;
      const store = employee.storeId ? await storage.getStore(employee.storeId) : undefined;
      if (!store) {
        return res.status(400).json({ error: "Your account is not assigned to a store. Ask an admin." });
      }

      const totalChecks = parseFloat(req.body.check1Amount || '0') + parseFloat(req.body.check2Amount || '0') + parseFloat(req.body.check3Amount || '0');
      const expectedDeposit = parseFloat(req.body.startingCash) + parseFloat(req.body.cashSales) + parseFloat(req.body.checkSales) - parseFloat(req.body.cashOut);
      const actualDeposit = parseFloat(req.body.cashCount) + totalChecks;
      const difference = actualDeposit - expectedDeposit;
      const expectedCash = parseFloat(req.body.startingCash) + parseFloat(req.body.cashSales) - parseFloat(req.body.cashOut);

      const validated = insertReconciliationSchema.parse({
        cashSales: req.body.cashSales,
        checkSales: req.body.checkSales,
        cashOut: req.body.cashOut,
        startingCash: req.body.startingCash,
        check1Date: req.body.check1Date || null,
        check1Number: req.body.check1Number || null,
        check1Name: req.body.check1Name || null,
        check1Amount: req.body.check1Amount || '0.00',
        check2Date: req.body.check2Date || null,
        check2Number: req.body.check2Number || null,
        check2Name: req.body.check2Name || null,
        check2Amount: req.body.check2Amount || '0.00',
        check3Date: req.body.check3Date || null,
        check3Number: req.body.check3Number || null,
        check3Name: req.body.check3Name || null,
        check3Amount: req.body.check3Amount || '0.00',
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
        expectedCash: expectedCash,
        difference: difference,
        notes: req.body.notes,
        status: req.body.status || 'completed',
        userId: employee.id,
        userName: employee.name,
        storeId: store.id,
        storeName: store.name,
      });

      const reconciliation = await storage.createReconciliation(validated);
      res.status(201).json(reconciliation);
    } catch (error: any) {
      res.status(400).json({ error: errorMessage(error) });
    }
  });

  // History view: admin sees every store, manager sees their own store.
  app.get("/api/reconciliations", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      const scope = visibleStoreIds(req.employee);
      let storeIds = scope;
      const wanted = req.query.storeId ? parseInt(req.query.storeId as string) : undefined;
      if (wanted !== undefined) {
        storeIds = scope && !scope.includes(wanted) ? [] : [wanted];
      }
      const limit = req.query.limit ? parseInt(req.query.limit as string) : 200;
      res.json(await storage.getReconciliations({ storeIds, limit }));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Excel log: one workbook, one tab per store. Optional ?storeId= or ?groupId=,
  // plus ?from=YYYY-MM-DD&to=YYYY-MM-DD.
  app.get("/api/export/excel", isAuthenticated, requireRole(ADMIN_ROLES), async (req: any, res) => {
    try {
      const scope = visibleStoreIds(req.employee);
      let ids = scope;
      let label = "all-stores";

      if (req.query.storeId) {
        const id = parseInt(req.query.storeId as string);
        ids = scope && !scope.includes(id) ? [] : [id];
        label = "store";
      } else if (req.query.groupId) {
        const groupIds = await storage.getStoreIdsInGroup(parseInt(req.query.groupId as string));
        ids = scope ? groupIds.filter((id) => scope.includes(id)) : groupIds;
        label = "store-group";
      }

      const from = req.query.from ? new Date(`${req.query.from}T00:00:00`) : undefined;
      const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999`) : undefined;

      const storeList = await storage.getStores(ids);
      const records = await storage.getReconciliations({
        storeIds: storeList.map((s) => s.id),
        from,
        to,
        limit: 100000,
      });

      const buffer = generateStoreWorkbook(
        storeList.map((s) => ({
          name: s.name,
          reconciliations: records.filter((r) => r.storeId === s.id),
        })),
      );

      const stamp = new Date().toISOString().slice(0, 10);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename=TillVerify-${label}-${stamp}.xlsx`);
      res.send(buffer);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/reconciliations/:id", isAuthenticated, async (req: any, res) => {
    try {
      const reconciliation = await storage.getReconciliation(parseInt(req.params.id));
      if (!reconciliation) {
        return res.status(404).json({ error: "Reconciliation not found" });
      }
      if (!canSeeReconciliation(req.employee, reconciliation)) {
        return res.status(403).json({ error: "Forbidden" });
      }
      res.json(reconciliation);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/reconciliations/:id/pdf", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const reconciliation = await storage.getReconciliation(id);
      if (!reconciliation) {
        return res.status(404).json({ error: "Reconciliation not found" });
      }
      if (!canSeeReconciliation(req.employee, reconciliation)) {
        return res.status(403).json({ error: "Forbidden" });
      }

      const settings = await storage.getSettings();
      const pdfBuffer = generateReconciliationPDF(reconciliation, settings);

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename=reconciliation-${id}.pdf`);
      res.send(pdfBuffer);
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  // Submitting is required: it finalizes the record in the app's own log (the
  // source for the Excel export). If the store has a Google Sheet configured a
  // copy is pushed too, but a Google failure never blocks the submission.
  app.post("/api/reconciliations/:id/submit", isAuthenticated, async (req: any, res) => {
    try {
      const id = parseInt(req.params.id);
      const reconciliation = await storage.getReconciliation(id);

      if (!reconciliation) {
        return res.status(404).json({ error: "Reconciliation not found" });
      }
      if (reconciliation.userId !== req.employee.id) {
        return res.status(403).json({ error: "Forbidden: You can only submit your own reconciliations" });
      }
      if (reconciliation.isSubmitted) {
        return res.status(400).json({ error: "This reconciliation has already been submitted" });
      }

      await storage.markReconciliationAsSubmitted(id);

      const store = reconciliation.storeId ? await storage.getStore(reconciliation.storeId) : undefined;
      if (store?.googleSheetId) {
        try {
          await submitToGoogleSheets(reconciliation, store.googleSheetId);
        } catch (sheetError: any) {
          console.error(`Google Sheets copy failed for reconciliation ${id}:`, sheetError.message);
        }
      }

      res.json(await storage.getReconciliation(id));
    } catch (error: any) {
      res.status(500).json({ error: error.message });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
