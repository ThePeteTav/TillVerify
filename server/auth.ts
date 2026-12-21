import session from "express-session";
import connectPg from "connect-pg-simple";
import rateLimit from "express-rate-limit";
import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { storage } from "./storage";
import type { Employee } from "@shared/schema";

declare module "express-session" {
  interface SessionData {
    employeeId?: string;
  }
}

export function getSession() {
  const sessionTtl = 7 * 24 * 60 * 60 * 1000; // 7 days
  const pgStore = connectPg(session);
  const sessionStore = new pgStore({
    pool,
    createTableIfMissing: false,
    ttl: sessionTtl,
    tableName: "sessions",
  });
  return session({
    secret: process.env.SESSION_SECRET!,
    store: sessionStore,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      maxAge: sessionTtl,
    },
  });
}

// A 4-5 digit PIN has a small keyspace, so guessing is throttled two ways:
// per Employee ID (5 wrong PINs, then a 15 minute lockout) and per IP.
const failedPerIdLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `id:${String(req.body?.loginId ?? "none")}`,
  message: { message: "Too many wrong PINs for this ID. Try again in 15 minutes." },
});

const perIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again later." },
});

export async function describeUser(employee: Employee) {
  const store = employee.storeId ? await storage.getStore(employee.storeId) : undefined;
  return {
    id: employee.id,
    loginId: employee.loginId,
    name: employee.name,
    role: employee.role,
    storeId: employee.storeId,
    storeName: store?.name ?? null,
  };
}

export function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());

  app.post("/api/auth/login", perIpLimiter, failedPerIdLimiter, async (req, res) => {
    try {
      const { loginId, pin } = req.body;
      if (typeof loginId !== "string" || typeof pin !== "string" || !loginId || !pin) {
        return res.status(400).json({ message: "Employee ID and PIN are required" });
      }

      const employee = await storage.verifyLogin(loginId.trim(), pin);
      if (!employee) {
        return res.status(401).json({ message: "Incorrect ID or PIN" });
      }

      req.session.employeeId = employee.id;
      res.json(await describeUser(employee));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/auth/logout", (req, res) => {
    req.session.destroy(() => {
      res.clearCookie("connect.sid");
      res.json({ ok: true });
    });
  });

  app.get("/api/auth/user", async (req, res) => {
    if (!req.session.employeeId) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    const employee = await storage.getEmployee(req.session.employeeId);
    if (!employee || !employee.active) {
      return res.status(401).json({ message: "Unauthorized" });
    }
    res.json(await describeUser(employee));
  });
}

export const isAuthenticated: RequestHandler = async (req: any, res, next) => {
  if (!req.session.employeeId) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  const employee = await storage.getEmployee(req.session.employeeId);
  if (!employee || !employee.active) {
    return res.status(401).json({ message: "Unauthorized" });
  }
  req.employee = employee;
  next();
};

export function requireRole(roles: string[]): RequestHandler {
  return (req: any, res, next) => {
    if (!req.employee || !roles.includes(req.employee.role)) {
      return res.status(403).json({ message: "Forbidden" });
    }
    next();
  };
}
