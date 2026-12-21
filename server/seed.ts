import { storage } from "./storage";
import { credentialProblem } from "@shared/schema";

async function main() {
  const [name, loginId, pin] = process.argv.slice(2);
  if (!name || !loginId || !pin) {
    console.error('Usage: npm run seed:admin -- "Full Name" <employee id> <PIN or password>');
    process.exit(1);
  }
  const problem = credentialProblem("admin", pin);
  if (problem) {
    console.error(problem);
    process.exit(1);
  }

  const employee = await storage.createEmployee({ companyId: null, name, loginId, role: "admin", active: true, pin });
  console.log(`Created platform owner "${employee.name}" with Employee ID ${employee.loginId}`);
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
