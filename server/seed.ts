import { storage } from "./storage";

async function main() {
  const [name, loginId, pin] = process.argv.slice(2);
  if (!name || !loginId || !pin) {
    console.error('Usage: npm run seed:admin -- "Full Name" <employee id> <4-5 digit PIN>');
    process.exit(1);
  }
  if (!/^\d{4,5}$/.test(pin)) {
    console.error("PIN must be 4-5 digits");
    process.exit(1);
  }

  const employee = await storage.createEmployee({ name, loginId, role: "admin", active: true, pin });
  console.log(`Created admin "${employee.name}" with Employee ID ${employee.loginId}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
