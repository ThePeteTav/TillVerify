import { storage } from "./storage";

// Creates the first admin from ADMIN_NAME / ADMIN_PIN (and optional
// ADMIN_LOGIN_ID, default "1"), but only when no employees exist yet.
export async function bootstrapAdmin() {
  const name = process.env.ADMIN_NAME;
  const pin = process.env.ADMIN_PIN;
  const loginId = process.env.ADMIN_LOGIN_ID || "1";
  if (!name || !pin) return;

  const existing = await storage.getAllEmployees();
  if (existing.length > 0) return;

  if (!/^\d{4,5}$/.test(pin)) {
    console.error("ADMIN_PIN must be 4-5 digits; skipping admin bootstrap");
    return;
  }

  const [firstStore] = await storage.getStores();
  const store = firstStore ?? (await storage.createStore({
    name: "Main Store",
    startingCash: "200.00",
    tolerance: "5.00",
    requireManagerApproval: true,
  }));

  await storage.createEmployee({ loginId, name, role: "admin", active: true, pin, storeId: store.id });
  console.log(`Created first admin "${name}" with Employee ID ${loginId}`);
}
