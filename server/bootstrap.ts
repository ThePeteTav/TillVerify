import { storage } from "./storage";

// Creates the first admin from ADMIN_NAME / ADMIN_PIN, but only when the
// employees table is empty. Lets a fresh deploy be usable without a shell.
export async function bootstrapAdmin() {
  const name = process.env.ADMIN_NAME;
  const pin = process.env.ADMIN_PIN;
  if (!name || !pin) return;

  const existing = await storage.getAllEmployees();
  if (existing.length > 0) return;

  if (!/^\d{4,5}$/.test(pin)) {
    console.error("ADMIN_PIN must be 4-5 digits; skipping admin bootstrap");
    return;
  }

  await storage.createEmployee({ name, role: "admin", active: true, pin });
  console.log(`Created first admin "${name}"`);
}
