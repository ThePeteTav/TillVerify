import session from "express-session";
import connectPg from "connect-pg-simple";
import rateLimit from "express-rate-limit";
import type { Express, RequestHandler } from "express";
import { pool } from "./db";
import { storage } from "./storage";
import type { Employee } from "@shared/schema";
import { credentialProblem, MAY_USE_PASSWORD, seesWholeCompany } from "@shared/roles";
import { newEnrollment, checkCode, encryptSecret, decryptSecret, newRecoveryCodes, verifySecondStep } from "./twoFactor";
import { checkRegistration, checkSignIn, newChallenge, rpIdFor } from "./passkeys";

declare module "express-session" {
  interface SessionData {
    employeeId?: string;
    // The company a Company Admin is currently working in (they may be assigned to several).
    activeCompanyId?: number;
    // Password was right, waiting for the authenticator code or a passkey.
    pending2fa?: { employeeId: string; expires: number; companyId: number | null; challenge?: string };
    // A passkey being added.
    passkeySetup?: { challenge: string; expires: number };
    // A new authenticator secret being set up (encrypted), not yet confirmed.
    pendingTotpSecret?: string;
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
// per Employee ID (5 wrong tries, then a 15 minute lockout) and per IP.
const failedPerIdLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => `id:${String(req.body?.companySlug ?? "")}:${String(req.body?.loginId ?? "none")}`,
  message: { message: "Too many wrong tries for this ID. Try again in 15 minutes." },
});

const perIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Too many login attempts. Please try again later." },
});

// The authenticator code step: 5 wrong codes per person, then a 15 minute lockout.
const failedSecondStepLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => `2fa:${req.session?.pending2fa?.employeeId ?? req.session?.employeeId ?? "none"}`,
  message: { message: "Too many wrong codes. Try again in 15 minutes." },
});

// Changing your own PIN/password: wrong "current" guesses are throttled per person.
const failedChangeLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req: any) => `change:${req.session?.employeeId ?? "none"}`,
  message: { message: "Too many wrong tries. Try again in 15 minutes." },
});

export function publicCompany(company: { id: number; name: string; slug: string; logo: string | null; primaryColor: string; pausedAt?: Date | null }) {
  return {
    id: company.id, name: company.name, slug: company.slug, logo: company.logo, primaryColor: company.primaryColor,
    paused: !!company.pausedAt,
  };
}

// Deliberately says nothing about why: employees see this too.
const pausedMessage = (name: string) =>
  `TillVerify is paused for ${name}. Nothing has been deleted. Please ask your company's owner to contact TillVerify.`;

// An Owner or Company Admin with several companies works in one at a time. This returns them as if they
// belonged to the company they picked, so everything downstream (stores, reports, employees) is scoped to it.
// The choice is checked on every request, so taking an assignment away takes effect immediately.
async function withActiveCompany(employee: Employee, activeId?: number): Promise<Employee> {
  if (!seesWholeCompany(employee.role) || !activeId || activeId === employee.companyId) return employee;
  const allowed = await storage.getExtraCompanyIds(employee.id);
  return allowed.includes(activeId) ? { ...employee, companyId: activeId } : employee;
}

export async function describeUser(rawEmployee: Employee, activeId?: number) {
  const employee = await withActiveCompany(rawEmployee, activeId);
  const company = employee.companyId ? await storage.getCompany(employee.companyId) : undefined;
  const userStores = await storage.getStoresForEmployee(employee);
  // Only shown when there is more than one, so the company switcher appears just for people who need it.
  const accessible = seesWholeCompany(rawEmployee.role) ? await storage.getCompanies(await storage.getAccessibleCompanyIds(rawEmployee)) : [];
  return {
    id: employee.id,
    loginId: employee.loginId,
    name: employee.name,
    role: employee.role,
    twoFactorEnabled: employee.totpEnabled,
    mustChangePin: employee.mustChangePin,
    companyId: employee.companyId,
    company: company ? publicCompany(company) : null,
    companies: accessible.length > 1 ? accessible.map(publicCompany) : [],
    stores: userStores.map((s) => ({ id: s.id, name: s.name })),
    pausedStores: (await storage.getStoresForEmployee(employee, true)).filter((s) => s.pausedAt).map((s) => s.name),
  };
}

// A fresh session id at login, so an id from before login can never be reused.
function startSession(req: any, employeeId: string, activeCompanyId?: number | null): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.regenerate((err: unknown) => {
      if (err) return reject(err);
      req.session.employeeId = employeeId;
      if (activeCompanyId) req.session.activeCompanyId = activeCompanyId;
      req.session.save((saveErr: unknown) => (saveErr ? reject(saveErr) : resolve()));
    });
  });
}

