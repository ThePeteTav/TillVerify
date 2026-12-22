// Who may do what, shared by the server and the screens. No dependencies.

// 'admin' is the platform owner; 'owner' is the one person who owns a company.
export type Role = "employee" | "manager" | "company_admin" | "owner" | "admin";

/** Company Owners and Company Admins see every store in their company. */
export const seesWholeCompany = (role: string) => role === "company_admin" || role === "owner";

/** Allowed to set up a company: store settings, branding, notifications. */
export const isCompanyLevel = (role: string) => role === "admin" || seesWholeCompany(role);

/** A Company Owner or the platform owner: the message connection, the bookkeeper, the company's name. */
export const isOwnerLevel = (role: string) => role === "admin" || role === "owner";

/** The roles this person may give to others, and whose logins they may change or remove. */
export function manageableRoles(role: string): Role[] {
  if (role === "admin") return ["employee", "manager", "company_admin", "owner"];
  if (role === "owner") return ["employee", "manager", "company_admin"];
  if (role === "company_admin") return ["employee", "manager"];
  if (role === "manager") return ["employee"];
  return [];
}

// A login secret is a 4-5 digit PIN. Admin-level logins may use a longer password instead,
// and a Company Owner must. Stored as a bcrypt hash, which only reads the first 72 characters.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
export const MAY_USE_PASSWORD = ["admin", "owner", "company_admin"];

export function credentialProblem(role: string, value: string): string | null {
  const password = value.length >= PASSWORD_MIN_LENGTH && value.length <= PASSWORD_MAX_LENGTH;
  if (role === "owner") {
    return password ? null : `The Owner needs a password of ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters.`;
  }
  if (/^\d{4,5}$/.test(value)) return null;
  if (!MAY_USE_PASSWORD.includes(role)) return "PIN must be 4-5 digits";
  return password ? null : `Use a 4-5 digit PIN, or a password of ${PASSWORD_MIN_LENGTH}-${PASSWORD_MAX_LENGTH} characters.`;
}
