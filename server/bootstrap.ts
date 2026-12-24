import { createHmac } from "node:crypto";
import { storage } from "./storage";
import { pool } from "./db";
import { credentialProblem } from "@shared/schema";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@shared/roles";

// Forgot the owner password? Set RESET_OWNER_PASSWORD on the server to a temporary one and restart.
// Sign in with it, choose your own, then DELETE the setting. Two-step login still applies.
async function resetOwnerPassword(temporary: string) {
  if (temporary.length < PASSWORD_MIN_LENGTH || temporary.length > PASSWORD_MAX_LENGTH) {
    console.error(`RESET_OWNER_PASSWORD must be ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters. Nothing was changed.`);
    return;
  }
  const owners = (await storage.getAllEmployees()).filter((e) => e.role === "admin");
  if (!owners.length) return;
  // Each temporary password works once, so a later restart never puts it back over your own.
  const used = createHmac("sha256", process.env.SESSION_SECRET || "tillverify").update(temporary).digest("hex");
  if (!(await storage.claimNotification(`owner_reset:${used}`))) {
    console.warn("RESET_OWNER_PASSWORD has already been used. Delete this setting (or use a new value to reset again).");
    return;
  }
  for (const owner of owners) {
    await storage.updateEmployee(owner.id, { pin: temporary, active: true, mustChangePin: true });
    await pool.query(`DELETE FROM sessions WHERE sess->>'employeeId' = $1`, [owner.id]);
    console.warn(`RESET_OWNER_PASSWORD: temporary password set for Employee ID ${owner.loginId}. Sign in, choose your own, then delete this setting.`);
  }
}

// Creates the platform owner login from ADMIN_NAME / ADMIN_PIN (and optional
// ADMIN_LOGIN_ID, default "1"), but only when no employees exist yet.
// ADMIN_PIN can be a 4-5 digit PIN or a password of 12+ characters.
export async function bootstrapAdmin() {
  // Lost phone AND recovery codes? Set RESET_OWNER_2FA=true on the server, restart, sign in with
  // your PIN/password, set two-step login up again, then DELETE the setting (it resets on every start).
  if (process.env.RESET_OWNER_2FA === "true") {
    const n = await storage.disableTwoFactorForOwners();
    console.warn(`RESET_OWNER_2FA is set: two-step login turned off for ${n} owner account(s). Remove this setting now.`);
  }

  const temporary = process.env.RESET_OWNER_PASSWORD?.trim();
  if (temporary) {
    // A problem here must not stop the app from starting for everyone else.
    await resetOwnerPassword(temporary).catch((error) => console.error("Owner password reset failed:", error?.message));
  }

  const name = process.env.ADMIN_NAME;
  const pin = process.env.ADMIN_PIN;
  const loginId = process.env.ADMIN_LOGIN_ID || "1";
  if (!name || !pin) return;

  const existing = await storage.getAllEmployees();
  if (existing.length > 0) return;

  const problem = credentialProblem("admin", pin);
  if (problem) {
    console.error(`ADMIN_PIN is not valid (${problem}); skipping admin bootstrap`);
    return;
  }

  await storage.createEmployee({ companyId: null, loginId, name, role: "admin", active: true, pin });
  console.log(`Created platform owner "${name}" with Employee ID ${loginId}`);
}
