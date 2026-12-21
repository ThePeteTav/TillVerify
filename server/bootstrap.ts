import { storage } from "./storage";
import { credentialProblem } from "@shared/schema";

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