export function setupAuth(app: Express) {
  app.set("trust proxy", 1);
  app.use(getSession());

  app.post("/api/auth/login", perIpLimiter, failedPerIdLimiter, async (req, res) => {
    try {
      const { loginId, pin, companySlug } = req.body;
      if (typeof loginId !== "string" || typeof pin !== "string" || !loginId || !pin) {
        return res.status(400).json({ message: "Employee ID and PIN or password are required" });
      }
      if (pin.length > 200 || loginId.length > 50) {
        return res.status(401).json({ message: "Incorrect ID or PIN/password" });
      }

      // A company's own login link sends its slug; the main page (no slug) is the platform owner's login.
      let companyId: number | null = null;
      if (companySlug) {
        const company = typeof companySlug === "string" ? await storage.getCompanyBySlug(companySlug) : undefined;
        if (!company) return res.status(401).json({ message: "Incorrect ID or PIN/password" });
        if (company.pausedAt) return res.status(403).json({ message: pausedMessage(company.name), code: "PAUSED" });
        companyId = company.id;
      }

      const employee = await storage.verifyLogin(companyId, loginId.trim(), pin);
      if (!employee) {
        return res.status(401).json({ message: "Incorrect ID or PIN/password" });
      }

      // Two-step login: the password was right, now they also need the code from their phone.
      if (employee.totpEnabled) {
        req.session.employeeId = undefined;
        // A passkey made for this address can be used instead of the code.
        const rpId = rpIdFor(req.hostname);
        const keys = (await storage.getPasskeys(employee.id)).filter((k) => k.rpId === rpId);
        const challenge = keys.length ? newChallenge() : undefined;
        req.session.pending2fa = { employeeId: employee.id, expires: Date.now() + 5 * 60 * 1000, companyId, challenge };
        return res.json({
          twoFactorRequired: true,
          passkey: challenge ? { challenge, rpId, allow: keys.map((k) => k.credentialId) } : undefined,
        });
      }

      // Signing in at a company's own page opens that company.
      await startSession(req, employee.id, companyId);
      res.json(await describeUser(employee, companyId ?? undefined));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Step two of a two-step login: the 6-digit app code, or one of the saved recovery codes.
  app.post("/api/auth/login/2fa", perIpLimiter, failedSecondStepLimiter, async (req, res) => {
    try {
      const pending = req.session.pending2fa;
      if (!pending || pending.expires < Date.now()) {
        req.session.pending2fa = undefined;
        return res.status(401).json({ message: "That sign-in timed out. Please start again." });
      }
      const employee = await storage.getEmployee(pending.employeeId);
      const code = req.body?.code;
      if (!employee || !employee.active || typeof code !== "string" || code.length > 50) {
        return res.status(401).json({ message: "Incorrect code" });
      }
      if (!(await verifySecondStep(employee, code))) {
        return res.status(401).json({ message: "Incorrect code" });
      }
      await startSession(req, employee.id, pending.companyId);
      res.json(await describeUser(employee, pending.companyId ?? undefined));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Step two with a passkey (Face ID, Windows Hello...) in place of the code.
  app.post("/api/auth/login/passkey", perIpLimiter, failedSecondStepLimiter, async (req, res) => {
    try {
      const pending = req.session.pending2fa;
      if (!pending || pending.expires < Date.now()) {
        req.session.pending2fa = undefined;
        return res.status(401).json({ message: "That sign-in timed out. Please start again." });
      }
      const employee = await storage.getEmployee(pending.employeeId);
      const challenge = pending.challenge;
      pending.challenge = undefined; // one try per challenge, so a captured response can't be replayed
      const rpId = rpIdFor(req.hostname);
      const key = employee?.active && employee.totpEnabled
        ? (await storage.getPasskeys(employee.id)).find((k) => k.rpId === rpId && k.credentialId === req.body?.id)
        : undefined;
      const counter = key && challenge ? checkSignIn(req.body, key, { challenge, rpId }) : null;
      if (!employee || !key || counter === null) {
        return res.status(401).json({ message: "That passkey didn't work. Use your code instead." });
      }
      await storage.markPasskeyUsed(key.id, counter);
      await startSession(req, employee.id, pending.companyId);
      res.json(await describeUser(employee, pending.companyId ?? undefined));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // --- Turn two-step login on or off (admin-level logins only) ---

  async function loadAdminLevel(req: any, res: any): Promise<Employee | null> {
    const employee = req.session.employeeId ? await storage.getEmployee(req.session.employeeId) : undefined;
    if (!employee || !employee.active) {
      res.status(401).json({ message: "Unauthorized" });
      return null;
    }
    if (employee.mustChangePin) {
      res.status(403).json({ message: "Choose your own PIN/password first.", code: "CHANGE_PIN" });
      return null;
    }
    if (!MAY_USE_PASSWORD.includes(employee.role)) {
      res.status(403).json({ message: "Two-step login is for admin accounts." });
      return null;
    }
    return employee;
  }

  // Step 1: confirm it's really them (current PIN/password), then hand out a new secret + QR code.
  app.post("/api/auth/2fa/setup", failedChangeLimiter, async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      if (employee.totpEnabled) return res.status(400).json({ message: "Two-step login is already on." });
      const current = req.body?.current;
      if (typeof current !== "string" || !(await storage.verifyLogin(employee.companyId, employee.loginId, current))) {
        return res.status(401).json({ message: "Your current PIN/password is incorrect." });
      }
      const enrollment = await newEnrollment(employee);
      req.session.pendingTotpSecret = encryptSecret(enrollment.secret);
      res.json({ secret: enrollment.secret, qr: enrollment.qr });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Step 2: they type the first code from the app to prove it works. Then it is switched on.
  app.post("/api/auth/2fa/enable", failedSecondStepLimiter, async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      if (!req.session.pendingTotpSecret) return res.status(400).json({ message: "Start the setup again." });
      const secret = decryptSecret(req.session.pendingTotpSecret);
      const step = checkCode(secret, String(req.body?.code ?? ""));
      if (step === null) return res.status(401).json({ message: "That code isn't right. Check your phone's clock and try the next code." });

      const codes = newRecoveryCodes();
      await storage.enableTwoFactor(employee.id, encryptSecret(secret), codes.hashed, step);
      req.session.pendingTotpSecret = undefined;
      // Any other device that was already signed in has not done the second step, so sign it out.
      await pool.query(`DELETE FROM sessions WHERE sess->>'employeeId' = $1 AND sid <> $2`, [employee.id, req.sessionID]);
      res.json({ ok: true, recoveryCodes: codes.plain });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Turning it off needs both the current PIN/password and a valid code (or recovery code).
  app.post("/api/auth/2fa/disable", failedChangeLimiter, async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      if (!employee.totpEnabled) return res.status(400).json({ message: "Two-step login is already off." });
      if (employee.role === "owner") return res.status(400).json({ message: "A company Owner has to keep two-step login on." });
      const { current, code } = req.body ?? {};
      if (typeof current !== "string" || typeof code !== "string" || !(await storage.verifyLogin(employee.companyId, employee.loginId, current))) {
        return res.status(401).json({ message: "Your current PIN/password is incorrect." });
      }
      if (!(await verifySecondStep(employee, code))) return res.status(401).json({ message: "Incorrect code" });
      await storage.disableTwoFactor(employee.id);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // --- Passkeys. They stand in for the code, so they need two-step login on. ---
  app.get("/api/auth/passkeys", async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      const rpId = rpIdFor(req.hostname);
      res.json((await storage.getPasskeys(employee.id)).map((k) => ({
        id: k.id, name: k.name, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt, worksHere: k.rpId === rpId,
      })));
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/auth/passkeys/options", failedChangeLimiter, async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      if (!employee.totpEnabled) return res.status(400).json({ message: "Turn on two-step login first." });
      const current = req.body?.current;
      if (typeof current !== "string" || !(await storage.verifyLogin(employee.companyId, employee.loginId, current))) {
        return res.status(401).json({ message: "Your current PIN/password is incorrect." });
      }
      const keys = await storage.getPasskeys(employee.id);
      if (keys.length >= 10) return res.status(400).json({ message: "Remove a passkey you no longer use first." });
      const challenge = newChallenge();
      const rpId = rpIdFor(req.hostname);
      req.session.passkeySetup = { challenge, expires: Date.now() + 5 * 60 * 1000 };
      // One person can have two accounts here, so the saved passkey says which it is.
      const company = employee.companyId ? await storage.getCompany(employee.companyId) : undefined;
      const label = `${employee.name} - ${company?.name ?? "TillVerify owner"}`;
      res.json({
        challenge,
        rpId,
        user: { id: Buffer.from(employee.id).toString("base64url"), name: label, displayName: label },
        exclude: keys.filter((k) => k.rpId === rpId).map((k) => k.credentialId),
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  app.post("/api/auth/passkeys", failedChangeLimiter, async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      const setup = req.session.passkeySetup;
      req.session.passkeySetup = undefined;
      if (!employee.totpEnabled || !setup || setup.expires < Date.now()) {
        return res.status(400).json({ message: "Start adding the passkey again." });
      }
      const rpId = rpIdFor(req.hostname);
      const passkey = checkRegistration(req.body, { challenge: setup.challenge, rpId });
      if (!passkey) return res.status(400).json({ message: "That passkey couldn't be saved. Please try again." });
      const name = String(req.body?.name ?? "").trim().slice(0, 60) || "Passkey";
      await storage.addPasskey({ ...passkey, employeeId: employee.id, rpId, name });
      res.status(201).json({ ok: true });
    } catch (error: any) {
      res.status(400).json({ message: "That passkey couldn't be saved. It may already be added." });
    }
  });

  app.delete("/api/auth/passkeys/:id", async (req: any, res) => {
    try {
      const employee = await loadAdminLevel(req, res);
      if (!employee) return;
      await storage.deletePasskey(parseInt(req.params.id) || 0, employee.id);
      res.json({ ok: true });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
  });

  // Change your own PIN or password. You must know the current one, except right after signing
  // in with a temporary one.
  app.post("/api/auth/change-credential", failedChangeLimiter, async (req: any, res) => {
    try {
      if (!req.session.employeeId) return res.status(401).json({ message: "Unauthorized" });
      const employee = await storage.getEmployee(req.session.employeeId);
      if (!employee || !employee.active) return res.status(401).json({ message: "Unauthorized" });

      const { current, next } = req.body ?? {};
      const temporary = employee.mustChangePin;
      if (typeof next !== "string" || (!temporary && (typeof current !== "string" || current.length > 200))) {
        return res.status(400).json({ message: "Enter your current PIN/password and the new one." });
      }
      if (!temporary && !(await storage.verifyLogin(employee.companyId, employee.loginId, current))) {
        return res.status(401).json({ message: "Your current PIN/password is incorrect." });
      }

      const problem = credentialProblem(employee.role, next);
      if (problem) return res.status(400).json({ message: problem });
      const unchanged = temporary ? !!(await storage.verifyLogin(employee.companyId, employee.loginId, next)) : next === current;
      if (unchanged) return res.status(400).json({ message: "The new one must be different from the current one." });

      await storage.updateEmployee(employee.id, { pin: next, mustChangePin: false });
      // Sign out every other device that was using this account.
      await pool.query(`DELETE FROM sessions WHERE sess->>'employeeId' = $1 AND sid <> $2`, [employee.id, req.sessionID]);
      res.json({ ok: true });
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
    res.json(await describeUser(employee, req.session.activeCompanyId));
  });

  // An Owner or Company Admin with several companies switches between them without signing in again.
  app.post("/api/auth/switch-company", async (req, res) => {
    try {
      const employee = req.session.employeeId ? await storage.getEmployee(req.session.employeeId) : undefined;
      if (!employee || !employee.active) return res.status(401).json({ message: "Unauthorized" });
      const companyId = Number(req.body?.companyId);
      if (!Number.isInteger(companyId) || !(await storage.getAccessibleCompanyIds(employee)).includes(companyId)) {
        return res.status(403).json({ message: "You don't have access to that company." });
      }
      req.session.activeCompanyId = companyId;
      req.session.save(async (err) => {
        if (err) return res.status(500).json({ message: "Could not switch company" });
        res.json(await describeUser(employee, companyId));
      });
    } catch (error: any) {
      res.status(500).json({ message: error.message });
    }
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
  // Signed in with a temporary PIN/password: nothing else works until they choose their own.
  if (employee.mustChangePin) {
    return res.status(403).json({ message: "Choose your own PIN/password first.", code: "CHANGE_PIN" });
  }
  // A company Owner can change everything in the company, so two-step login comes first.
  if (employee.role === "owner" && !employee.totpEnabled) {
    return res.status(403).json({ message: "Turn on two-step login first.", code: "SETUP_TWO_FACTOR" });
  }
  req.employee = await withActiveCompany(employee, req.session.activeCompanyId);
  // A paused company can't use anything. The platform owner is never affected.
  if (req.employee.role !== "admin" && req.employee.companyId) {
    const company = await storage.getCompany(req.employee.companyId);
    if (company?.pausedAt) return res.status(403).json({ message: pausedMessage(company.name), code: "PAUSED" });
  }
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
